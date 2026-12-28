# frozen_string_literal: true

require_relative "../../herb"
require_relative "../configuration"
require_relative "detector"
require_relative "editor"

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
      end

      attr_reader :path #: String

      #: (?String?) -> void
      def initialize(project_path = nil)
        configuration = Herb::Configuration.load(project_path)

        root = configuration.project_root.to_s

        @path = (configuration.config_path || File.join(root, CONFIG_FILENAMES.first)).to_s #: String
        @linter_enabled = configuration.linter["enabled"] != false #: bool
        @detector = Detector.new(root) #: Detector
      end

      #: () -> Array[Change]
      def changes
        [framework_change(config), ruby_version_change(config)].compact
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
        @linter_enabled
      end

      # Only for a project with the linter disabled, where no rule depends on the version.
      #
      #: () -> Array[Change]
      def upgrade_version
        change = Change.new(keys: ["version"], current: config["version"], expected: Herb::VERSION, source: "the installed Herb")

        File.write(@path, write_change(content, change))

        [change]
      end

      #: (?overwrite: bool) -> Array[Change]
      def apply(overwrite: true)
        applicable = changes.select { |change| overwrite || change.missing? }

        return [] if applicable.empty?

        source = config.empty? ? "#{content}version: #{Herb::VERSION}\n" : content

        File.write(@path, applicable.reduce(source) { |yaml, change| write_change(yaml, change) })

        applicable
      end

      private

      #: () -> String
      def configured_version
        config["version"].to_s
      end

      #: () -> String
      def content
        File.exist?(@path) ? File.read(@path, encoding: "UTF-8") : ""
      end

      #: () -> Hash[String, untyped]
      def config
        load_config(content)
      end

      #: (String) -> Hash[String, untyped]
      def load_config(yaml)
        Configuration.parse(yaml)
      rescue Psych::Exception => e
        raise Error, "Invalid YAML in #{@path}: #{e.message}"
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
        current = parser["ruby_version"] if parser.is_a?(Hash)

        return nil if current && !current.to_s.match?(/\A\d/)

        version = @detector.ruby_version

        return nil if version.nil? || current.to_s[/\A\d+\.\d+/] == version

        Change.new(keys: ["parser", "ruby_version"], current: current, expected: version, source: "the running Ruby")
      end

      #: (String, Change) -> String
      def write_change(yaml, change)
        updated = Editor.new(yaml).set(change.keys, change.expected)

        raise_unwritable(change) unless load_config(updated) == expected_config(yaml, change)

        updated
      rescue Editor::Error
        raise_unwritable(change)
      rescue LoadError => e
        raise Error, e.message
      end

      #: (Change) -> bot
      def raise_unwritable(change)
        raise Error, "Could not update #{@path} automatically. Set `#{change.name}` to `#{change.expected}` by hand."
      end

      #: (String, Change) -> Hash[String, untyped]
      def expected_config(yaml, change)
        config = load_config(yaml)
        key, child = change.keys #: [String, String?]

        return config.merge(key => change.expected) unless child

        config.merge(key => (config[key] || {}).merge(child => change.expected))
      end
    end
  end
end
