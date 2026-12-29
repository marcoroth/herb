# frozen_string_literal: true

require_relative "../../herb"
require_relative "../configuration"
require_relative "detector"
require_relative "editor"
require_relative "store"

module Herb
  class Configuration
    # Compares the settings in `.herb.yml` with what the project itself says, and writes the
    # ones that are missing or outdated. The rest of the file, comments included, is kept.
    #
    #     sync = Herb::Configuration::Sync.new(Rails.root.to_s)
    #
    #     sync.changes                 # what is missing or outdated
    #     sync.apply(overwrite: false) # adds missing settings, keeps existing values
    #     sync.apply                   # also updates existing values
    #
    class Sync
      UPGRADE_COMMAND = "bundle exec herb upgrade" #: String

      class Error < StandardError; end

      Change = Data.define(
        :keys,     #: Array[String]
        :current,  #: untyped
        :expected, #: String
        :source    #: String
      )

      class Change
        #: () -> String
        def name
          keys.join(".")
        end

        #: () -> bool
        def missing?
          current.nil?
        end

        #: () -> String
        def to_s
          "#{missing? ? "(not set)" : current} → #{expected}"
        end
      end

      #: (?String?) -> void
      def initialize(project_path = nil)
        configuration = Herb::Configuration.load(project_path)

        root = configuration.project_root.to_s

        @store = Store.new((configuration.config_path || File.join(root, CONFIG_FILENAMES.first)).to_s) #: Store
        @detector = Detector.new(root) #: Detector
      end

      #: () -> String
      def path
        @store.path
      end

      #: () -> Array[Change]
      def changes
        changes_for(config)
      end

      #: () -> String
      def configured_version
        config["version"].to_s
      end

      # The version decides which linter rules are on, so it is never synced. `herb upgrade`
      # has the linter check the new rules against the project before the version changes.
      #
      #: () -> bool
      def version_outdated?
        return false unless Gem::Version.correct?(configured_version)

        Gem::Version.new(configured_version) < Gem::Version.new(Herb::VERSION)
      end

      #: () -> String?
      def version_hint
        return nil if configured_version.empty? || !version_outdated?

        "version is #{configured_version}, but Herb #{Herb::VERSION} is installed"
      end

      #: () -> bool
      def linter_enabled?
        linter = config["linter"]

        !linter.is_a?(Hash) || linter["enabled"] != false
      end

      # Only for a project with the linter disabled, where no rule depends on the version.
      #
      #: () -> Array[Change]
      def upgrade_version
        source = read
        change = version_change(load_config(source)["version"])

        write(write_change(source, change))

        [change]
      end

      #: (?overwrite: bool) -> Array[Change]
      def apply(overwrite: true)
        source = read
        current = load_config(source)
        applicable = changes_for(current).select { |change| overwrite || change.missing? }

        return [] if applicable.empty?

        source = start(source) if current.empty?

        write(applicable.reduce(source) { |yaml, change| write_change(yaml, change) })

        applicable
      end

      private

      #: () -> String
      def read
        @store.read
      rescue ParseError => e
        raise_unloadable(e)
      end

      #: () -> Hash[String, untyped]
      def config
        load_config(read)
      end

      #: (Hash[String, untyped]) -> Array[Change]
      def changes_for(config)
        [framework_change(config), ruby_version_change(config)].compact
      end

      #: (untyped) -> Change
      def version_change(current)
        Change.new(keys: ["version"], current: current, expected: Herb::VERSION, source: "the installed Herb")
      end

      #: (String) -> void
      def write(source)
        @store.write(source)
      rescue SystemCallError => e
        raise Error, "Could not write #{path}: #{e.message}"
      end

      #: (String) -> String
      def start(source)
        Editor.start(source, Herb::VERSION)
      rescue Editor::Error
        raise_unwritable(version_change(nil))
      end

      #: (String) -> Hash[String, untyped]
      def load_config(yaml)
        Configuration.parse(yaml)
      rescue ParseError => e
        raise_unloadable(e)
      end

      #: (ParseError) -> bot
      def raise_unloadable(error)
        raise Error, "Could not load #{path}: #{error.message}"
      end

      #: (Hash[String, untyped]) -> Change?
      def framework_change(config)
        return nil if config["framework"]

        framework, source = @detector.framework

        Change.new(keys: ["framework"], current: nil, expected: framework, source: source) if framework && source
      end

      #: (Hash[String, untyped]) -> Change?
      def ruby_version_change(config)
        parser = config["parser"]
        current = Configuration.normalize_ruby_version(parser["ruby_version"]) if parser.is_a?(Hash)

        return nil if current && !current.to_s.match?(/\A\d/)

        version = @detector.ruby_version

        return nil if version.nil?
        return nil if current.to_s[/\A\d+\.\d+/] == version

        Change.new(keys: ["parser", "ruby_version"], current: current, expected: version, source: "the running Ruby")
      end

      #: (String, Change) -> String
      def write_change(yaml, change)
        Editor.new(yaml).set(change.keys, change.expected)
      rescue Editor::Error
        raise_unwritable(change)
      rescue LoadError => e
        raise Error, e.message
      end

      #: (Change) -> bot
      def raise_unwritable(change)
        raise Error, "Could not update #{path} automatically. Set `#{change.name}` to `#{change.expected}` by hand."
      end
    end
  end
end
