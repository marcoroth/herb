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
        return ["actionview", "config/application.rb"] if read("config/application.rb")&.match?(/<\s*(::)?Rails::Application\b/)

        ["hanami", "config/app.rb"] if read("config/app.rb")&.match?(/<\s*(::)?Hanami::App\b/)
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

      #: (String) -> String?
      def read(relative_path)
        path = File.join(@root, relative_path)

        File.read(path) if File.file?(path)
      end
    end
  end
end
