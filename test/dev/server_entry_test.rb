# frozen_string_literal: true

require "minitest/mock"
require "socket"
require "tmpdir"

require_relative "../test_helper"
require_relative "../../lib/herb/dev/server_entry"

module Dev
  class ServerEntryTest < Minitest::Spec
    def entry_path
      File.join(Herb::Dev::ServerEntry.servers_dir, "#{Process.pid}.json")
    end

    def lock_path
      File.join(Herb::Dev::ServerEntry.servers_dir, "#{Process.pid}.lock")
    end

    def free_port
      server = TCPServer.new("127.0.0.1", 0)
      server.addr[1]
    ensure
      server&.close
    end

    def non_localhost_url(host)
      Dir.mktmpdir do |root|
        entry = Herb::Dev::ServerEntry.new(pid: Process.pid, port: 8592, project: root, host: host)
        entry.lock
        entry.save

        assert_equal 8592, Herb::Dev::ServerEntry.port_for(root)

        Herb::Dev::ServerEntry.non_localhost_url_for(root)
      ensure
        entry&.remove
      end
    end

    test "a reader never sees a partially written entry" do
      entry = Herb::Dev::ServerEntry.new(pid: Process.pid, port: 65_002, project: "/tmp/project")
      entry.save
      saving = true

      reader = Thread.new do
        reads = 0
        partial_reads = 0

        while saving
          reads += 1
          partial_reads += 1 unless File.read(entry_path) == entry.to_json
        end

        [reads, partial_reads]
      end

      begin
        500.times { entry.save }
      ensure
        saving = false
        reads, partial_reads = reader.value
        entry.remove
      end

      assert_operator reads, :>, 0
      assert_equal 0, partial_reads
    end

    test "a save that fails leaves no temporary file behind" do
      entry = Herb::Dev::ServerEntry.new(pid: Process.pid, port: 65_002, project: "/tmp/project")
      FileUtils.mkdir_p(entry_path)

      begin
        assert_raises(SystemCallError) { entry.save }
        assert_empty Dir.glob("#{entry_path}.*")
      ensure
        Dir.rmdir(entry_path)
      end
    end

    test "an entry whose process is alive but whose port has no listener is stale" do
      Dir.mktmpdir do |root|
        entry = Herb::Dev::ServerEntry.new(pid: Process.pid, port: free_port, project: root)
        entry.save

        begin
          assert_nil Herb::Dev::ServerEntry.find_by_project(root)
          refute File.exist?(entry_path)
        ensure
          entry.remove
        end
      end
    end

    test "an entry whose process is alive and listens on its port is found" do
      Dir.mktmpdir do |root|
        listener = TCPServer.new("127.0.0.1", 0)
        entry = Herb::Dev::ServerEntry.new(pid: Process.pid, port: listener.addr[1], project: root)
        entry.save

        begin
          assert_equal entry.port, Herb::Dev::ServerEntry.find_by_project(root)&.port
        ensure
          entry.remove
          listener.close
        end
      end
    end

    test "a port that refuses the connection is not listening even when Socket.tcp returns a socket" do
      port = free_port
      addr = Socket.sockaddr_in(port, "127.0.0.1")
      socket = Socket.new(:INET, :STREAM)
      socket.connect_nonblock(addr, exception: false)
      socket.wait_writable(1)

      Socket.stub(:tcp, ->(*, **, &block) { block.call(socket) }) do
        refute Herb::Dev::ServerEntry.port_listening?(port)
      end
    ensure
      socket&.close
    end

    test "an entry without a host is checked on the loopback interface" do
      Dir.mktmpdir do |root|
        listener = TCPServer.new("127.0.0.1", 0)
        data = { pid: Process.pid, port: listener.addr[1], project: root, started_at: Time.now.utc.iso8601, kind: "standalone" }
        FileUtils.mkdir_p(File.dirname(entry_path))
        File.write(entry_path, JSON.generate(data))

        begin
          assert_equal "127.0.0.1", Herb::Dev::ServerEntry.find_by_project(root)&.host
        ensure
          FileUtils.rm_f(entry_path)
          listener.close
        end
      end
    end

    test "the url names the host a browser can connect to" do
      urls = ["127.0.0.1", "0.0.0.0", "::", "::1", "192.0.2.1", "2001:db8::1"].map do |host|
        Herb::Dev::ServerEntry.new(pid: Process.pid, port: 8592, project: "/tmp/project", host: host).url
      end

      assert_equal [
        "ws://localhost:8592",
        "ws://localhost:8592",
        "ws://localhost:8592",
        "ws://localhost:8592",
        "ws://192.0.2.1:8592",
        "ws://[2001:db8::1]:8592"
      ], urls
    end

    test "a project whose server localhost reaches has no other url" do
      ["127.0.0.1", "0.0.0.0", "::", "::1"].each do |host|
        assert_nil non_localhost_url(host)
      end
    end

    test "a project whose server listens on one specific address has the url of that address" do
      assert_equal "ws://192.0.2.1:8592", non_localhost_url("192.0.2.1")
      assert_equal "ws://127.0.0.2:8592", non_localhost_url("127.0.0.2")
      assert_equal "ws://[2001:db8::1]:8592", non_localhost_url("2001:db8::1")
    end

    test "a project whose server listens on an address with a zone has no url, since browsers reject it" do
      assert_nil non_localhost_url("fe80::1%en0")
    end

    test "a project without a server has no url" do
      Dir.mktmpdir do |root|
        assert_nil Herb::Dev::ServerEntry.non_localhost_url_for(root)
      end
    end

    test "an entry with a released lock is stale even when its process and port are alive" do
      Dir.mktmpdir do |root|
        listener = TCPServer.new("127.0.0.1", 0)
        entry = Herb::Dev::ServerEntry.new(pid: Process.pid, port: listener.addr[1], project: root)
        entry.save
        File.write(lock_path, "")

        begin
          assert_nil Herb::Dev::ServerEntry.find_by_project(root)
          refute File.exist?(entry_path)
          refute File.exist?(lock_path)
        ensure
          entry.remove
          listener.close
        end
      end
    end

    test "an entry with a held lock is found without a listener on its port" do
      Dir.mktmpdir do |root|
        entry = Herb::Dev::ServerEntry.new(pid: Process.pid, port: free_port, project: root)
        entry.lock
        entry.save

        begin
          assert_equal entry.port, Herb::Dev::ServerEntry.find_by_project(root)&.port
        ensure
          entry.remove
        end
      end
    end

    test "a lock check from another scan does not make a stale entry look alive" do
      Dir.mktmpdir do |root|
        entry = Herb::Dev::ServerEntry.new(pid: Process.pid, port: free_port, project: root)
        entry.save
        File.write(lock_path, "")

        File.open(lock_path, File::RDONLY) do |other_scan|
          other_scan.flock(File::LOCK_SH)

          assert_nil Herb::Dev::ServerEntry.find_by_project(root)
        end
      ensure
        entry&.remove
      end
    end

    test "a server that cannot take its lock falls back to the process and port check" do
      Dir.mktmpdir do |root|
        listener = TCPServer.new("127.0.0.1", 0)
        entry = Herb::Dev::ServerEntry.new(pid: Process.pid, port: listener.addr[1], project: root)
        File.write(lock_path, "")

        File.open(lock_path, File::RDONLY) do |stalled_scan|
          stalled_scan.flock(File::LOCK_SH)
          entry.lock
        end

        entry.save

        refute File.exist?(lock_path)
        assert_equal entry.port, Herb::Dev::ServerEntry.find_by_project(root)&.port
      ensure
        entry&.remove
        listener&.close
      end
    end

    test "removing a stale entry keeps a lock file another server holds" do
      server_entry = Herb::Dev::ServerEntry.new(pid: Process.pid, port: free_port, project: "/tmp/project")
      server_entry.lock
      File.write(entry_path, '{"pid":')

      assert_equal [], Herb::Dev::ServerEntry.all
      refute File.exist?(entry_path)
      assert Herb::Dev::ServerEntry.lock_held?(lock_path)
    ensure
      server_entry&.remove
    end

    test "an entry removed by another scan during the lock check is not returned" do
      Dir.mktmpdir do |root|
        entry = Herb::Dev::ServerEntry.new(pid: Process.pid, port: free_port, project: root)
        entry.save
        File.write(lock_path, "")

        cleanup_by_other_scan = lambda do |_path|
          File.delete(entry_path)
          true
        end

        Herb::Dev::ServerEntry.stub(:lock_held?, cleanup_by_other_scan) do
          assert_nil Herb::Dev::ServerEntry.find_by_project(root)
        end
      ensure
        entry&.remove
      end
    end

    test "removing a stale entry keeps a lock file that replaced the one it locked" do
      File.write(lock_path, "")
      old_lock = File.new(lock_path, File::RDONLY)
      File.delete(lock_path)
      File.write(lock_path, "")
      open_file = File.method(:open)

      open_old_lock = lambda do |path, *args, **options, &block|
        path == lock_path && block ? block.call(old_lock) : open_file.call(path, *args, **options, &block)
      end

      File.stub(:open, open_old_lock) do
        Herb::Dev::ServerEntry.remove_unheld_lock(lock_path)
      end

      assert File.exist?(lock_path)
    ensure
      old_lock&.close
      FileUtils.rm_f(lock_path)
    end

    test "stopping a server leaves its held lock to the server" do
      child = Process.spawn("sleep", "30")
      entry = Herb::Dev::ServerEntry.new(pid: child, port: free_port, project: "/tmp/project")
      entry.save
      child_lock_path = File.join(Herb::Dev::ServerEntry.servers_dir, "#{child}.lock")

      File.open(child_lock_path, File::RDWR | File::CREAT) do |held_lock|
        held_lock.flock(File::LOCK_EX)

        assert entry.stop!
        refute File.exist?(File.join(Herb::Dev::ServerEntry.servers_dir, "#{child}.json"))
        assert File.exist?(child_lock_path)
      end
    ensure
      Process.wait(child) if child
      entry&.remove
    end

    test "removing an entry releases and removes its lock" do
      entry = Herb::Dev::ServerEntry.new(pid: Process.pid, port: free_port, project: "/tmp/project")
      entry.lock
      entry.save

      assert Herb::Dev::ServerEntry.lock_held?(lock_path)

      entry.remove

      refute File.exist?(lock_path)
      refute File.exist?(entry_path)
    end

    test "a lock that cannot be taken leaves no lock file behind" do
      entry = Herb::Dev::ServerEntry.new(pid: Process.pid, port: free_port, project: "/tmp/project")
      new_file = File.method(:new)
      failing_new = lambda do |*args, **options|
        file = new_file.call(*args, **options)
        file.define_singleton_method(:flock) { |*| raise Errno::ENOLCK }
        file
      end

      File.stub(:new, failing_new) { entry.lock }

      refute File.exist?(lock_path)
    ensure
      entry&.remove
    end

    test "a platform without file locks falls back to the process and port check" do
      Dir.mktmpdir do |root|
        listener = TCPServer.new("127.0.0.1", 0)
        entry = Herb::Dev::ServerEntry.new(pid: Process.pid, port: listener.addr[1], project: root)
        new_file = File.method(:new)
        lock_files = []

        unsupported_new = lambda do |*args, **options|
          file = new_file.call(*args, **options)
          file.define_singleton_method(:flock) { |*| raise NotImplementedError }
          lock_files << file
          file
        end

        File.stub(:new, unsupported_new) { entry.lock }
        entry.save

        assert_equal [true], lock_files.map(&:closed?)
        refute File.exist?(lock_path)
        assert_equal entry.port, Herb::Dev::ServerEntry.find_by_project(root)&.port
      ensure
        entry&.remove
        listener&.close
      end
    end

    test "a leftover lock file on a platform without file locks does not fail a scan or a stop" do
      child = Process.spawn("sleep", "30")
      listener = TCPServer.new("127.0.0.1", 0)
      entry = Herb::Dev::ServerEntry.new(pid: child, port: listener.addr[1], project: "/tmp/project")
      entry.save
      child_lock_path = File.join(Herb::Dev::ServerEntry.servers_dir, "#{child}.lock")
      File.write(child_lock_path, "")
      open_file = File.method(:open)

      unsupported_open = lambda do |path, *args, **options, &block|
        next open_file.call(path, *args, **options, &block) unless path == child_lock_path

        open_file.call(path, *args, **options) do |file|
          file.define_singleton_method(:flock) { |*| raise NotImplementedError }
          block.call(file)
        end
      end

      File.stub(:open, unsupported_open) do
        assert_equal [child], Herb::Dev::ServerEntry.all.map(&:pid)
        assert entry.stop!
      end

      refute File.exist?(File.join(Herb::Dev::ServerEntry.servers_dir, "#{child}.json"))
    ensure
      Process.wait(child) if child
      entry&.remove
      listener&.close
    end

    test "a stale entry replaced while it is probed keeps the replacement" do
      Dir.mktmpdir do |root|
        stale_port = free_port
        replacement = Herb::Dev::ServerEntry.new(pid: Process.pid, port: free_port, project: root)
        registry = Class.new(Herb::Dev::ServerEntry) do
          define_singleton_method(:port_listening?) do |port, host|
            next super(port, host) unless port == stale_port

            replacement.save
            false
          end
        end
        Herb::Dev::ServerEntry.new(pid: Process.pid, port: stale_port, project: root).save

        begin
          registry.all

          assert_equal replacement.to_json, File.read(entry_path)
        ensure
          replacement.remove
        end
      end
    end

    test "a directory among the entries does not stop a scan" do
      directory = File.join(Herb::Dev::ServerEntry.servers_dir, "1.json")
      FileUtils.mkdir_p(directory)

      begin
        assert_equal [], Herb::Dev::ServerEntry.all
        assert File.directory?(directory)
      ensure
        Dir.rmdir(directory)
      end
    end

    test "an entry the scan has no permission to read is skipped and kept" do
      Dir.mktmpdir do |root|
        listener = TCPServer.new("127.0.0.1", 0)
        entry = Herb::Dev::ServerEntry.new(pid: Process.pid, port: listener.addr[1], project: root)
        entry.save
        read = File.method(:read)

        begin
          File.stub(:read, ->(path, *args) { path == entry_path ? raise(Errno::EACCES) : read.call(path, *args) }) do
            assert_equal [], Herb::Dev::ServerEntry.all
          end

          assert_equal entry.to_json, File.read(entry_path)
        ensure
          entry.remove
          listener.close
        end
      end
    end

    test "a read error that may pass fails the scan and keeps the entry" do
      Dir.mktmpdir do |root|
        listener = TCPServer.new("127.0.0.1", 0)
        entry = Herb::Dev::ServerEntry.new(pid: Process.pid, port: listener.addr[1], project: root)
        entry.save
        read = File.method(:read)

        begin
          File.stub(:read, ->(path, *args) { path == entry_path ? raise(Errno::EMFILE) : read.call(path, *args) }) do
            assert_raises(Errno::EMFILE) { Herb::Dev::ServerEntry.all }
          end

          assert_equal entry.to_json, File.read(entry_path)
        ensure
          entry.remove
          listener.close
        end
      end
    end

    test "a read error while rechecking a live entry fails the scan" do
      server_entry = Herb::Dev::ServerEntry.new(pid: Process.pid, port: free_port, project: "/tmp/project")
      server_entry.lock
      server_entry.save
      read = File.method(:read)
      reads = 0

      read_then_fail = lambda do |path, *args|
        reads += 1 if path == entry_path
        reads > 1 && path == entry_path ? raise(Errno::EMFILE) : read.call(path, *args)
      end

      File.stub(:read, read_then_fail) do
        assert_raises(Errno::EMFILE) { Herb::Dev::ServerEntry.all }
      end
    ensure
      server_entry&.remove
    end

    test "an entry that cannot be parsed is removed by a scan" do
      File.write(entry_path, '{"pid":')

      assert_equal [], Herb::Dev::ServerEntry.all
      refute File.exist?(entry_path)
    end

    test "a stale entry replaced by one that cannot be parsed yet keeps the replacement" do
      Dir.mktmpdir do |root|
        stale_port = free_port
        registry = Class.new(Herb::Dev::ServerEntry) do
          define_singleton_method(:port_listening?) do |port, host|
            next super(port, host) unless port == stale_port

            File.write(File.join(Herb::Dev::ServerEntry.servers_dir, "#{Process.pid}.json"), '{"pid":')
            false
          end
        end
        Herb::Dev::ServerEntry.new(pid: Process.pid, port: stale_port, project: root).save

        begin
          registry.all

          assert_equal '{"pid":', File.read(entry_path)
        ensure
          FileUtils.rm_f(entry_path)
        end
      end
    end

    test "a registry folder with glob characters in its name is scanned as a literal path" do
      previous = Herb::Dev::ServerEntry.servers_dir

      Dir.mktmpdir do |root|
        Herb::Dev::ServerEntry.servers_dir = File.join(root, "registry[1]")
        listener = TCPServer.new("127.0.0.1", 0)
        entry = Herb::Dev::ServerEntry.new(pid: Process.pid, port: listener.addr[1], project: root)
        entry.save

        begin
          assert_equal entry.port, Herb::Dev::ServerEntry.find_by_project(root)&.port
        ensure
          entry.remove
          listener.close
        end
      end
    ensure
      Herb::Dev::ServerEntry.servers_dir = previous
    end

    test "a relative registry folder is stored as an absolute frozen path" do
      previous = Herb::Dev::ServerEntry.servers_dir
      Herb::Dev::ServerEntry.servers_dir = "tmp/registry"

      assert_equal File.expand_path("tmp/registry"), Herb::Dev::ServerEntry.servers_dir
      assert_predicate Herb::Dev::ServerEntry.servers_dir, :frozen?
    ensure
      Herb::Dev::ServerEntry.servers_dir = previous
    end

    test "the registry lives in the home directory unless told otherwise" do
      previous = Herb::Dev::ServerEntry.servers_dir
      Herb::Dev::ServerEntry.servers_dir = nil

      assert_equal File.expand_path("~/.herb/dev-servers"), Herb::Dev::ServerEntry.servers_dir
    ensure
      Herb::Dev::ServerEntry.servers_dir = previous
    end
  end
end
