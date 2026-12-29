# frozen_string_literal: true

require_relative "../test_helper"
require_relative "../../lib/herb/dev"
require_relative "../../lib/herb/engine"
require_relative "../../lib/herb/engine/visitors/debug_visitor"

module Dev
  class PipelineTest < Minitest::Spec
    class FakeServer
      attr_reader :messages #: Array[Array[untyped]]

      def initialize
        @messages = []
      end

      def broadcast(message, to: :all)
        @messages << [message, to]
      end
    end

    class BrokenRecordingServer < FakeServer
      attr_accessor :pipeline #: Herb::Dev::Pipeline?
      attr_reader :broken_at_broadcast #: Array[Array[untyped]]

      def initialize
        super
        @broken_at_broadcast = []
      end

      def broadcast(message, to: :all)
        @broken_at_broadcast << [message[:type], pipeline.broken_entries.map { |entry| entry[:file] }]
        super
      end
    end

    Compiled = Struct.new(:mode, :manifest, :version, :slot_entries, :statics, :static_markup, :diagnostics)

    def event(kind, relative_path, previous, current)
      Herb::Dev::Watcher::Event.new(
        kind: kind,
        path: "/app/#{relative_path}",
        relative_path: relative_path,
        previous: previous,
        current: current
      )
    end

    def compiled(version: "abcd1234", mode: :client, diagnostics: [], slot_entries: [], states: nil, statics: nil) # rubocop:disable Metrics/ParameterLists
      Compiled.new(mode, { "names" => {}, "states" => states }, version, slot_entries, statics, nil, diagnostics)
    end

    def configuration_for(ruby_version)
      Dir.mktmpdir do |root|
        File.write(File.join(root, ".herb.yml"), "parser:\n  ruby_version: \"#{ruby_version}\"\n")

        Herb::Configuration.load(root)
      end
    end

    def pipeline(server, compiler: nil)
      Herb::Dev::Pipeline.new(server: server, compiler: -> { compiler })
    end

    test "the first compile leaves changed statics unknown, the second names the changed keys" do
      server = FakeServer.new
      results = [
        compiled(statics: { "9:item" => "<li>old</li>", "8:0" => "arm" }),
        compiled(statics: { "9:item" => "<li>new</li>", "8:0" => "arm" })
      ]
      subject = pipeline(server, compiler: ->(_source, _path) { results.shift })

      subject.handle_event(event(:changed, "a.html.erb", "<p>a</p>", "<p>b</p>"))
      subject.handle_event(event(:changed, "a.html.erb", "<p>b</p>", "<p>c</p>"))

      schemas = server.messages.map(&:first).select { |message| message[:type] == "schema" }

      assert_nil schemas[0][:changed_statics]
      assert_equal ["9:item"], schemas[1][:changed_statics]
    end

    test "another ruby_version reports which templates stop and start parsing" do
      server = FakeServer.new
      older, newer = ["3.4", "4.0"].map { |version| configuration_for(version) }
      pipeline = Herb::Dev::Pipeline.new(server: server, configuration: older, compiler: -> {})
      sources = { "a.html.erb" => "<% x = 1\n&& true %>", "b.html.erb" => "<p>Hi</p>" }

      assert_equal ["a.html.erb"], pipeline.remember_broken(sources)

      pipeline.reconfigure(newer, sources)

      assert_equal [], pipeline.broken_files

      pipeline.reconfigure(older, sources)

      assert_equal ["a.html.erb"], pipeline.broken_files
      assert_equal([["schema", "a.html.erb"], ["invalidate", "a.html.erb"], ["error", "a.html.erb"]], server.messages.map { |message, _| [message[:type].to_s, message[:file]] })
    end

    OLDER_SYNTAX_ERROR = "<% x = 1\n&& true %>" #: String

    def reconfigured(source, compiler: nil, sources: { "a.html.erb" => source })
      server = FakeServer.new
      pipeline = Herb::Dev::Pipeline.new(server: server, configuration: configuration_for("3.4"), compiler: -> { compiler })

      yield pipeline if block_given?
      pipeline.remember_broken({ "a.html.erb" => source })
      server.messages.clear
      pipeline.reconfigure(configuration_for("4.0"), sources)

      [pipeline, server.messages.map(&:first)]
    end

    test "another configuration clears the errors of templates it no longer covers" do
      failing = ->(_source, _file) { compiled(diagnostics: [{ message: "no", severity: :error }]) }

      pipeline, messages = reconfigured(OLDER_SYNTAX_ERROR, compiler: failing, sources: {}) do |started|
        started.handle_event(event(:changed, "b.html.erb", "<p></p>", "<b></b>"))
      end

      assert_equal [], pipeline.broken_files
      assert_equal([["schema", "b.html.erb", []], ["schema", "a.html.erb", []]], messages.map { |message| message.values_at(:type, :file, :diagnostics) })
    end

    test "another configuration sends the remaining errors of a template that still does not parse" do
      pipeline, messages = reconfigured("#{OLDER_SYNTAX_ERROR}<div>")

      assert_equal([["error", ["MissingClosingTagError"]]], messages.map { |message| [message[:type], message[:errors].map { |error| error[:name] }] })
      assert_equal messages.first.except(:type), pipeline.broken_entries.first
    end

    test "another configuration sends nothing for a template with the same errors" do
      assert_equal [], reconfigured("<div>").last
    end

    test "a template that parses with another configuration is compiled before it counts as clean" do
      diagnostics = [{ message: "no", severity: :error }]
      pipeline, messages = reconfigured(OLDER_SYNTAX_ERROR, compiler: ->(_source, _file) { compiled(diagnostics: diagnostics) })

      assert_equal [{ file: "a.html.erb", diagnostics: diagnostics }], pipeline.broken_entries
      assert_equal([["schema", diagnostics], ["invalidate", nil]], messages.map { |message| message.values_at(:type, :diagnostics) })
    end

    test "a template that parses with another configuration maps no slots from its last compile" do
      entry = { index: 0, type: :text, node_path: [0], name: nil, attribute: nil }
      versions = ["one", "two"].each
      compiler = ->(_source, _file) { compiled(version: versions.next, slot_entries: [entry]) }

      _, messages = reconfigured(OLDER_SYNTAX_ERROR, compiler: compiler) do |started|
        started.handle_event(event(:changed, "a.html.erb", "<p></p>", "<b></b>"))
      end

      assert_equal([{ from: "one", to: "two" }, nil], messages.first.values_at(:version, :remap))
    end

    test "a template that parses with another configuration keeps its debug opt-out" do
      _, messages = reconfigured("#{OLDER_SYNTAX_ERROR}<%# herb:debug disable %>")

      assert_equal([["schema", nil], ["invalidate", true]], messages.map { |message| message.values_at(:type, :debug_disabled) })
    end

    test "a whitespace change broadcasts nothing" do
      server = FakeServer.new

      pipeline(server).handle_event(
        event(:changed, "a.html.erb", "<div>\n  <p>Hi</p>\n</div>\n", "<div>\n    <p>Hi</p>\n</div>\n")
      )

      assert_empty server.messages
    end

    test "a parse error broadcasts an error message" do
      server = FakeServer.new

      pipeline(server).handle_event(event(:changed, "a.html.erb", "<div></div>", "<div>\n  <form>\n</div>\n"))

      types = server.messages.map { |message, _| message[:type] }

      assert_equal ["error"], types
    end

    test "without a compiler a dynamic change is an invalidate telling browsers to fetch" do
      server = FakeServer.new

      pipeline(server).handle_event(event(:changed, "a.html.erb", "<p><%= a %></p>", "<p><%= b %></p>"))

      message, to = server.messages.first

      assert_equal "invalidate", message[:type]
      assert_equal "fetch", message[:scope]
      assert_nil message[:version]
      assert_equal :browsers, to
    end

    test "an invalidate says whether the file disables debug markup before or after the edit" do
      enabled = "<td><%= a %></td>"
      disabled = "<%# herb:debug disable %>\n<td><%= a %></td>"
      edits = [
        [disabled, disabled.sub("= a", "= b")],
        [disabled, enabled.sub("= a", "= b")],
        [enabled, disabled.sub("= a", "= b")],
        [enabled, enabled.sub("= a", "= b")]
      ]

      [nil, ->(_source, _path) { compiled }].each do |compiler|
        flags = edits.map { |previous, current|
          server = FakeServer.new
          pipeline(server, compiler: compiler).handle_event(event(:changed, "a.html.erb", previous, current))

          server.messages.map(&:first).find { |message| message[:type] == "invalidate" }[:debug_disabled]
        }

        assert_equal [true, true, true, false], flags
      end
    end

    test "an invalidate agrees with the debug visitor about which files disable debug markup" do
      templates = {
        "<%# herb:debug disable %>\n<%= a %>" => true,
        "<%#herb:debug disable%>\n<%= a %>" => true,
        "<%#- herb:debug disable -%>\n<%= a %>" => true,
        "<%#\n  herb:debug\n  disable\n%>\n<%= a %>" => true,
        "<%= a %><%# herb:debug disable %>" => true,
        "<%= foo do # herb:debug disable %>\n  <%= a %>\n<% end %>" => true,
        "<%= foo 1, # herb:debug disable\n  b: 2 do %>\n  <%= a %>\n<% end %>" => true,
        "<%= a %>" => false,
        "<p>herb:debug disable</p><%= a %>" => false,
        "<%= a(\"# herb:debug disable\") %>" => false,
        "<%# herb:debug disable later %>\n<%= a %>" => false,
        "<%# about herb:debug disable %>\n<%= a %>" => false,
        "<!-- herb:debug disable --><%= a %>" => false,
      }

      templates.each do |template, disabled|
        server = FakeServer.new
        pipeline(server).handle_event(event(:changed, "a.html.erb", template, "#{template}<%= changed %>"))

        compiled = Herb::Engine.new(template, visitors: [Herb::Engine::DebugVisitor.new]).src

        assert_equal disabled, server.messages.first.first[:debug_disabled], template
        assert_equal disabled, !compiled.include?("data-herb-debug-erb"), template
      end
    end

    test "without a compiler a static change is scoped static" do
      server = FakeServer.new

      pipeline(server).handle_event(event(:changed, "a.html.erb", "<p>Hi</p>", "<p>Hello</p>"))

      message, = server.messages.first

      assert_equal "static", message[:scope]
    end

    test "with a compiler a change broadcasts schema then invalidate to browsers" do
      server = FakeServer.new

      pipeline(server, compiler: ->(_source, _path) { compiled }).handle_event(
        event(:changed, "a.html.erb", "<p>Hi</p>", "<p>Hello</p>")
      )

      types = server.messages.map { |message, _| message[:type] }
      targets = server.messages.map { |_, to| to }.uniq

      assert_equal ["schema", "invalidate"], types
      assert_equal [:browsers], targets
    end

    test "the schema always carries diagnostics, and an empty array marks the file clean" do
      server = FakeServer.new

      pipeline(server, compiler: ->(_source, _path) { compiled }).handle_event(
        event(:changed, "a.html.erb", "<p>Hi</p>", "<p>Hello</p>")
      )

      schema, = server.messages.first

      assert_equal [], schema[:diagnostics]
    end

    test "an unchanged version with a moved state manifest scopes to state" do
      server = FakeServer.new
      manifests = [{ "reads" => { "count" => [0] } }, { "reads" => { "count" => [1] } }].each
      compiler = ->(_source, _path) { compiled(version: "same", states: manifests.next) }
      subject = pipeline(server, compiler: compiler)

      subject.handle_event(event(:changed, "a.html.erb", "<p><%= a %></p>", "<p><%= b %></p>"))
      server.messages.clear
      subject.handle_event(event(:changed, "a.html.erb", "<p><%= b %></p>", "<p><%= c %></p>"))

      invalidate, = server.messages.last

      assert_equal "state", invalidate[:scope]
      assert_equal "same", invalidate[:version]
    end

    test "an unchanged version with an unmoved state manifest scopes to fetch" do
      server = FakeServer.new
      compiler = ->(_source, _path) { compiled(version: "same", states: { "reads" => {} }) }
      subject = pipeline(server, compiler: compiler)

      subject.handle_event(event(:changed, "a.html.erb", "<p><%= a %></p>", "<p><%= b %></p>"))
      server.messages.clear
      subject.handle_event(event(:changed, "a.html.erb", "<p><%= b %></p>", "<p><%= c %></p>"))

      invalidate, = server.messages.last

      assert_equal "fetch", invalidate[:scope]
    end

    test "a changed version scopes a dynamic change to fetch" do
      server = FakeServer.new
      versions = ["v1", "v2"].each
      compiler = ->(_source, _path) { compiled(version: versions.next) }
      subject = pipeline(server, compiler: compiler)

      subject.handle_event(event(:changed, "a.html.erb", "<p><%= a %></p>", "<p><%= b %></p>"))
      server.messages.clear
      subject.handle_event(event(:changed, "a.html.erb", "<p><%= b %></p>", "<p><%= c %></p>"))

      schema, = server.messages.first
      invalidate, = server.messages.last

      assert_equal({ from: "v1", to: "v2" }, schema[:version])
      assert_equal "fetch", invalidate[:scope]
    end

    test "compile diagnostics enter the error state and a clean compile clears them" do
      server = FakeServer.new
      results = [
        compiled(diagnostics: [{ message: "bad state read", severity: :error }]),
        compiled
      ].each
      subject = pipeline(server, compiler: ->(_source, _path) { results.next })

      subject.handle_event(event(:changed, "a.html.erb", "<p>Hi</p>", "<p>Hello</p>"))

      first_schema, = server.messages.first

      assert_equal 1, first_schema[:diagnostics].length

      server.messages.clear
      subject.handle_event(event(:changed, "a.html.erb", "<p>Hello</p>", "<p>Howdy</p>"))

      second_schema, = server.messages.first

      assert_equal [], second_schema[:diagnostics]
    end

    test "a compiler raise becomes a diagnostics-only schema, not a crash" do
      server = FakeServer.new

      pipeline(server, compiler: ->(_source, _path) { raise "boom" }).handle_event(
        event(:changed, "a.html.erb", "<p>Hi</p>", "<p>Hello</p>")
      )

      schema, = server.messages.first

      assert_equal "schema", schema[:type]
      assert_equal 1, schema[:diagnostics].length

      assert_equal "RuntimeError: boom", schema[:diagnostics].first[:message]
    end

    test "a compiler answering nil degrades to the no-compiler path" do
      server = FakeServer.new

      pipeline(server, compiler: ->(_source, _path) {}).handle_event(
        event(:changed, "a.html.erb", "<p><%= a %></p>", "<p><%= b %></p>")
      )

      message, = server.messages.first

      assert_equal "invalidate", message[:type]
      assert_equal "fetch", message[:scope]
    end

    test "removing an errored file broadcasts a clearing schema" do
      server = FakeServer.new
      subject = pipeline(server)

      subject.handle_event(event(:changed, "a.html.erb", "<div></div>", "<div>\n  <form>\n</div>\n"))
      server.messages.clear
      subject.handle_event(event(:removed, "a.html.erb", "<div>\n  <form>\n</div>\n", nil))

      schema, = server.messages.first

      assert_equal "schema", schema[:type]
      assert_equal [], schema[:diagnostics]
    end

    test "removing a clean file broadcasts nothing" do
      server = FakeServer.new

      pipeline(server).handle_event(event(:removed, "a.html.erb", "<p>Hi</p>", nil))

      assert_empty server.messages
    end

    test "recovering from a parse error without a compiler broadcasts a clearing schema" do
      server = FakeServer.new
      subject = pipeline(server)

      subject.handle_event(event(:changed, "a.html.erb", "<div></div>", "<div>\n  <form>\n</div>\n"))
      server.messages.clear
      subject.handle_event(event(:changed, "a.html.erb", "<div>\n  <form>\n</div>\n", "<div>\n  <form></form>\n</div>\n"))

      types = server.messages.map { |message, _| message[:type] }

      assert_equal ["schema", "invalidate"], types
      assert_equal [], server.messages.find { |message, _| message[:type] == "schema" }.first[:diagnostics]
    end

    test "recovering from a parse error without a compiler clears the broken file before broadcasting" do
      server = BrokenRecordingServer.new
      server.pipeline = pipeline(server)

      server.pipeline.handle_event(event(:changed, "a.html.erb", "<div></div>", "<div>\n  <form>\n</div>\n"))
      server.broken_at_broadcast.clear
      server.pipeline.handle_event(event(:changed, "a.html.erb", "<div>\n  <form>\n</div>\n", "<div>\n  <form></form>\n</div>\n"))

      assert_equal [["schema", []], ["invalidate", []]], server.broken_at_broadcast
    end

    test "a clean compile clears the broken file before broadcasting" do
      server = BrokenRecordingServer.new
      results = [
        compiled(diagnostics: [{ message: "bad state read", severity: :error }]),
        compiled
      ].each
      server.pipeline = pipeline(server, compiler: ->(_source, _path) { results.next })

      server.pipeline.handle_event(event(:changed, "a.html.erb", "<p>Hi</p>", "<p>Hello</p>"))
      server.broken_at_broadcast.clear
      server.pipeline.handle_event(event(:changed, "a.html.erb", "<p>Hello</p>", "<p>Howdy</p>"))

      assert_equal [["schema", []], ["invalidate", []]], server.broken_at_broadcast
    end

    test "recovering from compile diagnostics without a compiler broadcasts a clearing schema" do
      server = FakeServer.new
      results = [compiled(diagnostics: [{ message: "bad state read", severity: :error }]), nil].each
      subject = pipeline(server, compiler: ->(_source, _path) { results.next })

      subject.handle_event(event(:changed, "a.html.erb", "<p>Hi</p>", "<p>Hello</p>"))
      server.messages.clear
      subject.handle_event(event(:changed, "a.html.erb", "<p>Hello</p>", "<p>Howdy</p>"))

      types = server.messages.map { |message, _| message[:type] }

      assert_equal ["schema", "invalidate"], types
      assert_equal [], server.messages.find { |message, _| message[:type] == "schema" }.first[:diagnostics]
      assert_equal [], subject.broken_entries
    end

    test "compile diagnostics are recorded before broadcasting" do
      server = BrokenRecordingServer.new
      server.pipeline = pipeline(server, compiler: ->(_source, _path) { compiled(diagnostics: [{ message: "bad state read", severity: :error }]) })

      server.pipeline.handle_event(event(:changed, "a.html.erb", "<p>Hi</p>", "<p>Hello</p>"))

      assert_equal [["schema", ["a.html.erb"]], ["invalidate", ["a.html.erb"]]], server.broken_at_broadcast
    end

    test "a rebuilt stylesheet broadcasts an asset message to browsers" do
      server = FakeServer.new
      subject = pipeline(server)

      subject.handle_event(event(:stylesheet, "app/assets/builds/tailwind.css", nil, nil))

      message, to = server.messages.first

      assert_equal({ type: "asset", kind: "stylesheet", file: "app/assets/builds/tailwind.css" }, message)
      assert_equal :browsers, to
    end

    test "a rebuilt script broadcasts its own asset kind" do
      server = FakeServer.new
      subject = pipeline(server)

      subject.handle_event(event(:script, "app/assets/builds/application.js", nil, nil))

      assert_equal({ type: "asset", kind: "script", file: "app/assets/builds/application.js" }, server.messages.first.first)
    end
  end
end
