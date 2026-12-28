# frozen_string_literal: true

require_relative "../dependencies"

module Herb
  class Configuration
    # Sets a top-level key, or a key directly below one, in YAML source and keeps the rest of
    # the source as it is. Editing needs the `yerba` gem, which is only loaded here.
    class Editor
      class Error < StandardError; end

      #: (String) -> void
      def initialize(source)
        Herb::Dependencies.ensure_installed("yerba")

        yerba = Yerba #: untyped

        @document = yerba.parse(source) #: untyped
        @root = @document.root #: untyped
      end

      #: (Array[String], String) -> String
      def set(keys, value)
        key, child = keys

        child ? set_child(key, child, value) : set_top_level(key, value)

        @document.to_s
      rescue Yerba::Error => e # steep:ignore
        raise Error, e.message
      end

      private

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
