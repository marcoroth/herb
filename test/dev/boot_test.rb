# frozen_string_literal: true

require "tmpdir"

require "minitest/mock"

require_relative "../test_helper"
require_relative "../../lib/herb/dev"
require_relative "../../lib/herb/dev/server"

module Dev
  class BootTest < Minitest::Spec
    def teardown
      Herb::Dev.shutdown
      Herb::Dev.compiler = nil
      super
    end

    def quiet
      ->(message) { (@logged ||= []) << message }
    end

    def logged
      @logged || []
    end

    def with_host_variable(value)
      previous = ENV.fetch("HERB_DEV_HOST", nil)
      ENV["HERB_DEV_HOST"] = value
      yield
    ensure
      ENV["HERB_DEV_HOST"] = previous
    end

    def booted_address(host)
      Dir.mktmpdir do |root|
        with_host_variable(host) do
          embedded = Herb::Dev.boot(root, environment: "development", logger: quiet)

          embedded.server.instance_variable_get(:@server).local_address.ip_address
        end
      ensure
        Herb::Dev.shutdown
      end
    end

    test "boots nothing outside development" do
      Dir.mktmpdir do |root|
        assert_nil Herb::Dev.boot(root, environment: "production", logger: quiet)
        assert_nil Herb::Dev.booted
      end
    end

    test "boots nothing and logs when the websocket gem cannot be loaded in a bundle" do
      Dir.mktmpdir do |root|
        missing = ->(name) { raise LoadError, "Herb needs the `#{name}` gem." if name == "websocket" }

        Herb::Dependencies.stub(:ensure_installed, missing) do
          assert_nil Herb::Dev.boot(root, environment: "development", logger: quiet)
        end

        assert_nil Herb::Dev.booted
        assert_equal ["Herb dev server not started. The 'websocket' gem is required, add it to the Gemfile."], logged
      end
    end

    test "boots nothing and logs when the cruise gem cannot be loaded in a bundle" do
      Dir.mktmpdir do |root|
        missing = ->(name) { raise LoadError, "Herb needs the `#{name}` gem." if name == "cruise" }

        Herb::Dependencies.stub(:ensure_installed, missing) do
          assert_nil Herb::Dev.boot(root, environment: "development", logger: quiet)
        end

        assert_nil Herb::Dev.booted
        assert_equal ["Herb dev server not started. The 'cruise' gem (>= 0.5.1) is required, add it to the Gemfile or run `bundle update cruise`."], logged
      end
    end

    test "boots nothing when a standalone server owns the project" do
      Dir.mktmpdir do |root|
        expanded = File.realpath(root)
        listener = TCPServer.new("127.0.0.1", 0)
        entry = Herb::Dev::ServerEntry.new(pid: Process.pid, port: listener.addr[1], project: expanded)
        entry.save

        begin
          assert_nil Herb::Dev.boot(root, environment: "development", logger: quiet)
          assert(logged.any? { |message| message.include?("already running") })
        ensure
          entry.remove
          listener.close
        end
      end
    end

    test "a stale entry whose PID now belongs to another process is cleared before booting on its port" do
      Dir.mktmpdir do |root|
        Dir.mktmpdir do |other|
          other_project = File.realpath(other)
          unrelated = Process.spawn(RbConfig.ruby, "-e", "sleep")
          port = Herb::Dev::Server.find_available_port
          entry = Herb::Dev::ServerEntry.new(pid: unrelated, port: port, project: other_project)
          entry.save

          begin
            embedded = Herb::Dev.boot(root, environment: "development", logger: quiet)

            skip "cruise unavailable" if embedded.nil? && logged.any? { |message| message.include?("cruise") }

            refute_nil embedded
            assert_equal port, embedded.server.port
            assert_nil Herb::Dev::ServerEntry.find_by_project(other_project)
            refute File.exist?(File.join(Herb::Dev::ServerEntry.servers_dir, "#{unrelated}.json"))
          ensure
            Herb::Dev.shutdown
            entry.remove
            Process.kill("KILL", unrelated)
            Process.wait(unrelated)
          end
        end
      end
    end

    test "boots once and answers the same handle for a second call" do
      Dir.mktmpdir do |root|
        first = Herb::Dev.boot(root, environment: "development", logger: quiet)

        skip "cruise unavailable" if first.nil? && logged.any? { |message| message.include?("cruise") }

        refute_nil first

        second = Herb::Dev.boot(root, environment: "development", logger: quiet)

        assert_same first, second
      ensure
        Herb::Dev.shutdown
      end
    end

    test "a booted server registers itself so the port is discoverable" do
      Dir.mktmpdir do |root|
        embedded = Herb::Dev.boot(root, environment: "development", logger: quiet)

        skip "cruise unavailable" if embedded.nil?

        expanded = File.realpath(root)
        entry = Herb::Dev::ServerEntry.find_by_project(expanded)

        assert_equal embedded.server.port, Herb::Dev::ServerEntry.port_for(expanded)
        assert_predicate entry, :embedded?
      ensure
        Herb::Dev.shutdown
      end
    end

    test "a booted server listens on the loopback interface by default" do
      assert_equal "127.0.0.1", booted_address(nil)
    end

    test "a booted server listens on the host from the environment" do
      assert_equal "0.0.0.0", booted_address("0.0.0.0")
    end

    test "boots nothing when it cannot listen on the host from the environment" do
      Dir.mktmpdir do |root|
        with_host_variable("192.0.2.1") do
          assert_nil Herb::Dev.boot(root, environment: "development", logger: quiet)
        end

        assert_equal 1, logged.size
        assert_match(/\AHerb dev server not started. Cannot listen on '192.0.2.1': /, logged.first)
      end
    end

    test "boots nothing when the system does not support the address family" do
      Dir.mktmpdir do |root|
        with_host_variable(nil) do
          Herb::Dev::Server.stub(:bind, ->(*) { raise Errno::EAFNOSUPPORT }) do
            assert_nil Herb::Dev.boot(root, environment: "development", logger: quiet)
          end
        end

        assert_equal 1, logged.size
        assert_match(/\AHerb dev server not started. Cannot listen on '127.0.0.1': /, logged.first)
      end
    end

    [Errno::EADDRNOTAVAIL, Errno::EADDRINUSE, Errno::EINVAL].each do |error|
      test "boots nothing when the server start raises #{error}" do
        Dir.mktmpdir do |root|
          with_host_variable(nil) do
            Herb::Dev::Server.stub(:find_available_port, 65_000) do
              Herb::Dev::Server.stub(:bind, ->(*) { raise error }) do
                assert_nil Herb::Dev.boot(root, environment: "development", logger: quiet)
              end
            end
          end

          assert_nil Herb::Dev.booted
          assert_equal 1, logged.size
          assert_match(/\AHerb dev server not started. Cannot listen on '127.0.0.1': /, logged.first)
        end
      end
    end

    test "logs one line per template event through the boot logger" do
      Dir.mktmpdir do |root|
        embedded = Herb::Dev.boot(root, environment: "development", logger: quiet)

        skip "cruise unavailable" if embedded.nil?

        logged.clear

        embedded.pipeline.handle_event(
          Herb::Dev::Watcher::Event.new(
            kind: :changed,
            path: "#{root}/a.html.erb",
            relative_path: "a.html.erb",
            previous: "<p>Hi</p>",
            current: "<p>Hello</p>"
          )
        )

        assert_equal ["a.html.erb changed (static, 1 operation)"], logged
      ensure
        Herb::Dev.shutdown
      end
    end

    test "shutdown stops the server and clears the registry entry" do
      Dir.mktmpdir do |root|
        embedded = Herb::Dev.boot(root, environment: "development", logger: quiet)

        skip "cruise unavailable" if embedded.nil?

        expanded = File.realpath(root)

        Herb::Dev.shutdown

        assert_nil Herb::Dev.booted
        assert_nil Herb::Dev::ServerEntry.find_by_project(expanded)
      end
    end
  end
end
