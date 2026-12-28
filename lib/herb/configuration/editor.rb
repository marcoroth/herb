# frozen_string_literal: true

require_relative "../dependencies"

module Herb
  class Configuration
    # Sets a top-level key, or a key directly below one, in YAML source and keeps the rest of
    # the source as it is. An edit that would change anything else raises an error. Editing
    # needs the `yerba` gem, which is only loaded here.
    class Editor
      class Error < StandardError; end

      # Adds the version to source that has no settings yet, so there is a mapping to edit.
      #
      #: (String, String) -> String
      def self.start(source, version)
        separator = "\n" unless source.empty? || source.end_with?("\n")
        started = "#{source}#{separator}version: #{version}\n"

        Configuration.parse(started)

        started
      rescue ParseError => e
        raise Error, e.message
      end

      #: (String) -> void
      def initialize(source)
        Herb::Dependencies.ensure_installed("yerba")

        @source = source
      end

      #: (Array[String], String) -> String
      def set(keys, value)
        key, child = keys
        yerba = Yerba #: untyped
        document = yerba.parse(@source)
        @root = document.root #: untyped

        child ? set_child(key, child, value) : set_top_level(key, value)

        updated = document.to_s

        raise Error, "the edit would change other settings" unless Configuration.parse(updated) == expected(key, child, value)

        updated
      rescue Yerba::Error, ParseError => e # steep:ignore
        raise Error, e.message
      end

      private

      #: (untyped, String?, String) -> Hash[String, untyped]
      def expected(key, child, value)
        config = Configuration.parse(@source)

        config.merge(key => child ? (config[key] || {}).merge(child => value) : value)
      end

      #: (String?, String) -> void
      def set_top_level(key, value)
        return @root[key] = value if @root.key?(key)
        return @root.insert(key, value, before: @root.keys.first) if key == "version"

        @root.key?("version") ? @root.insert(key, value, after: "version") : @root[key] = value
      end

      #: (String?, String, String) -> void
      def set_child(key, child, value)
        parent = @root[key]

        if parent.is_a?(Yerba::Map) # steep:ignore
          parent[child] = value
        elsif parent.nil? || parent.value.nil?
          @root[key] = { child => value }
        else
          raise Error, "`#{key}` is not a mapping"
        end
      end
    end
  end
end
