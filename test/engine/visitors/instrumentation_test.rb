# frozen_string_literal: true

require_relative "../../test_helper"
require "minitest/mock"
require "prism"
require "herb/engine/visitors/instrumentation_visitor"
require "herb/engine/validators/render_validator"

module Engine
  class InstrumentationTest < Minitest::Spec
    include SnapshotUtils

    FILENAME = "app/views/test.html.erb"

    RENDERS = {
      "a partial" => %(<%= render "posts/card" %>),
      "a collection" => %(<%= render partial: "card", collection: @posts %>),
      "a layout" => %(<%= render layout: "box" do %>inner<% end %>),
      "a template" => %(<%= render template: "posts/show" %>),
      "an object, which only Rails can classify" => %(<%= render @post %>),
    }.freeze

    SOURCES = {
      "plain output" => "<div><%= 1 + 1 %></div>",
      "a block" => "<% [1, 2].each do |n| %><%= n %><% end %>",
      "an assignment carried to a later tag" => "<% total = 40 + 2 %><%= total %>",
      "an output assignment" => "<%= total = 7 %>",
      "a conditional" => "<% if true %>yes<% else %>no<% end %>",
      "a comment" => "<%# ignored %>ok",
      "markup around a tag" => "<p>before</p><%= 1 %><p>after</p>",
      "raw output" => %(<%== "<b>raw</b>" %>),
      "an escaped output" => %(<%= "<b>escaped</b>" %>),
      "a trimmed output" => "<p>\n  <%= 1 -%>\n</p>\n",
      "a trimmed statement" => "<p>\n  <%- total = 1 -%>\n  <%= total %>\n</p>\n",
      "a raw output with a trimmed closing" => %(<p>\n  <%== "<b>raw</b>" -%>\n</p>\n),
      "an output tag followed by a newline" => %(<%= "x" %>\n<p></p>\n),
      "a literal tag" => %(<%% x %><%%= y %>\n),
      "an output inside literal tags" => %(<%% if a %><%= "y" %><%% end %>),
      "an output in an attribute value" => %(<a title="<%= %("quoted" & <b>) %>">x</a>),
      "an output in an unquoted attribute value" => %(<a title=<%= "one two" %>>x</a>),
      "an output assignment in an attribute value" => %(<a class="<%= tone = "red" %>"><%= tone %></a>),
      "a conditional in an attribute value" => %(<a class="a <% if true %>b<% end %> c">x</a>),
      "a conditional around an attribute" => %(<a <% if true %>class="<%= "b" %>"<% end %>>x</a>),
      "an output in an attribute name" => %(<a data-<%= "name" %>="1">x</a>),
      "a case" => "<% case 2 %>\n<% when 1 %>\n  <%= 1 %>\n<% when 2 %>\n  <%= 2 %>\n<% end %>\n",
      "a case that falls through to its else" => "<% case 3 %><% when 1 %><%= 1 %><% else %><%= 3 %><% end %>",
      "a case with patterns" => "<% case { id: 7 } %>\n<% in { id: } %>\n  <%= id %>\n<% end %>\n",
    }.freeze

    def instrumented(source)
      assert_compiled_snapshot(source, filename: FILENAME, visitors: [Herb::Engine::InstrumentationVisitor.new])
    end

    def compile(source, instrument: true, **)
      visitors = instrument ? [Herb::Engine::InstrumentationVisitor.new] : []

      Herb::Engine.new(source, filename: FILENAME, visitors: visitors, **).src
    end

    def render(source, instrument: true, **)
      Object.new.instance_eval(compile(source, instrument: instrument, **))
    end

    describe "what it emits" do
      test "wraps an output tag" do
        instrumented("<div><%= title %></div>")
      end

      test "frames a block rather than wrapping it" do
        instrumented("<% items.each do |item| %><%= item %><% end %>")
      end

      test "frames an assignment rather than wrapping it" do
        instrumented("<%= total = 1 %>")
      end

      test "opens and closes around a statement" do
        instrumented("<% total = 1 %>")
      end

      test "leaves a comment alone" do
        instrumented("<%# nothing to see %>")
      end

      test "reaches into a conditional" do
        instrumented("<% if admin? %><%= secret %><% end %>")
      end

      test "wraps an output tag in a template that ends with a blank line" do
        instrumented("<div><%= title %></div>\n\n")
      end

      test "keeps an instrumented block after an elsif condition on a new line" do
        source = <<~ERB
          <div>
            <% if condition %>
              <%= render(menu) do %>
              <% end %>
            <% elsif !metered? && active? %>
              <%= render(other) do %>
              <% end %>
            <% end %>
          </div>
        ERB

        instrumented(source)
      end

      test "leaves a custom erb opener alone" do
        source = <<~ERB
          <h1><%= title %></h1>
          <%graphql
            fragment User on User {
              ...Avatar
            }
          %>
        ERB

        assert_compiled_snapshot(
          source,
          filename: FILENAME,
          parser_options: { erb_openers: ["graphql"] },
          visitors: [Herb::Engine::InstrumentationVisitor.new]
        )
      end

      test "keeps a raw output tag raw" do
        instrumented(%(<%== "<b>raw</b>" %>))
      end

      test "keeps the trim markers of a tag it rewraps" do
        instrumented("<p>\n  <%- total = 1 -%>\n  <%= total -%>\n</p>\n")
      end

      test "leaves a literal tag alone" do
        instrumented(%(<%% if admin? %><%= secret %><%% end %>))
      end

      test "reaches into an attribute value" do
        instrumented(%(<a class="<%= tone %>" href="<%= url %>"><%= title %></a>))
      end

      test "reaches into an attribute behind a condition" do
        instrumented(%(<a <% if active? %>class="<%= tone %>"<% end %>>x</a>))
      end

      test "reaches into an open tag behind a condition" do
        instrumented(%(<% if active? %><div class="<%= tone %>"><% end %>x<% if active? %></div><% end %>))
      end

      test "reaches into the branches of a case" do
        instrumented("<% case status %><% when :active %><%= active %><% when :archived %><%= archived %><% else %><%= unknown %><% end %>")
      end

      test "reaches into the branches of a case with patterns" do
        instrumented("<% case status %><% in Symbol => name %><%= name %><% end %>")
      end
    end

    describe "what it must not change" do
      SOURCES.each do |name, source|
        test "renders #{name} the same as an uninstrumented template" do
          assert_equal render(source, instrument: false), render(source)
        end

        test "renders #{name} the same as an uninstrumented escaping template" do
          assert_equal render(source, instrument: false, escape: true), render(source, escape: true)
        end
      end
    end

    describe "what it attributes" do
      def observed(source)
        compiled = compile(source)

        session = Herb::Engine::Runtime::Session.capture do
          Object.new.instance_eval(compiled)
        end

        session.entries
      end

      def self.watching_object
        Object.new.tap do |object|
          object.define_singleton_method(:watch) do |value|
            Herb::Engine::Runtime::Session.observe(:seen, value)
            value
          end
        end
      end

      test "puts what happened under the tag that caused it" do
        source = "<div><%= watch(1) %></div>\n<%= watch(2) %>"
        compiled = compile(source)

        session = Herb::Engine::Runtime::Session.capture do
          self.class.watching_object.instance_eval(compiled)
        end

        assert_equal([[1, 5], [2, 0]], session.entries.map { |entry| [entry.line, entry.column] })
        assert_equal([[1], [2]], session.entries.map { |entry| entry[:seen] })
      end

      test "names the template it came from" do
        source = "<%= watch(1) %>"
        compiled = compile(source)

        session = Herb::Engine::Runtime::Session.capture do
          self.class.watching_object.instance_eval(compiled)
        end

        assert_equal [FILENAME], session.entries.map(&:template)
      end

      test "reaches the payload as a metric naming the tag that caused it" do
        source = "<ul>\n  <% [1, 2].each do |n| %>\n    <li><%= watch(n) %></li>\n  <% end %>\n</ul>"
        compiled = compile(source)

        session = Herb::Engine::Runtime::Session.capture do
          self.class.watching_object.instance_eval(compiled)
        end

        session.measure(:seen, origin: "Herb Engine", code: "sql-queries") { |seen|
          "#{seen.size} SQL queries"
        }

        diagnostic = session.diagnostics.first

        assert_equal "#{FILENAME}:3:9: [sql-queries] 2 SQL queries", diagnostic.to_s
        assert_equal :metric, diagnostic.kind
      end

      test "collects every pass of a loop under the one tag that repeats" do
        source = "<% [1, 2, 3].each do |n| %><%= watch(n) %><% end %>"
        compiled = compile(source)

        session = Herb::Engine::Runtime::Session.capture do
          self.class.watching_object.instance_eval(compiled)
        end

        seen = session.entries.find { |entry| entry[:seen].any? }

        assert_equal [1, 2, 3], seen[:seen]
      end
    end

    describe "what stays open once a tag is done" do
      def view
        Object.new.tap do |object|
          object.define_singleton_method(:stack) { Herb::Engine::Runtime::Session.stack.map { |frame| frame.drop(1) }.inspect }
          object.define_singleton_method(:boom) { |*, &_block| raise "boom" }
          object.define_singleton_method(:render) { |*, &_block| raise "boom" }
        end
      end

      {
        "a render" => %(<%= render "boom" %>),
        "a render without output" => %(<% render "boom" %>),
        "a render that takes a block" => %(<%= render "boom" do %>inner<% end %>),
        "a helper that takes a block" => %(<%= boom do %>inner<% end %>),
        "a loop" => %(<% [1].each do %><%= boom %><% end %>),
        "a conditional" => %(<% if true %><%= boom %><% end %>),
      }.each do |name, source|
        test "closes #{name} that raised" do
          compiled = compile("<% begin %>#{source}<% rescue %><% end %>\n<%= stack %>")
          open = nil

          Herb::Engine::Runtime::Session.capture do
            assert_equal "[[2, 0]]", view.instance_eval(compiled).strip
            open = Herb::Engine::Runtime::Session.stack
          end

          assert_empty open
        end
      end

      test "closes a conditional that was left with next" do
        compiled = compile("<% [1, 2].each do %><% if true %><% next %><% end %><% end %>\n<%= stack %>")

        Herb::Engine::Runtime::Session.capture do
          assert_equal "[[2, 0]]", view.instance_eval(compiled).strip
        end
      end
    end

    describe "what line it leaves the rest of the template on" do
      {
        "a render" => %(<%= render "card", {\n  a: 1\n} %>),
        "a render with a comment" => %(<%= render "card" # note %>),
        "a render with a comment before the closing" => %(<%= render "card" # note\n%>),
        "a render with a heredoc" => %(<%= render "card", <<~TEXT\n  hello\nTEXT\n%>),
        "an output" => %(<%= [\n  1\n].first %>),
        "a statement" => %(<p><% total = [\n  1\n] %></p>),
      }.each do |name, source|
        test "keeps the lines of #{name}" do
          object = Object.new
          object.define_singleton_method(:render) { |*| "" }

          compiled = compile("#{source}\n<%= __LINE__ %>")

          assert_equal source.lines.size + 1, object.instance_eval(compiled).lines.last.to_i
        end
      end

      {
        "an output" => %(<%=\n[__LINE__,\n__LINE__]\n%>),
        "a statement" => %(<%\n\nline = __LINE__\n%><%= line %>),
        "a render" => %(<%=\n\nrender "card", line: __LINE__\n%>),
      }.each do |name, source|
        test "keeps the lines inside #{name} that starts with a line break" do
          object = Object.new
          object.define_singleton_method(:render) { |*, line:| line }

          assert_equal object.instance_eval(compile(source, instrument: false)), object.instance_eval(compile(source))
        end
      end
    end

    describe "what it leaves the template able to do" do
      {
        "a block comment" => %(<%\n=begin\nnote\n=end\n%>\n<p>x</p>),
        "a block comment closed by the tag" => %(<%\n=begin\nnote\n=end %>\n<p>x</p>),
        "a block comment around code" => %(<%\nx = 1\n=begin\nnote\n=end\ny = 2\n%><%= x + y %>),
        "a block comment split across tags" => %(<%\n=begin %>\nhidden\n<%\n=end %>\n<p>x</p>),
        "a local assigned in a render" => %(<%= render "card", id: (id = 7) %><%= id %>),
        "a local assigned in a render with a condition" => %(<%= render "card", id: (id ||= 7) %><%= id %>),
        "locals assigned at once in a render" => %(<%= render "card", id: ((_, id = 6, 7)) %><%= id %>),
        "a local assigned in a call" => %(<%= String(id = 7) %><%= id %>),
        "a render that reads a numbered parameter" => %(<% [1, 2].each do %><%= render "card", id: _1 %><% end %>),
        "an output that reads a numbered parameter" => %(<% [1, 2].each do %><%= _1 %><% end %>),
        "a render that skips a numbered parameter with next" => %(<% [1, 2].each do %><%= render "card", id: (_1 == 1 ? next : _1) %><% end %>),
        "an output that skips a numbered parameter with next" => %(<% [1, 2].each do %><%= _1 == 1 ? next : _1 %><% end %>),
        "a render that stops at a numbered parameter with break" => %(<% [1, 2].each do %><%= render "card", id: (_1 == 2 ? break : _1) %><% end %>),
        "a local assigned in a render that can skip with next" => %(<% [1, 2].each do |item| %><%= render "card", id: (id = item; next if item == 1; id) %><%= id %><% end %>),
        "a render that stops a loop with break" => %(<% [1, 2, 3].each do |item| %><%= render "card", id: (break if item == 2; item) %>tail<% end %>),
        "a render that skips an item with next" => %(<% [1, 2, 3].each do |item| %><%= render "card", id: (next if item == 2; item) %>tail<% end %>),
        "a render that skips a pass of a while loop" => %(<% item = 0 %><% while item < 3 %><% item += 1 %><%= render "card", id: (next if item == 2; item) %>tail<% end %>),
        "a render that stops a loop after a loop of its own" => %(<% [1, 2, 3].each do |item| %><%= render "card", id: (while true do break end; break if item == 2; item) %>tail<% end %>),
        "a render that stops a loop with break in the collection of a for loop" => %(<% [1, 2, 3].each do |item| %><%= render "card", id: (for @x in (item == 2 ? break : []); end; item) %>tail<% end %>),
        "a render that repeats an item with redo" => %(<% seen = [] %><% [1, 2].each do |item| %>head<%= render "card", id: (seen << item; redo if seen.size == 2; item) %>tail<% end %>),
        "a render that retries a rescued block" => %(<% count = 0 %><% begin %><% count += 1 %><% raise "x" if count < 3 %>done<% rescue %><%= render "card", id: (retry if count < 3; count) %><% end %>),
        "an output that retries a rescued block" => %(<% count = 0 %><% begin %><% count += 1 %><% raise "x" if count < 3 %>done<% rescue %><%= count < 3 ? retry : count %><% end %>),
        "an output that stops a loop with break" => %(<% [1, 2, 3].each do |item| %><%= item == 2 ? break : item %>tail<% end %>),
        "an output that skips an item with next" => %(<% [1, 2, 3].each do |item| %><%= (item if item != 2) || next %>tail<% end %>),
        "a render with a block that has a numbered parameter" => %(<%= render "card", id: [1, 2].map { _1 + 1 } %>),
      }.each do |name, source|
        test "renders #{name} the same as an uninstrumented template" do
          object = Object.new
          object.define_singleton_method(:render) { |*, id:| "card #{id}" }

          assert_equal object.instance_eval(compile(source, instrument: false)), object.instance_eval(compile(source))
        end
      end
    end

    describe "what it does with the prism that comes with Ruby 3.3" do
      def with_bundled_prism(&)
        parse = ::Prism.method(:parse)

        ::Prism.stub(:parse, ->(code) { parse.call(code) }, &)
      end

      {
        "a render that assigns a local" => %(<%= render "card", id: (id = 7) %><%= id %>),
        "a render that skips an item with next" => %(<% [1, 2, 3].each do |item| %><%= render "card", id: (next if item == 2; item) %>tail<% end %>),
      }.each do |name, source|
        test "frames #{name}" do
          expected = compile(source)

          with_bundled_prism { assert_equal(expected, compile(source)) }
        end
      end

      test "frames an output tag it cannot analyze" do
        source = %(<%= render "card", id: (id = 7) %>)
        expected = compile(source)

        ::Prism.stub(:parse, ->(*, **) { raise "cannot analyze" }) { assert_equal(expected, compile(source)) }
      end

      test "frames an output tag when prism is not available" do
        source = %(<% [1, 2, 3].each do |item| %><%= render "card", id: (break if item == 2; item) %><% end %>)
        expected = compile(source)

        Herb::Engine::Helpers.stub(:prism_available?, false) { assert_equal(expected, compile(source)) }
      end
    end

    describe "what it attributes a render to" do
      test "frames the whole template as one render" do
        compiled = compile("<div><%= 1 + 1 %></div>")

        session = Herb::Engine::Runtime::Session.capture { Object.new.instance_eval(compiled) }

        assert_equal [{ id: "1", template: FILENAME }], session.report.render_tree
      end

      test "gives an annotation made while it renders that render's node" do
        compiled = compile("<%= annotated %>")
        object = Object.new

        object.define_singleton_method(:annotated) do
          Herb::Engine::Runtime::Session.annotate(:render_time, 2.5, origin: "reactionview")
          "x"
        end

        session = Herb::Engine::Runtime::Session.capture { object.instance_eval(compiled) }

        assert_equal({ "1" => { "reactionview" => { render_time: 2.5 } } }, session.report.nodes)
      end

      test "leaves the render open for locals the template assigns afterwards" do
        assert_equal render("<% total = 40 + 2 %><%= total %>", instrument: false), render("<% total = 40 + 2 %><%= total %>")
      end
    end

    describe "what it says a render was reached by" do
      RENDERS.each do |name, source|
        test "frames #{name}" do
          instrumented(source)
        end
      end

      test "frames a render tag at all" do
        assert_snapshot_matches(compile(%(<%= render "posts/card" %>)), "instrumentation_test-0")
      end

      test "leaves a render tag a render tag" do
        compiled = compile(%(<%= render "posts/card" %>))

        assert_snapshot_matches(compiled, "instrumentation_test-1")
      end

      test "keeps the body of a render that takes a block" do
        assert_snapshot_matches(compile(%(<%= render layout: "box" do %>inner<% end %>)), "instrumentation_test-2")
      end

      test "leaves a render for a later visitor to find" do
        validator = Herb::Engine::Validators::RenderValidator.new

        Herb::Engine.new(%(<%= render @post %>), filename: FILENAME, visitors: [Herb::Engine::InstrumentationVisitor.new, validator])

        assert_equal(["RenderDynamic"], validator.diagnostics.map(&:code))
      end
    end

    describe "capturing what a tag rendered" do
      def captured(source, capture_output:)
        Herb::Engine.new(
          source,
          filename: FILENAME,
          visitors: [Herb::Engine::InstrumentationVisitor.new(capture_output: capture_output)]
        ).src
      end

      def calls(compiled)
        compiled.scan(/Session\.(output|at)\(/).flatten.tally
      end

      test "captures nothing unless it was asked to" do
        assert_snapshot_matches(compile(%(<div><%= t(".title") %></div>)), "instrumentation_test-3")
      end

      test "captures only the tags that match" do
        compiled = captured(%(<div><%= t(".title") %><%= post.body %></div>), capture_output: /\A\s*t[\s(]/)

        assert_equal({ "output" => 1, "at" => 1 }, calls(compiled))
      end

      test "captures every output tag when told to capture everything" do
        compiled = captured(%(<div><%= t(".title") %><%= post.body %></div>), capture_output: true)

        assert_equal({ "output" => 2 }, calls(compiled))
      end

      test "takes anything that answers to call" do
        assert_snapshot_matches(captured(%(<%= post.body %>), capture_output: ->(source) { source.include?("body") }), "instrumentation_test-4")
      end

      test "leaves a tag it cannot make sense of alone" do
        assert_snapshot_matches(captured(%(<%= post.body %>), capture_output: ->(_source) { raise "boom" }), "instrumentation_test-5")
      end

      test "records the value the tag rendered, filed against the tag" do
        compiled = captured(%(<div><%= title %></div>), capture_output: true)
        context = Class.new { def title = "Upcoming events" }.new

        session = Herb::Engine::Runtime::Session.capture { context.instance_eval(compiled) }

        assert_equal([["Upcoming events"]], session.entries.map { |entry| entry[:output] })
      end

      test "records what a render tag rendered" do
        compiled = captured(%(<%= render "card" %>), capture_output: true)
        context = Class.new { def render(name) = "<#{name}>" }.new

        session = Herb::Engine::Runtime::Session.capture { context.instance_eval(compiled) }

        assert_equal([["<card>"]], session.entries.map { |entry| entry[:output] })
      end

      {
        "an attribute value" => %(<a class="<%= render "card" %>">x</a>),
        "a when branch" => %(<% case 1 %><% when 1 %><%= render "card" %><% end %>),
        "an in branch" => %(<% case 1 %><% in Integer %><%= render "card" %><% end %>),
        "the else branch of a case" => %(<% case 1 %><% when 2 %>x<% else %><%= render "card" %><% end %>),
      }.each do |name, source|
        test "records what a render tag in #{name} rendered" do
          compiled = captured(source, capture_output: true)
          context = Class.new { def render(name) = "<#{name}>" }.new

          session = Herb::Engine::Runtime::Session.capture { context.instance_eval(compiled) }

          assert_equal([["<card>"]], session.entries.filter_map { |entry| entry[:output] })
        end
      end

      test "records a render whose block assigns a local of its own" do
        compiled = captured(%(<%= render "card", ids: [1].map { |id| other = id } %>), capture_output: true)
        context = Class.new { def render(name, ids:) = "<#{name} #{ids.first}>" }.new

        session = Herb::Engine::Runtime::Session.capture { context.instance_eval(compiled) }

        assert_equal([["<card 1>"]], session.entries.map { |entry| entry[:output] })
      end

      {
        "a block that uses break" => %(<%= render "card", id: [1, 2].each { |id| break id } %>),
        "a loop that uses break" => %(<%= render "card", id: (while true do break 1 end) %>),
        "a for loop that uses break" => %(<%= render "card", id: (for @x in [1, 2] do break 1 end) %>),
        "a rescue that uses retry" => %(<%= render "card", id: (begin; @count = @count.to_i + 1; raise if @count < 3; 1; rescue; retry; end) %>),
      }.each do |name, source|
        test "records a render with #{name} of its own" do
          compiled = captured(source, capture_output: true)
          context = Class.new { def render(name, id:) = "<#{name} #{id}>" }.new

          session = Herb::Engine::Runtime::Session.capture { context.instance_eval(compiled) }

          assert_equal([["<card 1>"]], session.entries.map { |entry| entry[:output] })
        end
      end

      test "records one value per render of a tag inside a collection" do
        compiled = captured(%(<% items.each do |item| %><%= item %><% end %>), capture_output: true)
        context = Struct.new(:items).new(["alpha", "beta", "gamma"])

        session = Herb::Engine::Runtime::Session.capture { context.instance_eval(compiled) }

        assert_equal([["alpha", "beta", "gamma"]], session.entries.map { |entry| entry[:output] })
      end

      test "still renders what it would have rendered" do
        source = %(<div><%= title %></div>)
        context = Class.new { def title = "Upcoming events" }.new

        assert_equal "<div>Upcoming events</div>", context.instance_eval(captured(source, capture_output: true))
      end
    end
  end
end
