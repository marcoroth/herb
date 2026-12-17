# frozen_string_literal: true
# typed: true

require_relative "../../herb"
require_relative "../configuration"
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
        @include_patterns = config.file_include_patterns
        @exclude_patterns = config.file_exclude_patterns
        @watch_paths = resolve_watch_paths(watch_paths) #: Array[String]
        @link_targets = link_targets_for(@watch_paths) #: Hash[String, String]
        @file_states = {} #: Hash[String, String]
        @assets = Assets.new
        @thread = nil #: Thread?
        @stopped = false
      end

      #: (?String) -> Integer
      def index(path = @root)
        @config.find_files(path).each do |file_path|
          @file_states[file_path] = File.read(file_path)
        rescue StandardError
          nil
        end

        @assets.index(path)

        @file_states.size
      end

      #: () -> Hash[String, String]
      def sources
        @file_states.transform_keys { |path| relative_for(path) }
      end

      #: () -> void
      def run
        Herb.ensure_installed("cruise")

        Cruise.watch(*@watch_paths, only: KINDS) do |raw|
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

      #: (Array[String]?) -> Array[String]
      def resolve_watch_paths(paths)
        return narrow(default_watch_paths) if paths.nil?

        candidates = Array(paths).filter_map do |path|
          expanded = File.expand_path(path.to_s, @root)

          next unless File.directory?(expanded)
          next unless expanded == @root || expanded.start_with?("#{@root}/")

          expanded
        end

        narrow(candidates)
      end

      #: () -> Array[String]
      def default_watch_paths
        entries = Dir.children(@root).sort

        return [@root] if entries.any? { |entry| root_template?(entry) }

        entries.filter_map do |entry|
          path = File.join(@root, entry)

          next unless File.directory?(path)
          next if ignored_directory?(entry)

          path
        end
      rescue SystemCallError
        [@root]
      end

      #: (String) -> bool
      def root_template?(entry)
        return false if File.directory?(File.join(@root, entry))
        return false if @config.path_excluded?(entry, @exclude_patterns, @include_patterns)

        @config.path_included?(entry, @include_patterns)
      end

      #: (String) -> bool
      def ignored_directory?(entry)
        return false if @include_patterns.any? { |pattern| @config.literal_prefix_segments(pattern).first == entry }
        return true if entry.start_with?(".")

        @exclude_patterns.any? { |pattern| pattern.split("/") == [entry, "**", "*"] }
      end

      #: (Array[String]) -> Array[String]
      def narrow(paths)
        candidates = paths.uniq.sort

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

      #: (Array[String]) -> Hash[String, String]
      def link_targets_for(paths)
        paths.each_with_object({}) do |path, targets|
          target = File.realpath(path)

          next if target == path
          next if target == @root || target.start_with?("#{@root}/")

          targets[target] = path
        rescue SystemCallError
          nil
        end
      end

      #: (String) -> String
      def project_path_for(path)
        @link_targets.each do |target, linked|
          return "#{linked}#{path.delete_prefix(target)}" if path == target || path.start_with?("#{target}/")
        end

        path
      end

      #: (String) -> String
      def relative_for(path)
        path.delete_prefix("#{@root}/")
      end

      #: (Cruise::Event) -> void
      def handle(raw)
        path = project_path_for(raw.path)
        relative_path = relative_for(path)

        return handle_asset(path, relative_path) if @config.path_included?(relative_path, Assets::PATTERNS)
        return if @config.path_excluded?(relative_path, @exclude_patterns, @include_patterns)
        return unless @config.path_included?(relative_path, @include_patterns)

        event = normalize(raw.kind, path, relative_path)

        @on_event.call(event) if event
      end

      #: (String, String) -> void
      def handle_asset(path, relative_path)
        return unless @assets.changed?(path)

        @on_event.call(Event.new(kind: Assets.kind_for(path), path: path, relative_path: relative_path, previous: nil, current: nil))
      end

      #: (String, String, String) -> Event?
      def normalize(kind, path, relative_path)
        if kind == "removed" || (kind == "renamed" && @file_states.key?(path) && !File.exist?(path))
          previous = @file_states.delete(path)

          return Event.new(kind: :removed, path: path, relative_path: relative_path, previous: previous, current: nil)
        end

        return nil unless File.exist?(path)

        current = File.read(path)
        previous = @file_states[path]
        @file_states[path] = current

        return Event.new(kind: :added, path: path, relative_path: relative_path, previous: nil, current: current) if previous.nil?
        return nil if previous == current

        Event.new(kind: :changed, path: path, relative_path: relative_path, previous: previous, current: current)
      rescue StandardError
        nil
      end
    end
  end
end
