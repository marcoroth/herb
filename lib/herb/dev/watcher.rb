# frozen_string_literal: true
# typed: true

require_relative "../../herb"
require_relative "../configuration"
require_relative "../dependencies"
require_relative "assets"

module Herb
  module Dev
    # Watches a project's templates and says which one changed.
    #
    # Cruise reports raw filesystem events, and most of them are noise. This keeps the last
    # content it saw for every template, filters events through the project's include and
    # exclude patterns, and emits one normalized event per change that actually changed
    # something, carrying both the previous and the current source so nothing downstream has
    # to read the file again.
    #
    #     watcher = Herb::Dev::Watcher.new(config: config, root: root) do |event|
    #       pipeline.handle_event(event)
    #     end
    #
    #     watcher.run    # blocks, for the CLI
    #     watcher.spawn  # returns a Thread, for an embedded host
    #
    class Watcher
      KINDS = ["created", "modified", "renamed", "removed"].freeze #: Array[String]

      Event = Data.define(
        :kind,          #: Symbol
        :path,          #: String
        :relative_path, #: String
        :previous,      #: String?
        :current        #: String?
      )

      attr_reader :file_states #: Hash[String, String]
      attr_reader :watch_paths #: Array[String]

      #: (config: Herb::Configuration, root: String, ?watch_paths: Array[String]?) { (Event) -> void } -> void
      def initialize(config:, root:, watch_paths: nil, &on_event)
        @config = config
        @root = root
        @on_event = on_event
        @watch_paths = resolve_watch_paths(watch_paths) #: Array[String]
        @file_states = {} #: Hash[String, String]
        @directories = Set.new #: Set[String]
        @assets = Assets.new
        @config_path = File.join(root, Herb::Configuration::CONFIG_FILENAMES.first) #: String
        @config_source = loaded_source(config) #: String?
        @indexed_path = nil #: String?
        @thread = nil #: Thread?
        @stopped = false
      end

      #: (?String) -> Integer
      def index(path = @root)
        @indexed_path = project_path(path)

        track_all(indexed_templates(@config))

        @assets.index(@root)

        @file_states.size
      end

      # Switches to another configuration and returns how many templates it covers. A template
      # it already knew keeps the last content it saw, and one that was added or removed in the
      # meantime stays out of the switch, so an edit that lands at the same time is still reported.
      #
      #: (Herb::Configuration) -> Integer
      def reconfigure(config)
        known = @file_states
        covered = (indexed_templates(config) - known.keys).reject { |path| template?(relative_for(path)) }
        kept = known.select { |path, _source| template?(relative_for(path), config) }

        @config = config
        @file_states = {}
        @directories = Set.new
        @config_source = loaded_source(config)

        kept.each { |path, source| track(path, source) }
        track_all(covered)

        @file_states.size
      end

      #: () -> Hash[String, String]
      def sources
        @file_states.transform_keys { |path| relative_for(path) }
      end

      #: () -> void
      def run
        Herb::Dependencies.ensure_installed("cruise")

        Cruise.watch(*@watch_paths, only: KINDS, on_ready: -> { catch_up }) do |raw|
          break if @stopped

          handle(raw)
        end
      end

      #: () -> Thread
      def spawn
        @thread = Thread.new { run }
        @thread.name = "herb-dev-watcher"

        @thread
      end

      #: () -> void
      def stop
        @stopped = true
        @thread&.kill
        @thread = nil
      end

      private

      # Reports what changed between indexing and watching, which no filesystem event covers.
      #
      #: () -> void
      def catch_up
        handle_config

        return unless @indexed_path

        (@file_states.keys | indexed_templates(@config)).each { |path| handle_template(path, relative_for(path)) }
        Assets.paths(@root).each { |path| handle_asset(path, relative_for(path)) }
      end

      # The file patterns are relative to the project root, also when only a subdirectory is indexed.
      # A glob only follows a link that a pattern names or that it starts from, so a subdirectory is
      # searched from the root and from the directory itself.
      #
      #: (Herb::Configuration) -> Array[String]
      def indexed_templates(config)
        directory = @indexed_path || @root

        return config.find_files(@root) if directory == @root

        paths = config.find_files(@root) | config.find_files(directory) | entries(directory)

        paths.select { |path| path.start_with?("#{directory}/") && template?(relative_for(path), config) }
      end

      # The path below the root, also for a directory that links to somewhere outside of it.
      #
      #: (String) -> String
      def project_path(path)
        resolved = File.realpath(path)

        return resolved if resolved == @root || resolved.start_with?("#{@root}/")

        expanded = File.expand_path(path)
        parent = Pathname.new(expanded).ascend.find { |directory| File.identical?(directory.to_s, @root) }

        parent ? File.join(@root, expanded.delete_prefix(parent.to_s)) : resolved
      end

      #: (String) -> Array[String]
      def entries(directory)
        Dir.glob("**/*", File::FNM_DOTMATCH, base: directory).map { |entry| File.join(directory, entry) }
      end

      #: (Array[String]?) -> Array[String]
      def resolve_watch_paths(paths)
        return [@root] if paths.nil?

        candidates = Array(paths).filter_map do |path|
          expanded = File.expand_path(path.to_s, @root)

          next unless File.directory?(expanded)
          next unless expanded == @root || expanded.start_with?("#{@root}/")

          expanded
        end.uniq.sort

        return [@root] if candidates.empty?
        return [@root] if candidates.include?(@root)

        narrowed = candidates.reject do |path|
          candidates.any? { |other| other != path && path.start_with?("#{other}/") }
        end

        (narrowed + asset_watch_paths(narrowed)).sort
      end

      #: (Array[String]) -> Array[String]
      def asset_watch_paths(narrowed)
        builds = File.join(@root, Assets::ROOT)

        return [] unless File.directory?(builds)
        return [] if narrowed.any? { |path| builds == path || builds.start_with?("#{path}/") }

        [builds]
      end

      #: (String) -> String
      def relative_for(path)
        path.delete_prefix("#{@root}/")
      end

      #: (Array[String]) -> void
      def track_all(paths)
        paths.each do |path|
          track(path, File.read(path)) if File.file?(path)
        rescue StandardError
          nil
        end
      end

      #: (String, String) -> void
      def track(path, source)
        @file_states[path] = source

        directory = File.dirname(path)
        directory = File.dirname(directory) while directory.start_with?("#{@root}/") && @directories.add?(directory)
      end

      #: (String, ?Herb::Configuration) -> bool
      def template?(relative_path, config = @config)
        config.path_included?(relative_path, config.file_include_patterns) &&
          !config.path_excluded?(relative_path, config.file_exclude_patterns, config.file_include_patterns)
      end

      #: (Cruise::Event) -> void
      def handle(raw)
        path = raw.path

        return unless path.start_with?("#{@root}/")

        return handle_config if path == @config_path

        relative_path = relative_for(path)

        return handle_asset(path, relative_path) if @config.path_included?(relative_path, Assets::PATTERNS)

        handle_template(path, relative_path) if template?(relative_path)
        handle_directory(path) if @directories.include?(path) || (raw.kind == "renamed" && File.directory?(path))
      end

      #: () -> void
      def handle_config
        previous = @config_source
        @config_source = read_config

        return if @config_source == previous

        @on_event.call(Event.new(kind: :config, path: @config_path, relative_path: relative_for(@config_path), previous: previous, current: @config_source))
      end

      #: (Herb::Configuration) -> String?
      def loaded_source(config)
        config.source if File.identical?(config.project_root.to_s, @root)
      end

      #: () -> String?
      def read_config
        Herb::Configuration.read(@config_path)
      rescue Herb::Configuration::ParseError, SystemCallError
        nil
      end

      #: (String, String) -> void
      def handle_template(path, relative_path)
        event = normalize(path, relative_path)

        @on_event.call(event) if event
      end

      #: (String) -> void
      def handle_directory(directory)
        paths = @file_states.keys.select { |path| path.start_with?("#{directory}/") }
        paths |= entries(directory) unless File.symlink?(directory)

        paths.each do |path|
          relative_path = relative_for(path)

          handle_template(path, relative_path) if template?(relative_path)
        end
      end

      #: (String, String) -> void
      def handle_asset(path, relative_path)
        return unless @assets.changed?(path)

        @on_event.call(Event.new(kind: Assets.kind_for(path), path: path, relative_path: relative_path, previous: nil, current: nil))
      end

      #: (String, String) -> Event?
      def normalize(path, relative_path)
        previous = @file_states[path]

        unless File.file?(path)
          return nil unless @file_states.delete(path)

          return Event.new(kind: :removed, path: path, relative_path: relative_path, previous: previous, current: nil)
        end

        current = File.read(path)
        track(path, current)

        return Event.new(kind: :added, path: path, relative_path: relative_path, previous: nil, current: current) if previous.nil?
        return nil if previous == current

        Event.new(kind: :changed, path: path, relative_path: relative_path, previous: previous, current: current)
      rescue StandardError
        nil
      end
    end
  end
end
