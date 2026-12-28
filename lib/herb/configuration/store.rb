# frozen_string_literal: true

require "fileutils"

module Herb
  class Configuration
    # Reads and replaces a config file. A write that fails leaves the previous file as it was.
    class Store
      attr_reader :path #: String

      #: (String) -> void
      def initialize(path)
        @path = path
      end

      #: () -> String
      def read
        File.exist?(@path) ? File.read(@path, mode: "r:bom|utf-8") : ""
      end

      #: (String) -> void
      def write(source)
        exists = File.exist?(@path)
        target = exists ? File.realpath(@path) : @path
        temporary = "#{target}.#{Process.pid}.tmp"

        raise Errno::EACCES, target if exists && !File.writable?(target)

        File.write(temporary, source)
        File.chmod(File.stat(target).mode, temporary) if exists
        File.rename(temporary, target)
      ensure
        FileUtils.rm_f(temporary) if temporary
      end
    end
  end
end
