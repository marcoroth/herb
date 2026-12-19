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
      LAYOUT_INTERVAL = 1.0 #: Float
      CLOSE_TIMEOUT = 2.0 #: Float
      REMOVAL_KINDS = ["removed", "renamed"].freeze #: Array[String]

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
        @requested_watch_paths = watch_paths
        @watch_paths = resolve_watch_paths(watch_paths) #: Array[String]
        @link_targets = link_targets_for(@watch_paths) #: Hash[String, String]
        @layout = layout_for(@watch_paths) #: Array[[String, Integer?]]
        @listener = nil #: Thread?
        @lock = Mutex.new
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

        Thread.handle_interrupt(Object => :never) { listen } # steep:ignore

        until stopped?
          sleep(LAYOUT_INTERVAL)

          crashed = !@listener&.alive?

          next unless crashed || layout_changed?

          previous = @lock.synchronize { relayout }

          Thread.handle_interrupt(Object => :never) { listen } # steep:ignore

          @lock.synchronize { reconcile_layout(previous) }
        end
      ensure
        close_listener
      end

      #: () -> bool
      def stopped?
        @stopped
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

        thread = @thread
        @thread = nil

        close(thread) unless thread == Thread.current
        close_listener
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
          next if contains_root?(path)

          path
        end
      rescue SystemCallError
        [@root]
      end

      #: (String) -> bool
      def contains_root?(path)
        target = File.realpath(path)

        target == @root || @root.start_with?("#{target}/")
      rescue SystemCallError
        false
      end

      #: (String) -> bool
      def root_template?(entry)
        return false if File.directory?(File.join(@root, entry))
        return false if @config.path_excluded?(entry, @exclude_patterns, @include_patterns)

        @config.path_included?(entry, @include_patterns)
      end

      #: (String) -> bool
      def ignored_directory?(relative)
        segments = relative.split("/")

        return false if @include_patterns.any? { |pattern| overlapping_prefix?(@config.literal_prefix_segments(pattern), segments) }
        return true if segments.any? { |segment| segment.start_with?(".") && !hidden_directory_included?(segment) }

        @exclude_patterns.any? do |pattern|
          excluded = pattern.split("/")

          excluded.last(2) == ["**", "*"] && segments.first(excluded.length - 2) == excluded[0...-2]
        end
      end

      #: (Array[String], Array[String]) -> bool
      def overlapping_prefix?(prefix, segments)
        return false if prefix.empty?

        length = [prefix.length, segments.length].min

        prefix.first(length) == segments.first(length)
      end

      #: (String) -> bool
      def hidden_directory_included?(segment)
        @include_patterns.any? do |pattern|
          pattern.split("/").any? { |part| part.start_with?(".") && File.fnmatch?(part, segment, File::FNM_DOTMATCH | File::FNM_EXTGLOB) }
        end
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
        targets = {} #: Hash[String, String]

        paths.each do |path|
          target = File.realpath(path)

          next if target == path
          next if target == @root || target.start_with?("#{@root}/")

          targets[target] = path
        rescue SystemCallError
          nil
        end

        targets
      end

      #: (String) -> String
      def project_path_for(path)
        return path if path == @root || path.start_with?("#{@root}/")

        @link_targets.each do |target, linked|
          return "#{linked}#{path.delete_prefix(target)}" if path == target || path.start_with?("#{target}/")
        end

        path
      end

      #: (String) -> String
      def relative_for(path)
        path.delete_prefix("#{@root}/")
      end

      #: () -> void
      def listen
        previous = @listener
        watcher = Cruise::Watcher.new(*@watch_paths, only: KINDS)

        listener = Thread.new do
          Thread.handle_interrupt(Object => :immediate) { consume(watcher) } # steep:ignore
        end
        listener.report_on_exception = false
        listener.name = "herb-dev-listener"

        @listener = listener

        close(previous)
      rescue StandardError
        @layout = [] # steep:ignore
      end

      #: (Cruise::Watcher) -> void
      def consume(watcher)
        io = watcher.io

        loop do
          io.wait_readable
          closed = drain(io)

          while (message = watcher.poll_error)
            warn "Herb: #{message}"
          end

          while (raw = watcher.poll)
            Thread.handle_interrupt(Object => :never) do # steep:ignore
              @lock.synchronize { handle(raw) }
            end
          end

          break if closed
        end
      ensure
        watcher.close
      end

      #: (IO) -> bool
      def drain(io)
        loop { io.read_nonblock(4096) }
      rescue IO::WaitReadable
        false
      rescue IOError
        true
      end

      #: () -> void
      def close_listener
        listener = @listener
        @listener = nil

        close(listener)
      end

      #: (Thread?) -> void
      def close(listener)
        return unless listener

        listener.kill
        listener.join(CLOSE_TIMEOUT)
      rescue StandardError
        nil
      end

      #: (Array[String]) -> Array[[String, Integer?]]
      def layout_for(paths)
        paths.map do |path|
          [path, File.stat(path).ino]
        rescue SystemCallError
          [path, nil]
        end
      end

      #: () -> bool
      def layout_changed?
        return false unless @requested_watch_paths.nil?

        layout_for(resolve_watch_paths(nil)) != @layout
      end

      #: () -> Array[[String, Integer?]]
      def relayout
        previous = @layout

        @watch_paths = resolve_watch_paths(@requested_watch_paths)
        @link_targets = link_targets_for(@watch_paths)
        @layout = layout_for(@watch_paths)

        previous
      end

      #: (Array[[String, Integer?]]) -> void
      def reconcile_layout(previous)
        (previous.map(&:first) - @watch_paths).each { |path| reconcile(path) }
        @watch_paths.each { |path| refresh(path) }
        refresh_assets
      end

      #: (String) -> void
      def refresh(directory)
        reconcile(directory)

        candidates = directory == @root ? @config.find_files(@root).select { |path| File.file?(path) } : templates_under(directory)

        candidates.each do |path|
          event = normalize("modified", path, relative_for(path))

          @on_event.call(event) if event
        end
      end

      #: (String) -> bool
      def directory_change?(path)
        return File.exist?(path) ? false : tracked_under?(path) unless File.directory?(path)
        return true if path == @root

        path.start_with?("#{@root}/") && !ignored_directory?(relative_for(path))
      end

      #: (String) -> bool
      def tracked_under?(path)
        @file_states.each_key.any? { |tracked| tracked.start_with?("#{path}/") }
      end

      #: (String) -> void
      def reconcile(directory)
        prefix = directory == @root ? "#{@root}/" : "#{directory}/"

        removed = @file_states.each_key.select { |path| (path == directory || path.start_with?(prefix)) && !File.file?(path) }

        removed.each do |path|
          @on_event.call(Event.new(kind: :removed, path: path, relative_path: relative_for(path), previous: @file_states.delete(path), current: nil))
        end

        templates_under(directory).each do |path|
          next if @file_states.key?(path)

          event = normalize("created", path, relative_for(path))

          @on_event.call(event) if event
        end
      end

      #: (String) -> Array[String]
      def templates_under(directory)
        return [] unless File.directory?(directory)

        candidates =
          if directory == @root
            Dir.children(@root).map { |entry| File.join(@root, entry) }
          else
            files_under(directory, [])
          end

        candidates.select do |path|
          relative_path = relative_for(path)

          File.file?(path) &&
            @config.path_included?(relative_path, @include_patterns) &&
            !@config.path_excluded?(relative_path, @exclude_patterns, @include_patterns)
        end
      rescue SystemCallError
        []
      end

      #: (String, Array[String]) -> Array[String]
      def files_under(directory, ancestors)
        real = File.realpath(directory)

        return [] if ancestors.include?(real)
        return [] if contains_root?(directory)

        Dir.children(directory).flat_map do |entry|
          path = File.join(directory, entry)

          next [path] unless File.directory?(path)
          next [] if ignored_directory?(relative_for(path))

          files_under(path, ancestors + [real])
        end
      rescue SystemCallError
        []
      end

      #: () -> void
      def refresh_assets
        Assets::PATTERNS.each do |pattern|
          Dir.glob(pattern, base: @root).each do |asset|
            path = File.join(@root, asset)

            handle_asset(path, relative_for(path))
          end
        end
      end

      #: (Cruise::Event) -> void
      def handle(raw)
        path = project_path_for(raw.path)

        return unless path == @root || path.start_with?("#{@root}/")
        return reconcile(path) if directory_change?(path)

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
        if REMOVAL_KINDS.include?(kind) && @file_states.key?(path) && !File.exist?(path)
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
