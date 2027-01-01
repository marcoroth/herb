# frozen_string_literal: true

require "yaml"
require "pathname"

module Herb
  class Configuration
    OPTIONS_PATH = File.expand_path("../../config/options.yml", __dir__ || __FILE__).freeze #: String
    OPTIONS = YAML.safe_load_file(OPTIONS_PATH).freeze #: Hash[String, untyped]

    VALID_FRAMEWORKS = OPTIONS["framework"]["values"].freeze #: Array[String]
    VALID_TEMPLATE_ENGINES = OPTIONS["template_engine"]["values"].freeze #: Array[String]

    class ParseError < StandardError; end

    CONFIG_FILENAMES = [".herb.yml"].freeze #: Array[String]
    MISNAMED_CONFIG_FILENAMES = [".herb.yaml", "herb.yml", "herb.yaml"].freeze #: Array[String]

    PROJECT_INDICATORS = [
      ".git",
      ".herb",
      ".herb.yml",
      "Gemfile",
      "package.json",
      "Rakefile",
      "README.md",
      "*.gemspec",
      "config/application.rb"
    ].freeze #: Array[String]

    DEFAULTS_PATH = File.expand_path("defaults.yml", __dir__ || __FILE__).freeze
    DEFAULTS = YAML.safe_load_file(DEFAULTS_PATH).freeze

    GLOB_CHARACTERS = /[*?\[\]{}]/ #: Regexp

    attr_reader :config, :user_config, :config_path, :project_root, :misnamed_config_paths

    # The content of the config file this configuration was loaded from.
    attr_reader :source #: String?

    def initialize(project_path = nil, strict: false)
      @strict = strict
      @start_path = project_path ? Pathname.new(project_path) : Pathname.pwd
      @config_path, @project_root = find_config_file
      @misnamed_config_paths = find_misnamed_config_paths
      @user_config = load_user_config
      @config = deep_merge(DEFAULTS, @user_config)

      validate_file_patterns if strict

      warn_about_misnamed_config_files
    end

    def [](key)
      @config[key.to_s]
    end

    def dig(*keys)
      @config.dig(*keys.map(&:to_s))
    end

    def version
      @config["version"]
    end

    #: () -> String
    def framework
      value = @config["framework"] || "ruby"

      unless VALID_FRAMEWORKS.include?(value)
        warn "[Herb] Unknown framework: #{value.inspect}. Valid values: #{VALID_FRAMEWORKS.join(", ")}. Defaulting to 'ruby'."
        return "ruby"
      end

      value
    end

    #: () -> String
    def template_engine
      value = @config["template_engine"] || "erubi"

      unless VALID_TEMPLATE_ENGINES.include?(value)
        warn "[Herb] Unknown template_engine: #{value.inspect}. Valid values: #{VALID_TEMPLATE_ENGINES.join(", ")}. Defaulting to 'erubi'."
        return "erubi"
      end

      value
    end

    def files
      @config["files"] || {}
    end

    def file_include_patterns
      files["include"] || DEFAULTS.dig("files", "include") || []
    end

    def file_exclude_patterns
      files["exclude"] || DEFAULTS.dig("files", "exclude") || []
    end

    def parser
      @config["parser"] || {}
    end

    #: () -> Array[String]
    def erb_openers
      parser["erb_openers"] || []
    end

    #: () -> String?
    def ruby_version
      self.class.normalize_ruby_version(parser["ruby_version"])
    end

    #: () -> Hash[Symbol, untyped]
    def parser_options
      options = {} #: Hash[Symbol, untyped]
      openers = erb_openers
      version = ruby_version

      options[:erb_openers] = openers unless openers.empty?
      options[:ruby_version] = version if version

      options
    end

    def linter
      @config["linter"] || {}
    end

    def engine
      @config["engine"] || {}
    end

    #: (String, untyped) -> untyped
    def engine_option(key, default = nil)
      engine.fetch(key.to_s, default)
    end

    def enabled_validators(overrides = {})
      config = dig("engine", "validators") || {}

      {
        security: config.fetch("security", true),
        nesting: config.fetch("nesting", true),
        accessibility: config.fetch("accessibility", true),
        generator_template: config.fetch("generator_template", true),
      }.merge(
        overrides.to_h { |key, value| [key.to_sym, !!value] }
      )
    end

    def formatter
      @config["formatter"] || {}
    end

    def include_patterns_for(tool)
      tool_config = send(tool.to_s)
      file_include_patterns + (tool_config["include"] || [])
    end

    def exclude_patterns_for(tool)
      tool_config = send(tool.to_s)
      file_exclude_patterns + (tool_config["exclude"] || [])
    end

    def linter_include_patterns
      include_patterns_for(:linter)
    end

    def linter_exclude_patterns
      exclude_patterns_for(:linter)
    end

    def formatter_include_patterns
      include_patterns_for(:formatter)
    end

    def formatter_exclude_patterns
      exclude_patterns_for(:formatter)
    end

    def enabled_for_path?(path, tool)
      !path_excluded?(path, exclude_patterns_for(tool), include_patterns_for(tool))
    end

    def linter_enabled_for_path?(path)
      enabled_for_path?(path, :linter)
    end

    def formatter_enabled_for_path?(path)
      enabled_for_path?(path, :formatter)
    end

    def path_excluded?(path, patterns, include_patterns = [])
      matching_excludes = patterns.select { |pattern| File.fnmatch?(pattern, path, File::FNM_PATHNAME | File::FNM_EXTGLOB) }
      return false if matching_excludes.empty?

      matching_includes = include_patterns.select { |pattern| File.fnmatch?(pattern, path, File::FNM_PATHNAME | File::FNM_EXTGLOB) }
      return true if matching_includes.empty?

      matching_excludes.any? do |exclude_pattern|
        matching_includes.none? { |include_pattern| include_overrides_exclude?(include_pattern, exclude_pattern) }
      end
    end

    def path_included?(path, patterns)
      patterns.any? { |pattern| File.fnmatch?(pattern, path, File::FNM_PATHNAME | File::FNM_EXTGLOB) }
    end

    def include_overrides_exclude?(include_pattern, exclude_pattern)
      exclude_prefix = literal_prefix_segments(exclude_pattern)
      return false if exclude_prefix.empty?

      include_prefix = literal_prefix_segments(include_pattern)

      include_prefix.length >= exclude_prefix.length && include_prefix.first(exclude_prefix.length) == exclude_prefix
    end

    def literal_prefix_segments(pattern)
      pattern.split("/").take_while { |segment| !segment.match?(GLOB_CHARACTERS) }
    end

    def find_files(search_path = nil)
      collect_files(search_path, file_include_patterns, file_exclude_patterns)
    end

    def find_files_for_tool(tool, search_path = nil)
      collect_files(search_path, include_patterns_for(tool), exclude_patterns_for(tool))
    end

    def collect_files(search_path, include_patterns, exclude_patterns)
      search_path ||= @project_root || @start_path
      expanded_path = File.expand_path(search_path.to_s)

      all_files = include_patterns.flat_map { |pattern| Dir[File.join(expanded_path, pattern)] }.uniq

      all_files.reject do |file|
        path_excluded?(file.sub("#{expanded_path}/", ""), exclude_patterns, include_patterns)
      end.sort
    end

    def find_files_for_linter(search_path = nil)
      find_files_for_tool(:linter, search_path)
    end

    def find_files_for_formatter(search_path = nil)
      find_files_for_tool(:formatter, search_path)
    end

    class << self
      def load(project_path = nil)
        new(project_path)
      end

      # Raises a `ParseError` for a file that `load` would replace with the defaults.
      #
      #: (?String?) -> Herb::Configuration
      def load!(project_path = nil)
        new(project_path, strict: true)
      end

      def default
        @default ||= new
      end

      # Raises a `ParseError` for anything but a regular file. Reading a named pipe would block.
      #
      #: (String) -> String
      def read(path)
        raise ParseError, "expected a regular file" unless File.file?(path)

        File.read(path, mode: "r:bom|utf-8")
      end

      #: (String, ?filename: String?) -> Hash[String, untyped]
      def parse(source, filename: nil)
        config = YAML.safe_load(source, permitted_classes: [Symbol], aliases: true, filename: filename)

        return {} if config.nil?
        raise ParseError, "expected a mapping, but got #{config.inspect}" unless config.is_a?(Hash)

        config
      rescue Psych::Exception => e
        raise ParseError, e.message
      end

      # YAML reads an unquoted version such as `3.4` as a number.
      #
      #: (untyped) -> untyped
      def normalize_ruby_version(version)
        case version
        when Integer, Float then version.to_f.to_s
        else version
        end
      end

      def default_file_patterns
        DEFAULTS.dig("files", "include") || []
      end

      def default_exclude_patterns
        DEFAULTS.dig("files", "exclude") || []
      end
    end

    private

    def find_config_file
      search_path = @start_path
      search_path = search_path.parent if search_path.file?

      while search_path.to_s != "/"
        CONFIG_FILENAMES.each do |filename|
          config_file = search_path / filename
          return [config_file, search_path] if config_file.exist?
        end

        return [nil, search_path] if project_root?(search_path)

        search_path = search_path.parent
      end

      [nil, @start_path]
    end

    def find_misnamed_config_paths
      search_path = @project_root || @start_path
      search_path = search_path.parent if search_path.file?

      MISNAMED_CONFIG_FILENAMES.map { |filename| search_path / filename }.select(&:exist?)
    end

    def warn_about_misnamed_config_files
      @misnamed_config_paths.each do |misnamed_path|
        warn "[Herb] Ignoring #{misnamed_path}: Herb only reads `#{CONFIG_FILENAMES.first}`. " \
             "Rename it to `#{CONFIG_FILENAMES.first}` to apply it."
      end
    end

    def project_root?(path)
      PROJECT_INDICATORS.any? do |indicator|
        if indicator.include?("*")
          Dir.glob(path / indicator).any?
        else
          (path / indicator).exist?
        end
      end
    end

    def load_user_config
      return {} unless @config_path&.exist?

      begin
        source = self.class.read(@config_path.to_s)
        @source = source

        self.class.parse(source, filename: @config_path.to_s)
      rescue ParseError => e
        raise if @strict

        warn "Warning: Could not load #{@config_path}: #{e.message}"

        {}
      end
    end

    #: () -> void
    def validate_file_patterns
      { "files.include" => file_include_patterns, "files.exclude" => file_exclude_patterns }.each do |name, patterns|
        next if patterns.is_a?(Array) && patterns.all?(String)

        raise ParseError, "`#{name}` must be a list of patterns, but got #{patterns.inspect}"
      end
    end

    def deep_merge(base, override, additive_keys: ["include", "exclude"])
      base.merge(override) do |key, old_value, new_value|
        if old_value.is_a?(Hash) && new_value.is_a?(Hash)
          deep_merge(old_value, new_value, additive_keys: additive_keys)
        elsif old_value.is_a?(Array) && new_value.is_a?(Array) && additive_keys.include?(key)
          old_value + new_value
        else
          new_value
        end
      end
    end
  end
end
