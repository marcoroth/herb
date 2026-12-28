# frozen_string_literal: true

require_relative "../../herb"

module Herb
  class Configuration
    # Reads the settings a project implies from the project itself.
    class Detector
      #: (String) -> void
      def initialize(root)
        @root = root
      end

      #: () -> [String, String]?
      def framework
        return ["actionview", "config/application.rb"] if subclass?("config/application.rb", "Rails::Application")

        ["hanami", "config/app.rb"] if subclass?("config/app.rb", "Hanami::App")
      end

      #: (?String) -> String?
      def ruby_version(running = RUBY_VERSION)
        version = running.split(".").first(2).join(".")
        Herb.parse("", ruby_version: version)

        version
      rescue ArgumentError
        nil
      end

      private

      #: (String, String) -> bool
      def subclass?(relative_path, superclass)
        path = File.join(@root, relative_path)

        return false unless File.file?(path)

        superclasses(Herb.parse_ruby(File.read(path, encoding: "UTF-8")).value).include?(superclass)
      rescue SystemCallError
        false
      end

      #: (untyped) -> Array[String]
      def superclasses(node)
        nested = node.compact_child_nodes.flat_map { |child| superclasses(child) }
        superclass = node.superclass if node.type == :class_node

        superclass ? [superclass.slice.delete_prefix("::"), *nested] : nested
      end
    end
  end
end
