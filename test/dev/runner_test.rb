# frozen_string_literal: true

require "tmpdir"
require "fileutils"
require "open3"

require "minitest/mock"

require_relative "../test_helper"
require_relative "../../lib/herb/dev/runner"
require_relative "../../lib/herb/dev/server"
require_relative "../../lib/herb/dev"

module Dev
  class RunnerTest < Minitest::Spec
    class FakeWebSocket
      attr_reader :messages #: Array[Hash[Symbol, untyped]]

      def initialize
        @messages = []
      end

      def client_count
        1
      end

      def broadcast(message, **)
        @messages << message
      end
    end

    BROKEN = "<div>\n  <form>\n</div>\n" #: String

    def broadcast_for(current_content, previous_content)
      websocket = FakeWebSocket.new
      pipeline = Herb::Dev::Pipeline.new(server: websocket, compiler: -> {})

      event = Herb::Dev::Watcher::Event.new(
        kind: :changed,
        path: "/app/views/posts/index.html.erb",
        relative_path: "app/views/posts/index.html.erb",
        previous: previous_content,
        current: current_content
      )

      capture_io { pipeline.handle_event(event) }

      websocket.messages.first
    end

    test "names the parser as what found the error, not itself as what delivered it" do
      error = broadcast_for(BROKEN, "")[:errors].first
      parsed = Herb.parse(BROKEN, strict: true, analyze: true).errors.first.to_diagnostic(template: "app/views/posts/index.html.erb")

      assert_equal "Herb Parser", error[:origin]
      assert_equal parsed.origin, error[:origin]
    end

    test "sends the code and suggestion the same error would carry off the page" do
      error = broadcast_for(BROKEN, "")[:errors].first
      parsed = Herb.parse(BROKEN, strict: true, analyze: true).errors.first.to_diagnostic(template: "app/views/posts/index.html.erb")

      assert_equal parsed.code, error[:code]
      assert_equal parsed.suggestion, error[:suggestion]
      assert_equal parsed.message, error[:message]
    end

    test "sends the whole file with the errors, so the panel can highlight it" do
      assert_equal BROKEN, broadcast_for(BROKEN, "")[:source]
    end

    test "sends the content it just read, not the content it replaced" do
      assert_equal BROKEN, broadcast_for(BROKEN, "<div>\n</div>\n")[:source]
    end

    test "a fixed file broadcasts a clearing schema and never a fixed message" do
      websocket = FakeWebSocket.new
      pipeline = Herb::Dev::Pipeline.new(server: websocket, compiler: -> {})

      broken = Herb::Dev::Watcher::Event.new(kind: :changed, path: "/a", relative_path: "a.html.erb", previous: "<div></div>", current: BROKEN)
      fixed = Herb::Dev::Watcher::Event.new(kind: :changed, path: "/a", relative_path: "a.html.erb", previous: BROKEN, current: "<div>\n  <form></form>\n</div>\n")

      capture_io do
        pipeline.handle_event(broken)
        pipeline.handle_event(fixed)
      end

      types = websocket.messages.map { |message| message[:type] }

      assert_equal ["error", "schema", "invalidate"], types

      schema = websocket.messages.find { |message| message[:type] == "schema" }

      assert_equal [], schema[:diagnostics]
    end

    test "text_changed is patchable" do
      diff_result = Herb.diff("<div>Hello</div>", "<div>World</div>")

      assert Herb::Dev::Runner.can_patch?(diff_result.operations)
      assert_equal 1, diff_result.operation_count
      assert_equal :text_changed, diff_result.operations[0].type
    end

    test "attribute_value_changed is patchable" do
      diff_result = Herb.diff('<div class="old">Content</div>', '<div class="new">Content</div>')

      assert Herb::Dev::Runner.can_patch?(diff_result.operations)
      assert_equal 1, diff_result.operation_count
      assert_equal :attribute_value_changed, diff_result.operations[0].type
    end

    test "attribute_added is patchable" do
      diff_result = Herb.diff("<div>Content</div>", '<div id="main">Content</div>')

      assert Herb::Dev::Runner.can_patch?(diff_result.operations)
      assert_equal 1, diff_result.operation_count
      assert_equal :attribute_added, diff_result.operations[0].type
    end

    test "attribute_removed is patchable" do
      diff_result = Herb.diff('<div id="main">Content</div>', "<div>Content</div>")

      assert Herb::Dev::Runner.can_patch?(diff_result.operations)
      assert_equal 1, diff_result.operation_count
      assert_equal :attribute_removed, diff_result.operations[0].type
    end

    test "node_inserted triggers reload" do
      diff_result = Herb.diff("<div></div>", "<div><span>New</span></div>")

      refute Herb::Dev::Runner.can_patch?(diff_result.operations)
    end

    test "node_removed triggers reload" do
      diff_result = Herb.diff("<div><span>Old</span></div>", "<div></div>")

      refute Herb::Dev::Runner.can_patch?(diff_result.operations)
    end

    test "erb_content_changed triggers reload" do
      diff_result = Herb.diff("<%= foo %>", "<%= bar %>")

      refute Herb::Dev::Runner.can_patch?(diff_result.operations)
    end

    test "inserting ERB node triggers reload" do
      diff_result = Herb.diff("<div>Hello</div>", "<div><%= name %></div>")

      refute Herb::Dev::Runner.can_patch?(diff_result.operations)
    end

    test "identical templates produce no operations" do
      diff_result = Herb.diff("<div>Hello</div>", "<div>Hello</div>")

      assert diff_result.identical?
      assert_equal 0, diff_result.operation_count
    end

    test "multiple patchable operations are all patchable" do
      diff_result = Herb.diff('<div class="old">Hello</div>', '<div class="new">World</div>')

      assert Herb::Dev::Runner.can_patch?(diff_result.operations)
      assert_equal 2, diff_result.operation_count
    end

    test "mixed patchable and non-patchable triggers reload" do
      diff_result = Herb.diff('<div class="old">Hello</div>', '<div class="new">Hello</div><span>New</span>')

      refute Herb::Dev::Runner.can_patch?(diff_result.operations)
    end

    test "indexing writes no cursor escapes when stdout is not a terminal" do
      directory = File.realpath(Dir.mktmpdir("herb_dev_runner_test"))

      File.write(File.join(directory, "index.html.erb"), "<div>Hello</div>\n")

      config = Herb::Configuration.load(directory)

      watcher = Herb::Dev::Watcher.new(config: config, root: directory) { |event| event }
      pipeline = Herb::Dev::Pipeline.new(server: FakeWebSocket.new, compiler: -> {})

      output, = capture_io do
        Herb::Dev::Runner.new(path: directory).send(:index_files, watcher, pipeline)
      end

      assert_equal "  Files:     1 template indexed\n", output
    ensure
      FileUtils.rm_rf(directory)
      Herb.reset_configuration!
    end

    class TerminalOutput < StringIO
      def tty?
        true
      end
    end

    def index_on_terminal(process_name)
      directory = File.realpath(Dir.mktmpdir("herb_dev_runner_test"))

      File.write(File.join(directory, "index.html.erb"), "<div>Hello</div>\n")

      config = Herb::Configuration.load(directory)
      watcher = Herb::Dev::Watcher.new(config: config, root: directory) { |event| event }
      pipeline = Herb::Dev::Pipeline.new(server: FakeWebSocket.new, compiler: -> {})

      with_process_name(process_name) do
        on_terminal { Herb::Dev::Runner.new(path: directory).send(:index_files, watcher, pipeline) }
      end
    ensure
      FileUtils.rm_rf(directory)
      Herb.reset_configuration!
    end

    def on_terminal
      previous_stdout = $stdout
      $stdout = TerminalOutput.new

      yield

      $stdout.string
    ensure
      $stdout = previous_stdout
    end

    def with_process_name(process_name)
      previous = ENV.fetch("PS", nil)
      process_name ? ENV["PS"] = process_name : ENV.delete("PS")

      yield
    ensure
      previous ? ENV["PS"] = previous : ENV.delete("PS")
    end

    test "indexing rewrites its placeholder line on a terminal of its own" do
      assert_equal "  Indexing files...\n\e[1A\e[2K  Files:     1 template indexed\n", index_on_terminal(nil)
    end

    test "indexing writes no cursor escapes on a terminal shared through a process manager" do
      assert_equal "  Files:     1 template indexed\n", index_on_terminal("herb")
    end

    def paint_error(previous, current, broken: [])
      runner = Herb::Dev::Runner.new
      runner.instance_variable_set(:@broken_files, Set.new(broken))

      classification = Herb::Dev::Classifier.new.call(previous, current)

      event = Herb::Dev::Watcher::Event.new(
        kind: :changed,
        path: "/app/views/posts/index.html.erb",
        relative_path: "app/views/posts/index.html.erb",
        previous: previous,
        current: current
      )

      output, = capture_io do
        runner.send(:paint_change, event, classification, "12:00:00", "index.html.erb")
      end

      output
    end

    test "prints the diagnostic with its source context and suggestion" do
      output = paint_error("", BROKEN)

      expected = [
        "    12:00:00 \u2717 error  \u2718 [MissingClosingTagError] Opening tag `<form>` at (2:3) doesn't have a matching closing tag `</form>` in the same scope.",
        "",
        "      app/views/posts/index.html.erb:2:3:",
        "        2 \u2502   <form>",
        "          \u2575   ~~~~~~",
        "",
        "    Add the closing tag, or make it self-closing.",
        "",
        ""
      ].join("\n")

      assert_equal expected, output
    end

    test "logs nothing when the template still carries only errors it already reported" do
      assert_equal "", paint_error(BROKEN, "<div id=\"x\">\n  <form>\n</div>\n")
    end

    test "a template indexed as broken paints clear without a diff against the source that never parsed" do
      output = paint_error(BROKEN, "<div>\n  <form></form>\n</div>\n", broken: ["app/views/posts/index.html.erb"])

      assert_equal "    12:00:00 \u2713 clear   index.html.erb\n\n", output
    end

    test "indexing counts the templates that do not parse" do
      directory = File.realpath(Dir.mktmpdir("herb_dev_runner_test"))

      File.write(File.join(directory, "good.html.erb"), "<div>Hello</div>\n")
      File.write(File.join(directory, "broken.html.erb"), BROKEN)

      config = Herb::Configuration.load(directory)
      watcher = Herb::Dev::Watcher.new(config: config, root: directory) { |event| event }
      pipeline = Herb::Dev::Pipeline.new(server: FakeWebSocket.new, compiler: -> {})
      broken = nil

      output, = capture_io do
        broken = Herb::Dev::Runner.new(path: directory).send(:index_files, watcher, pipeline)
      end

      assert_equal "  Files:     2 templates indexed, 1 doesn't parse\n", output
      assert_equal ["broken.html.erb"], broken
    ensure
      FileUtils.rm_rf(directory)
      Herb.reset_configuration!
    end

    test "a template remembered as broken broadcasts a clearing schema when it is repaired" do
      websocket = FakeWebSocket.new
      pipeline = Herb::Dev::Pipeline.new(server: websocket, compiler: -> {})
      pipeline.remember_broken({ "a.html.erb" => BROKEN })

      fixed = Herb::Dev::Watcher::Event.new(kind: :changed, path: "/a", relative_path: "a.html.erb", previous: BROKEN, current: "<div>\n  <form></form>\n</div>\n")

      capture_io { pipeline.handle_event(fixed) }

      assert_equal(["schema", "invalidate"], websocket.messages.map { |message| message[:type] })
    end

    test "a template remembered as broken stays on the list until it is repaired" do
      websocket = FakeWebSocket.new
      pipeline = Herb::Dev::Pipeline.new(server: websocket, compiler: -> {})
      pipeline.remember_broken({ "a.html.erb" => BROKEN })

      assert_equal ["a.html.erb"], pipeline.broken_files

      fixed = Herb::Dev::Watcher::Event.new(kind: :changed, path: "/a", relative_path: "a.html.erb", previous: BROKEN, current: "<div>\n  <form></form>\n</div>\n")

      capture_io { pipeline.handle_event(fixed) }

      assert_equal [], pipeline.broken_files
    end

    test "a template that only fails to compile is broken too, and carries its diagnostics" do
      websocket = FakeWebSocket.new
      compiled = Struct.new(:mode, :manifest, :version, :slot_entries, :statics, :static_markup, :diagnostics)
      diagnostics = [{ message: "slot outside a region", severity: :error }]
      compiler = ->(_source, _path) { compiled.new(:client, {}, "v1", [], {}, nil, diagnostics) }
      pipeline = Herb::Dev::Pipeline.new(server: websocket, compiler: -> { compiler })

      event = Herb::Dev::Watcher::Event.new(kind: :changed, path: "/b", relative_path: "b.html.erb", previous: "<div>Hello</div>\n", current: "<div>Bye</div>\n")

      capture_io { pipeline.handle_event(event) }

      assert_equal ["b.html.erb"], pipeline.broken_files
      assert_equal [{ file: "b.html.erb", diagnostics: diagnostics }], pipeline.broken_entries
    end

    test "a broken template carries the source and errors, so a late browser can render them" do
      websocket = FakeWebSocket.new
      pipeline = Herb::Dev::Pipeline.new(server: websocket, compiler: -> {})

      pipeline.remember_broken({ "a.html.erb" => BROKEN })

      entry = pipeline.broken_entries.first
      expected = Herb::Dev::Protocol.error(file: "a.html.erb", source: BROKEN, errors: Herb.parse(BROKEN, strict: true, analyze: true).errors)

      assert_equal BROKEN, entry[:source]
      assert_equal expected[:errors], entry[:errors]
    end

    test "a template that compiles clean drops off the broken list" do
      websocket = FakeWebSocket.new
      compiled = Struct.new(:mode, :manifest, :version, :slot_entries, :statics, :static_markup, :diagnostics)
      compiler = ->(_source, _path) { compiled.new(:client, {}, "v1", [], {}, nil, []) }
      pipeline = Herb::Dev::Pipeline.new(server: websocket, compiler: -> { compiler })

      pipeline.remember_broken({ "b.html.erb" => BROKEN })

      assert_equal ["b.html.erb"], pipeline.broken_files

      event = Herb::Dev::Watcher::Event.new(kind: :changed, path: "/b", relative_path: "b.html.erb", previous: BROKEN, current: "<div>Bye</div>\n")

      capture_io { pipeline.handle_event(event) }

      assert_equal [], pipeline.broken_files
    end

    test "a changed .herb.yml is reloaded, and one that can't be loaded keeps the previous configuration" do
      Dir.mktmpdir do |directory|
        root = File.realpath(directory)
        config_path = File.join(root, ".herb.yml")
        runner = Herb::Dev::Runner.new(path: root)
        config = Herb::Configuration.load(root)
        pipeline = Herb::Dev::Pipeline.new(server: FakeWebSocket.new, configuration: config, compiler: -> {})
        watcher = Herb::Dev::Watcher.new(config: config, root: root) { |event| runner.send(:reload_config, event, watcher, pipeline) }
        change = Struct.new(:kind, :path).new("modified", config_path)

        File.write(File.join(root, "a.html.erb"), "<% x = 1\n&& true %>")
        watcher.index

        output, = capture_io do
          ["parser:\n  ruby_version: \"3.4\"\n", "parser:\n  ruby_version: \"9.9\"\n", "- a\n", "false\n", "files:\n  exclude: \"tmp/**\"\n", "parser:\n  ruby_version: \"4.0\"\n"].each do |content|
            File.write(config_path, content)
            watcher.send(:handle, change)
          end
        end

        assert_equal <<-OUTPUT, output.gsub(/\d\d:\d\d:\d\d\.\d+/, "TIME")
    TIME ↻ config  .herb.yml (reloaded, 1 template, 1 doesn't parse)
    TIME ✗ config  .herb.yml (not reloaded: ruby_version "9.9" is not supported)
    TIME ✗ config  .herb.yml (not reloaded: expected a mapping, but got ["a"])
    TIME ✗ config  .herb.yml (not reloaded: expected a mapping, but got false)
    TIME ✗ config  .herb.yml (not reloaded: `files.exclude` must be a list of patterns, but got "tmp/**")
    TIME ↻ config  .herb.yml (reloaded, 1 template)
        OUTPUT
      end
    end

    test "a .herb.yml that breaks right before it is reloaded keeps the previous configuration" do
      Dir.mktmpdir do |directory|
        root = File.realpath(directory)
        config_path = File.join(root, ".herb.yml")
        runner = Herb::Dev::Runner.new(path: root)
        config = Herb::Configuration.load(root)
        pipeline = Herb::Dev::Pipeline.new(server: FakeWebSocket.new, configuration: config, compiler: -> {})
        watcher = Herb::Dev::Watcher.new(config: config, root: root) { nil }
        event = Herb::Dev::Watcher::Event.new(kind: :config, path: config_path, relative_path: ".herb.yml", previous: nil, current: "framework: ruby\n")

        File.write(config_path, "- a\n")

        output, error = capture_io { runner.send(:reload_config, event, watcher, pipeline) }

        assert_equal "    TIME ✗ config  .herb.yml (not reloaded: expected a mapping, but got [\"a\"])\n", output.gsub(/\d\d:\d\d:\d\d\.\d+/, "TIME")
        assert_equal "", error
      end
    end

    test "a .herb.yml replaced by a named pipe keeps the previous configuration" do
      Dir.mktmpdir do |directory|
        root = File.realpath(directory)
        config_path = File.join(root, ".herb.yml")
        File.write(config_path, "framework: ruby\n")

        runner = Herb::Dev::Runner.new(path: root)
        config = Herb::Configuration.load(root)
        pipeline = Herb::Dev::Pipeline.new(server: FakeWebSocket.new, configuration: config, compiler: -> {})
        watcher = Herb::Dev::Watcher.new(config: config, root: root) { |event| runner.send(:reload_config, event, watcher, pipeline) }

        File.delete(config_path)
        File.mkfifo(config_path)

        output, = capture_io do
          handling = Thread.new { watcher.send(:handle, Struct.new(:kind, :path).new("created", config_path)) }
          handling.join(2) || handling.kill
        end

        assert_equal "    TIME ✗ config  .herb.yml (not reloaded: expected a regular file)\n", output.gsub(/\d\d:\d\d:\d\d\.\d+/, "TIME")
      end
    end

    test "a repeated event for unchanged content emits nothing from the watcher" do
      directory = File.realpath(Dir.mktmpdir("herb_dev_runner_test"))
      path = File.join(directory, "index.html.erb")

      File.write(path, BROKEN)

      config = Herb::Configuration.load(directory)
      events = []
      watcher = Herb::Dev::Watcher.new(config: config, root: directory) { |event| events << event }

      watcher.index

      raw = Struct.new(:kind, :path).new("modified", path)

      watcher.send(:handle, raw)
      watcher.send(:handle, raw)

      assert_empty events
    ensure
      FileUtils.rm_rf(directory)
      Herb.reset_configuration!
    end

    test "an error already reported is not repeated when a new one joins it" do
      broken_once = "<div>\n  <form>\n</div>\n"
      broken_twice = "<div>\n  <form>\n  <span>\n</div>\n"

      output = paint_error(broken_once, broken_twice)

      expected = [
        "    12:00:00 \u2717 error  \u2718 [MissingClosingTagError] Opening tag `<span>` at (3:3) doesn't have a matching closing tag `</span>` in the same scope.",
        "",
        "      app/views/posts/index.html.erb:3:3:",
        "        3 \u2502   <span>",
        "          \u2575   ~~~~~~",
        "",
        "    Add the closing tag, or make it self-closing.",
        "",
        ""
      ].join("\n")

      assert_equal expected, output
    end

    test "picks another port when something else uses the default one" do
      default_port = Herb::Dev::Server::DEFAULT_PORT

      Herb::Dev::Server.stub(:port_available?, ->(port, **) { port != default_port }) do
        assert_equal default_port + 1, Herb::Dev::Runner.new.send(:find_port)
      end
    end

    test "looks for a port on the host it was given" do
      hosts = []

      Herb::Dev::Server.stub(:port_available?, ->(_port, host:) { hosts << host }) do
        Herb::Dev::Runner.new(host: "0.0.0.0").send(:find_port)
      end

      assert_equal ["0.0.0.0"], hosts
    end

    test "starts the server on the host it was given" do
      Dir.mktmpdir do |root|
        hosts = []
        stop = lambda do |host:, **|
          hosts << host
          raise Interrupt
        end

        Herb::Dev::Server.stub(:new, stop) do
          capture_io do
            assert_raises(SystemExit) { Herb::Dev::Runner.new(path: root, host: "0.0.0.0").run }
          end
        end

        assert_equal ["0.0.0.0"], hosts
      end
    end

    test "aborts when it cannot listen on the host it was given" do
      Dir.mktmpdir do |root|
        _output, error = capture_io do
          assert_raises(SystemExit) { Herb::Dev::Runner.new(path: root, host: "192.0.2.1").run }
        end

        assert_match(/^Herb dev server not started. Cannot listen on '192.0.2.1': /, error)
      end
    end

    test "aborts when the system does not support the address family" do
      Dir.mktmpdir do |root|
        _output, error = capture_io do
          Herb::Dev::Server.stub(:bind, ->(*) { raise Errno::EAFNOSUPPORT }) do
            assert_raises(SystemExit) { Herb::Dev::Runner.new(path: root, host: "::1").run }
          end
        end

        assert_match(/^Herb dev server not started. Cannot listen on '::1': /, error)
      end
    end

    test "aborts when a link-local address has no interface" do
      Dir.mktmpdir do |root|
        _output, error = capture_io do
          Herb::Dev::Server.stub(:bind, ->(*) { raise Errno::EINVAL }) do
            assert_raises(SystemExit) { Herb::Dev::Runner.new(path: root, host: "fe80::1").run }
          end
        end

        assert_match(/^Herb dev server not started. Cannot listen on 'fe80::1': /, error)
      end
    end

    test "a restart stops no server when it cannot listen on the host it was given" do
      stopped = []
      entry = Object.new
      entry.define_singleton_method(:stop!) { stopped << true }

      Herb::Dev::ServerEntry.stub(:all, [entry]) do
        _output, error = capture_io do
          assert_raises(SystemExit) { Herb::Dev::Runner.new(host: "192.0.2.1").restart }
        end

        assert_match(/^Herb dev server not started. Cannot listen on '192.0.2.1': /, error)
      end

      assert_empty stopped
    end

    def run_without_gem(name)
      script = <<~RUBY
        require "herb"
        require "herb/dev/runner"

        Herb::Dependencies.singleton_class.prepend(Module.new do
          def ensure_installed(name, ...)
            raise LoadError, "missing \#{name}" if name == ARGV.first

            super
          end
        end)

        begin
          Herb::Dev::Runner.new.run
        rescue LoadError, SystemExit => e
          print e.class
        end
      RUBY

      output, = Open3.capture2(RbConfig.ruby, "-I", File.expand_path("../../lib", __dir__), "-e", script, name, err: File::NULL)
      output
    end

    test "a missing cruise gem ends the run without another error" do
      assert_equal "SystemExit", run_without_gem("cruise")
    end

    test "a missing websocket gem is the error that ends the run" do
      assert_equal "LoadError", run_without_gem("websocket")
    end

    test "aborts with install instructions when the cruise gem cannot be loaded in a bundle" do
      expected = <<~MESSAGE
        The 'cruise' gem (>= 0.5.1) is required for the Herb Dev Server.

        Install it:
          gem install cruise

        or add to your Gemfile:
          bundle add cruise

        or update it:
          bundle update cruise
      MESSAGE

      assert_output("", expected) do
        Herb::Dependencies.stub(:ensure_installed, ->(*) { raise LoadError, "Herb needs the `cruise` gem." }) do
          assert_raises(SystemExit) { Herb::Dev::Runner.new.send(:require_cruise) }
        end
      end
    end

    test "uses the port it was given" do
      assert_equal 8711, Herb::Dev::Runner.new(port: 8711).send(:find_port)
    end
  end
end
