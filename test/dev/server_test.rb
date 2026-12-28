# frozen_string_literal: true

require "json"
require "stringio"
require "timeout"

require_relative "../test_helper"
require_relative "../../lib/herb/dev/server"

module Dev
  class ServerTest < Minitest::Spec
    class FakeSocket
      attr_reader :written #: Array[String]

      def initialize
        @written = []
      end

      def write(data)
        @written << data
      end

      def flush; end

      def close; end
    end

    class PausingSocket
      attr_reader :welcome_started, :release_welcome, :writes

      def initialize(socket)
        @socket = socket
        @welcome_started = Queue.new
        @release_welcome = Queue.new
        @writes = []
      end

      def write(data)
        if data.include?('"type":"welcome"')
          @welcome_started << true
          @release_welcome.pop
        end

        written = @socket.write(data)
        @writes << data
        written
      end

      def method_missing(name, ...)
        @socket.public_send(name, ...)
      end

      def respond_to_missing?(name, include_private = false)
        @socket.respond_to?(name, include_private) || super
      end
    end

    def build_server
      Herb::Dev::Server.new(port: 0, project_path: "/tmp/project")
    end

    def build_client(role: :browser)
      Herb::Dev::Server::Client.new(socket: FakeSocket.new, version: 13, mutex: Mutex.new, role: role)
    end

    def handshake_response(server, origin: nil)
      listener = TCPServer.new("127.0.0.1", 0)
      client = TCPSocket.new("127.0.0.1", listener.addr[1])
      handler = Thread.new(listener.accept) { |socket| server.send(:handle_connection, socket) }

      request = [
        "GET / HTTP/1.1",
        "Host: localhost:#{Herb::Dev::Server::DEFAULT_PORT}",
        "Upgrade: websocket",
        "Connection: Upgrade",
        "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
        "Sec-WebSocket-Version: 13"
      ]
      request << "Origin: #{origin}" if origin

      client.write("#{request.join("\r\n")}\r\n\r\n")
      client.wait_readable(5)
      client.readpartial(4096)
    ensure
      client&.close
      handler&.join(5)
      listener&.close
    end

    def register(server, client)
      server.instance_variable_get(:@clients) << client
    end

    def with_host_variable(value)
      previous = ENV.fetch("HERB_DEV_HOST", nil)
      ENV["HERB_DEV_HOST"] = value
      yield
    ensure
      ENV["HERB_DEV_HOST"] = previous
    end

    def bound_address(server)
      server.instance_variable_get(:@server).local_address.ip_address
    end

    test "listens on the loopback interface by default" do
      with_host_variable(nil) do
        server = build_server
        server.start

        assert_equal "127.0.0.1", bound_address(server)
      ensure
        server&.stop
      end
    end

    test "listens on the host from the environment" do
      with_host_variable("0.0.0.0") do
        server = build_server
        server.start

        assert_equal "0.0.0.0", bound_address(server)
      ensure
        server&.stop
      end
    end

    test "a given host wins over the environment" do
      with_host_variable("0.0.0.0") do
        server = Herb::Dev::Server.new(host: "127.0.0.1", port: 0)
        server.start

        assert_equal "127.0.0.1", bound_address(server)
      ensure
        server&.stop
      end
    end

    test "a blank host falls back to the loopback interface" do
      with_host_variable(" ") do
        assert_equal "127.0.0.1", Herb::Dev::Server.resolve_host
        assert_equal "127.0.0.1", Herb::Dev::Server.resolve_host("")
      end
    end

    test "a port held on all interfaces is not available on the loopback interface" do
      listener = TCPServer.new("0.0.0.0", 0)
      port = listener.addr[1]

      refute Herb::Dev::Server.port_available?(port, host: "127.0.0.1")
      assert_raises(Errno::EADDRINUSE) { Herb::Dev::Server.new(host: "127.0.0.1", port: port).start }
    ensure
      listener&.close
    end

    test "a port held on the loopback interface is not available on all interfaces" do
      listener = TCPServer.new("127.0.0.1", 0)
      port = listener.addr[1]

      refute Herb::Dev::Server.port_available?(port, host: "0.0.0.0")
      assert_raises(Errno::EADDRINUSE) { Herb::Dev::Server.new(host: "0.0.0.0", port: port).start }
    ensure
      listener&.close
    end

    test "checks a port on the host it was asked about" do
      assert_raises(Errno::EADDRNOTAVAIL) { Herb::Dev::Server.port_available?(65_000, host: "192.0.2.1") }
    end

    ["127.0.0.1", "0.0.0.0", "::1", "::"].each do |host|
      test "a server on #{host} stays in the registry without file locks" do
        begin
          port = Herb::Dev::Server.find_available_port(65_000, host: host)
        rescue *Herb::Dev::ServerEntry::ADDRESS_ERRORS
          skip "#{host} unavailable"
        end

        server = Herb::Dev::Server.new(host: host, port: port, project_path: "/tmp/project")
        server.start

        Herb::Dev::ServerEntry.stub(:lock_held?, nil) do
          assert_equal host, Herb::Dev::ServerEntry.find_by_project("/tmp/project")&.host
        end
      ensure
        server&.stop
      end
    end

    test "the url names the host a browser can connect to" do
      urls = ["127.0.0.1", "0.0.0.0", "::", "192.0.2.1", "2001:db8::1"].map { |host| Herb::Dev::Server.new(host: host, port: 8592).url }

      assert_equal ["ws://localhost:8592", "ws://localhost:8592", "ws://localhost:8592", "ws://192.0.2.1:8592", "ws://[2001:db8::1]:8592"], urls
    end

    test "a server that cannot register itself releases its port" do
      port = Herb::Dev::Server.find_available_port(65_000)
      blocked_entry = File.join(Herb::Dev::ServerEntry.servers_dir, "#{Process.pid}.json")
      FileUtils.mkdir_p(blocked_entry)

      begin
        assert_raises(Errno::EISDIR) { Herb::Dev::Server.new(port: port).start }
        assert Herb::Dev::Server.port_available?(port)
        refute File.exist?(File.join(Herb::Dev::ServerEntry.servers_dir, "#{Process.pid}.lock"))
      ensure
        Dir.rmdir(blocked_entry)
      end
    end

    test "a server that cannot register itself keeps the entry another server published" do
      port = Herb::Dev::Server.find_available_port(65_000)
      entry_path = File.join(Herb::Dev::ServerEntry.servers_dir, "#{Process.pid}.json")
      Herb::Dev::ServerEntry.new(pid: Process.pid, port: 65_123, project: "/tmp/other").save
      published = File.read(entry_path)
      blocked_temp_path = "#{entry_path}.#{Process.pid}.#{Thread.current.object_id}.tmp"
      FileUtils.mkdir_p(blocked_temp_path)

      server = Herb::Dev::Server.new(port: port)

      assert_raises(Errno::EISDIR) { server.start }
      server.stop
      assert_equal published, File.read(entry_path)
    ensure
      Dir.rmdir(blocked_temp_path) if blocked_temp_path
      FileUtils.rm_f(entry_path) if entry_path
    end

    test "stopping a server again leaves the entry of the next server alone" do
      entry_path = File.join(Herb::Dev::ServerEntry.servers_dir, "#{Process.pid}.json")
      lock_path = File.join(Herb::Dev::ServerEntry.servers_dir, "#{Process.pid}.lock")
      first = Herb::Dev::Server.new(port: Herb::Dev::Server.find_available_port(65_000), project_path: "/tmp/first")
      first.start
      first.stop

      second = Herb::Dev::Server.new(port: Herb::Dev::Server.find_available_port(65_000), project_path: "/tmp/second")
      second.start
      first.stop

      assert File.exist?(entry_path)
      assert Herb::Dev::ServerEntry.lock_held?(lock_path)
    ensure
      second&.stop
    end

    test "a stopping server leaves the registry before it closes its port" do
      entry_path = File.join(Herb::Dev::ServerEntry.servers_dir, "#{Process.pid}.json")
      server = Herb::Dev::Server.new(port: Herb::Dev::Server.find_available_port(65_000), project_path: "/tmp/project")
      server.start
      listener = server.instance_variable_get(:@server)
      close = listener.method(:close)
      registered_while_closing = nil

      listener.stub(:close, lambda {
        registered_while_closing = File.exist?(entry_path)
        close.call
      }) do
        server.stop
      end

      assert_equal false, registered_while_closing
    end

    test "stopping a server again after an interrupted stop removes its entry" do
      entry_path = File.join(Herb::Dev::ServerEntry.servers_dir, "#{Process.pid}.json")
      server = Herb::Dev::Server.new(port: Herb::Dev::Server.find_available_port(65_000), project_path: "/tmp/project")
      server.start
      entry = server.instance_variable_get(:@entry)

      entry.stub(:remove, -> { raise Interrupt }) do
        assert_raises(Interrupt) { server.stop }
      end

      assert File.exist?(entry_path)
      server.stop
      refute File.exist?(entry_path)
    ensure
      entry&.remove
      server&.stop
    end

    test "two overlapping stops remove the entry once" do
      server = Herb::Dev::Server.new(port: Herb::Dev::Server.find_available_port(65_000), project_path: "/tmp/project")
      server.start
      entry = server.instance_variable_get(:@entry)
      remove = entry.method(:remove)
      removals = Queue.new

      slow_remove = lambda do
        removals << true
        sleep 0.1
        remove.call
      end

      entry.stub(:remove, slow_remove) do
        Array.new(2) { Thread.new { server.stop } }.each(&:join)
      end

      assert_equal 1, removals.size
    ensure
      server&.stop
    end

    test "a started server holds the lock on its entry until it stops" do
      port = Herb::Dev::Server.find_available_port(65_000)
      lock_path = File.join(Herb::Dev::ServerEntry.servers_dir, "#{Process.pid}.lock")
      server = Herb::Dev::Server.new(port: port, project_path: "/tmp/project")
      server.start

      begin
        assert Herb::Dev::ServerEntry.lock_held?(lock_path)
      ensure
        server.stop
      end

      refute File.exist?(lock_path)
    end

    test "the welcome payload reports what the server was told is broken" do
      server = build_server
      server.on_welcome { [{ file: "a.html.erb" }] }

      assert_equal [{ file: "a.html.erb" }], server.send(:broken_entries)
    end

    test "a broadcast during a stalled welcome does not wait and reaches the browser after it" do
      server = build_server
      server.on_welcome { [{ file: "a.html.erb" }] }

      listener = TCPServer.new("127.0.0.1", 0)
      client = TCPSocket.new("127.0.0.1", listener.addr[1])
      socket_queue = Queue.new
      handler = Thread.new do
        socket = PausingSocket.new(listener.accept)
        socket_queue << socket
        server.send(:handle_connection, socket)
      end
      socket = nil
      broadcast_thread = nil

      request = [
        "GET / HTTP/1.1",
        "Host: localhost:#{Herb::Dev::Server::DEFAULT_PORT}",
        "Upgrade: websocket",
        "Connection: Upgrade",
        "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
        "Sec-WebSocket-Version: 13"
      ]
      client.write("#{request.join("\r\n")}\r\n\r\n")
      response = Timeout.timeout(5) { client.readpartial(4096) }
      socket = Timeout.timeout(5) { socket_queue.pop }

      assert_match(%r{\AHTTP/1\.1 101}, response)
      Timeout.timeout(5) { socket.welcome_started.pop }
      broadcast_thread = Thread.new do
        server.broadcast({ type: "schema", file: "a.html.erb", diagnostics: [] }, to: :browsers)
      end

      Timeout.timeout(5) { broadcast_thread.value }
      socket.release_welcome << true
      Timeout.timeout(5) do
        Thread.pass until socket.writes.any? { |write| write.include?('"type":"schema"') }
      end
      client.close
      Timeout.timeout(5) { handler.value }

      welcome_index = socket.writes.index { |write| write.include?('"type":"welcome"') }
      clear_index = socket.writes.index { |write| write.include?('"type":"schema"') }
      welcome = JSON.parse(socket.writes[welcome_index][/\{.*\z/m])

      refute_nil clear_index, "the connecting browser should receive the schema that clears the stale welcome error"
      assert_equal [{ "file" => "a.html.erb" }], welcome["broken_files"]
      assert_equal server.instance, welcome["instance"]
      assert_operator clear_index, :>, welcome_index
    ensure
      socket&.release_welcome&.push(true)
      client&.close
      listener&.close
      handler&.join(5)
      broadcast_thread&.join(5)
    end

    test "a server without a welcome hook sends no snapshot" do
      assert_nil build_server.send(:broken_entries)
    end

    test "a welcome hook that raises still lets the client connect" do
      server = build_server
      server.on_welcome { raise "boom" }

      assert_nil server.send(:broken_entries)
    end

    test "every server run has its own instance" do
      refute_equal build_server.instance, build_server.instance
    end

    test "a start that cannot bind keeps the running server's instance" do
      server = Herb::Dev::Server.new(port: Herb::Dev::Server.find_available_port(65_000))
      server.start
      running = server.instance

      assert_raises(Errno::EADDRINUSE) { server.start }
      assert_equal running, server.instance
    ensure
      server&.stop
    end

    test "a server started again gets a new instance" do
      server = build_server
      server.start
      first = server.instance
      server.stop
      server.start

      refute_equal first, server.instance
    ensure
      server&.stop
    end

    test "a hello frame sets the client's role" do
      server = build_server
      client = build_client

      server.handle_text_frame(client, JSON.generate({ type: "hello", role: "app" }))

      assert_equal :app, client.role
    end

    test "a hello with an unknown role leaves the default" do
      server = build_server
      client = build_client

      server.handle_text_frame(client, JSON.generate({ type: "hello", role: "admin" }))

      assert_equal :browser, client.role
    end

    test "malformed frames change nothing and raise nothing" do
      server = build_server
      client = build_client

      server.handle_text_frame(client, "{not json")
      server.handle_text_frame(client, JSON.generate(["hello"]))
      server.handle_text_frame(client, JSON.generate({ type: "schema" }))

      assert_equal :browser, client.role
    end

    test "registering and unregistering a client notifies with the open count" do
      server = build_server
      events = []

      server.on_client { |event, count| events << [event, count] }

      first = Herb::Dev::Server::Client.new(socket: FakeSocket.new, version: 13, mutex: Mutex.new, role: :browser)
      second = Herb::Dev::Server::Client.new(socket: FakeSocket.new, version: 13, mutex: Mutex.new, role: :browser)

      server.register(first)
      server.register(second)
      server.unregister(first.socket)

      assert_equal [[:connected, 1], [:connected, 2], [:disconnected, 1]], events
    end

    test "unregistering an unknown socket notifies nothing" do
      server = build_server
      events = []

      server.on_client { |event, count| events << [event, count] }

      server.unregister(FakeSocket.new)

      assert_empty events
    end

    test "a broadcast reaches every client by default" do
      server = build_server
      browser = build_client
      app = build_client(role: :app)

      register(server, browser)
      register(server, app)

      server.broadcast({ type: "invalidate" })

      refute_empty browser.socket.written
      refute_empty app.socket.written
    end

    test "a browser whose welcome stalls past the pending limit is dropped" do
      server = build_server
      browser = build_client
      browser.pending = Array.new(Herb::Dev::Server::MAX_PENDING_FRAMES, "frame")

      register(server, browser)
      server.broadcast({ type: "invalidate" })

      assert_equal 0, server.client_count
      assert_empty browser.socket.written
    end

    test "a broadcast to browsers skips the app" do
      server = build_server
      browser = build_client
      app = build_client(role: :app)

      register(server, browser)
      register(server, app)

      server.broadcast({ type: "schema" }, to: :browsers)

      refute_empty browser.socket.written
      assert_empty app.socket.written
    end

    test "a handshake without an origin is accepted" do
      assert_match(%r{\AHTTP/1\.1 101}, handshake_response(build_server))
    end

    test "a handshake from a loopback page is accepted" do
      server = build_server

      ["http://localhost:3000", "https://app.localhost", "http://127.0.0.1:3000", "http://[::1]:3000"].each do |origin|
        assert_match(%r{\AHTTP/1\.1 101}, handshake_response(server, origin: origin), origin)
      end
    end

    test "a handshake from an allowed origin is accepted" do
      server = Herb::Dev::Server.new(port: 0, project_path: "/tmp/project", allowed_origins: ["https://app.example.com/"])

      assert_match(%r{\AHTTP/1\.1 101}, handshake_response(server, origin: "https://app.example.com"))
    end

    test "a handshake from a .test page is accepted" do
      server = build_server

      ["http://myapp.test", "https://admin.myapp.test:3000"].each do |origin|
        assert_match(%r{\AHTTP/1\.1 101}, handshake_response(server, origin: origin), origin)
      end
    end

    test "a wildcard allows every subdomain" do
      server = Herb::Dev::Server.new(port: 0, project_path: "/tmp/project", allowed_origins: ["http://*.lvh.me:3000"])

      ["http://tenant.lvh.me:3000", "http://admin.tenant.lvh.me:3000", "http://Tenant.LVH.me:3000"].each do |origin|
        assert server.allowed_origin?(origin), origin
      end
    end

    test "a wildcard keeps the domain itself, other hosts, schemes and ports out" do
      server = Herb::Dev::Server.new(port: 0, project_path: "/tmp/project", allowed_origins: ["http://*.lvh.me:3000"])

      [
        "http://lvh.me:3000",
        "http://evil-lvh.me:3000",
        "http://tenant.lvh.me.example.com:3000",
        "https://tenant.lvh.me:3000",
        "http://tenant.lvh.me"
      ].each do |origin|
        refute server.allowed_origin?(origin), origin
      end
    end

    test "a wildcard without a domain allows nothing" do
      server = Herb::Dev::Server.new(port: 0, project_path: "/tmp/project", allowed_origins: ["*", "http://*", "http://*.", "http://*.*"])

      ["http://example.com", "http://example.com.", "http://app.example.com"].each do |origin|
        refute server.allowed_origin?(origin), origin
      end
    end

    test "a handshake from any other page is refused without a welcome" do
      server = build_server

      ["https://evil.example.com", "null", "http://localhost.example.com", "http://127.0.0.1.example.com", "http://myapp.test.example.com", "http://mytest"].each do |origin|
        response = nil

        assert_output("", /refused/) { response = handshake_response(server, origin: origin) }
        assert_equal "HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n", response, origin
      end
    end

    test "a refused origin is logged once" do
      server = build_server

      _, logged = capture_io do
        handshake_response(server, origin: "https://evil.example.com")
        handshake_response(server, origin: "https://evil.example.com")
      end

      assert_equal 1, logged.scan("https://evil.example.com").size
    end
  end
end
