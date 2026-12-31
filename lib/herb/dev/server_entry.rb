# frozen_string_literal: true

require "json"
require "fileutils"
require "socket"

module Herb
  module Dev
    class ServerEntry
      SERVERS_DIR = File.expand_path("~/.herb/dev-servers").freeze #: String
      REQUIRED_KEYS = ["pid", "port", "project", "started_at"].freeze #: Array[String]

      KINDS = ["standalone", "embedded"].freeze #: Array[String]
      LOCK_ATTEMPTS = 50 #: Integer
      DEFAULT_HOST = "127.0.0.1" #: String
      WILDCARD_HOSTS = { "0.0.0.0" => DEFAULT_HOST, "::" => "::1" }.freeze #: Hash[String, String]
      LOCALHOST_HOSTS = [DEFAULT_HOST, "::1", *WILDCARD_HOSTS.keys].freeze #: Array[String]
      ADDRESS_ERRORS = [SocketError, Errno::EADDRNOTAVAIL, Errno::EAFNOSUPPORT, Errno::EINVAL].freeze #: Array[singleton(StandardError)]

      attr_reader :pid #: Integer
      attr_reader :port #: Integer
      attr_reader :host #: String
      attr_reader :project #: String?
      attr_reader :started_at #: String
      attr_reader :kind #: String

      #: (pid: Integer, port: Integer, project: String?, ?started_at: String, ?kind: String, ?host: String) -> void
      def initialize(pid:, port:, project:, started_at: Time.now.utc.iso8601, kind: "standalone", host: DEFAULT_HOST) # rubocop:disable Metrics/ParameterLists
        @pid = pid
        @port = port
        @host = host
        @project = project
        @started_at = started_at
        @kind = KINDS.include?(kind.to_s) ? kind.to_s : "standalone"
        @lock_file = nil #: File?
      end

      #: () -> bool
      def embedded?
        @kind == "embedded"
      end

      #: () -> bool
      def localhost?
        LOCALHOST_HOSTS.include?(host)
      end

      #: () -> String
      def url
        self.class.url(host, port)
      end

      #: () -> void
      def save
        directory = ServerEntry.servers_dir
        temp_path = temp_file_path(directory)

        begin
          FileUtils.mkdir_p(directory)
          File.write(temp_path, to_json)
          File.rename(temp_path, file_path(directory))
        ensure
          FileUtils.rm_f(temp_path)
        end
      end

      #: () -> void
      def lock
        FileUtils.mkdir_p(ServerEntry.servers_dir)

        LOCK_ATTEMPTS.times do
          @lock_file = take_lock
          return if @lock_file

          sleep 0.01
        end

        FileUtils.rm_f(lock_path)
      rescue SystemCallError, NotImplementedError
        FileUtils.rm_f(lock_path)
      end

      #: () -> void
      def remove
        [file_path, lock_path].each do |path|
          File.delete(path)
        rescue StandardError
          nil
        end

        @lock_file&.close
        @lock_file = nil
      end

      #: () -> void
      def unlock
        return unless @lock_file

        begin
          File.delete(lock_path)
        rescue StandardError
          nil
        end

        @lock_file.close
        @lock_file = nil
      end

      #: () -> bool
      def alive?
        held = self.class.lock_held?(lock_path)

        return held && self.class.process_alive?(pid) unless held.nil?

        self.class.process_alive?(pid) && self.class.port_listening?(port, host)
      end

      #: () -> Hash[Symbol, untyped]
      def to_hash
        { pid: pid, port: port, project: project, started_at: started_at, kind: kind, host: host }
      end

      #: (*untyped) -> String
      def to_json(*_args)
        JSON.generate(to_hash)
      end

      #: () -> String
      def project_name
        project&.split("/")&.last || "unknown"
      end

      #: () -> bool
      def stop!
        Process.kill("INT", pid)
        unpublish
        true
      rescue Errno::ESRCH
        unpublish
        false
      end

      # @rbs!
      #   self.@servers_dir: String?

      class << self
        #: (String?) -> void
        def servers_dir=(path)
          @servers_dir = path && File.expand_path(path).freeze
        end

        #: () -> String
        def servers_dir
          @servers_dir || SERVERS_DIR
        end

        #: () -> Array[ServerEntry]
        def all
          directory = ServerEntry.servers_dir
          FileUtils.mkdir_p(directory)

          Dir.glob("*.json", base: directory).filter_map do |name|
            path = File.join(directory, name)

            begin
              entry = load_file(path)
            rescue Errno::ENOENT, Errno::EISDIR, Errno::EACCES
              next
            end

            if entry&.alive?
              entry if published?(path, entry)
            else
              delete_stale(path, entry)
              nil
            end
          end
        end

        #: (Integer) -> ServerEntry?
        def find_by_port(port)
          all.find { |entry| entry.port == port }
        end

        #: (String) -> ServerEntry?
        def find_by_project(project_path)
          all.find { |entry| entry.project == project_path }
        end

        #: (?String?) -> Integer?
        def port_for(project_path = nil)
          find_by_project(project_path || Dir.pwd)&.port
        rescue StandardError
          nil
        end

        #: (?String?) -> String?
        def non_localhost_url_for(project_path = nil)
          entry = find_by_project(project_path || Dir.pwd)

          return nil if entry.nil? || entry.localhost? || entry.host.include?("%")

          entry.url
        rescue StandardError
          nil
        end

        #: (String, Integer) -> String
        def url(host, port)
          return "ws://localhost:#{port}" if LOCALHOST_HOSTS.include?(host)

          "ws://#{host.include?(":") ? "[#{host}]" : host}:#{port}"
        end

        #: () -> void
        def stop_all
          all.each(&:stop!)
        end

        #: (Integer?) -> bool
        def process_alive?(pid)
          return false unless pid

          Process.kill(0, pid)
          true
        rescue Errno::ESRCH, Errno::EPERM
          false
        end

        #: (String) -> bool?
        def lock_held?(path)
          File.open(path, File::RDONLY) do |file|
            !file.flock(File::LOCK_SH | File::LOCK_NB)
          end
        rescue SystemCallError, NotImplementedError
          nil
        end

        #: (String) -> void
        def remove_unheld_lock(path)
          File.open(path, File::RDONLY) do |file|
            File.delete(path) if file.flock(File::LOCK_EX | File::LOCK_NB) && same_file?(path, file)
          end
        rescue SystemCallError, NotImplementedError
          nil
        end

        #: (String, File) -> bool
        def same_file?(path, file)
          path_stat = File.stat(path)
          file_stat = file.stat

          path_stat.dev == file_stat.dev && path_stat.ino == file_stat.ino
        rescue Errno::ENOENT
          false
        end

        #: (Integer?, ?String) -> bool
        def port_listening?(port, host = DEFAULT_HOST)
          return false unless port

          # On recent macOS versions, a refused connection can still return a socket (https://bugs.ruby-lang.org/issues/22223).
          # TODO: Drop the `SO_ERROR` check once we only support Ruby versions that include the fix.
          Socket.tcp(WILDCARD_HOSTS.fetch(host, host), port, connect_timeout: 1) do |socket|
            socket.getsockopt(:SOCKET, :SO_ERROR).int.zero?
          end
        rescue SystemCallError, SocketError, IOError
          false
        end

        private

        #: (String, ServerEntry?) -> void
        def delete_stale(path, entry)
          return if entry && !published?(path, entry)

          File.delete(path)
          remove_unheld_lock("#{path.delete_suffix(".json")}.lock")
        rescue StandardError
          nil
        end

        #: (String, ServerEntry) -> bool
        def published?(path, entry)
          load_file(path)&.to_hash == entry.to_hash
        rescue Errno::ENOENT, Errno::EISDIR, Errno::EACCES
          false
        end

        #: (String) -> ServerEntry?
        def load_file(path)
          data = JSON.parse(File.read(path))

          return nil unless data.is_a?(Hash) && REQUIRED_KEYS.all? { |key| data.key?(key) }

          new(
            pid: data["pid"],
            port: data["port"],
            project: data["project"],
            started_at: data["started_at"],
            kind: data["kind"] || "standalone",
            host: data["host"] || DEFAULT_HOST
          )
        rescue JSON::ParserError
          nil
        end
      end

      private

      #: () -> void
      def unpublish
        File.delete(file_path)
      rescue StandardError
        nil
      ensure
        ServerEntry.remove_unheld_lock(lock_path)
      end

      #: (?String) -> String
      def file_path(directory = ServerEntry.servers_dir)
        File.join(directory, "#{pid}.json")
      end

      #: () -> String
      def lock_path
        File.join(ServerEntry.servers_dir, "#{pid}.lock")
      end

      #: () -> File?
      def take_lock
        lock_file = File.new(lock_path, File::RDWR | File::CREAT, 0o644)

        return lock_file if lock_file.flock(File::LOCK_EX | File::LOCK_NB) && ServerEntry.same_file?(lock_path, lock_file)

        lock_file.close
        nil
      rescue SystemCallError, NotImplementedError
        lock_file&.close
        raise
      end

      #: (String) -> String
      def temp_file_path(directory)
        "#{file_path(directory)}.#{Process.pid}.#{Thread.current.object_id}.tmp"
      end
    end
  end
end
