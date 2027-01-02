# frozen_string_literal: true

require_relative "../test_helper"
require_relative "../snapshot_utils"
require_relative "../../lib/herb/engine/slots/dynamics_compiler"

module Engine
  class DynamicsCompilerTest < Minitest::Spec
    include SnapshotUtils

    class View
      def initialize(**assigns)
        assigns.each { |name, value| instance_variable_set(:"@#{name}", value) }
      end

      def form_with(**) = "<form>#{yield(Field.new)}</form>"

      def capturing_form_with(**)
        captured = yield(Field.new)
        captured = ERB::Util.h(captured) unless captured.html_safe?

        "<form>#{captured}</form>"
      end

      def render(*)
        source = Herb::Engine::Slots::DynamicsCompiler.new("<b><%= @inner %></b>", filename: "app/views/card.html.erb").src

        View.new(inner: "inner").instance_eval(source)
      end

      def url_for(path) = path

      def wrapper = "[#{yield}]"

      def helper_with_argument(value) = "helper(#{value})"

      User = Struct.new(:firstname, :lastname)

      class Field
        def label = "Name"

        def input = %(<input name="body">).html_safe
      end
    end

    CONDITIONAL = "<% if @admin %><b><%= @secret %></b><% else %><%= @public %><% end %>"
    PARTIAL_VERSION = Herb::Engine::Slots::DynamicsCompiler.new("<b><%= @inner %></b>").slot_visitor.version
    CARD_PAYLOAD = { template: "app/views/card.html.erb", version: PARTIAL_VERSION, occurrence: 0, slots: { 0 => "inner" } }.freeze

    def payload(source, slot_visitor: nil, **assigns)
      compiled = Herb::Engine::Slots::DynamicsCompiler.new(source, **{ filename: "app/views/test.html.erb", slot_visitor: slot_visitor }.compact).src

      View.new(**assigns).instance_eval(compiled)
    end

    class SteeredView < View
      attr_accessor :__herb_state_overrides
    end

    def steered(source, overrides, **assigns)
      compiled = Herb::Engine::Slots::DynamicsCompiler.new(source, filename: "app/views/test.html.erb").src
      view = SteeredView.new(**assigns)
      view.__herb_state_overrides = overrides

      view.instance_eval(compiled)
    end

    def dynamics(source, slot_visitor: nil, **assigns)
      payload(source, slot_visitor: slot_visitor, **assigns)[:slots]
    end

    class RenderingView < View
      def initialize(rendered)
        super()

        @rendered = rendered
      end

      def render(*) = @rendered
    end

    def rendering_dynamics(source, rendered)
      compiled = Herb::Engine::Slots::DynamicsCompiler.new(source, filename: "app/views/test.html.erb").src

      RenderingView.new(rendered).instance_eval(compiled)[:slots]
    end

    describe "seeded item states" do
      def seeded_rows
        <<~ERB
          <%# herb:slots client %>
          <ul>
            <% @rows.each do |row| %>
              <%# herb:key row %>
              <%# herb:state (draft: row.to_s, flag: false) %>
              <li id="r<%= row %>"><%= row %></li>
            <% end %>
          </ul>
        ERB
      end

      test "each item carries the values the server seeded it with" do
        items = dynamics(seeded_rows, rows: [1, 2]).fetch(0).fetch(:items)

        assert_equal({ "draft" => "1" }, items.fetch("1").fetch(:seeds))
        assert_equal({ "draft" => "2" }, items.fetch("2").fetch(:seeds))
      end

      test "a literal default is not shipped, since the client already knows it" do
        seeds = dynamics(seeded_rows, rows: [1]).fetch(0).fetch(:items).fetch("1").fetch(:seeds)

        assert_equal ["draft"], seeds.keys
      end

      test "an item with only literal defaults carries no seeds" do
        source = <<~ERB
          <%# herb:slots client %>
          <ul>
            <% @rows.each do |row| %>
              <%# herb:key row %>
              <%# herb:state (flag: false) %>
              <li id="r<%= row %>"><%= row %></li>
            <% end %>
          </ul>
        ERB

        assert_equal([1, 2], dynamics(source, rows: [1]).fetch(0).fetch(:items).fetch("1").keys)
      end

      test "a value the client cannot hold is dropped" do
        source = <<~ERB
          <%# herb:slots client %>
          <ul>
            <% @rows.each do |row| %>
              <%# herb:key row %>
              <%# herb:state (shape: @list, name: row.to_s) %>
              <li id="r<%= row %>"><%= row %></li>
            <% end %>
          </ul>
        ERB

        assert_equal({ "name" => "1" }, dynamics(source, rows: [1], list: [1, 2]).fetch(0).fetch(:items).fetch("1").fetch(:seeds))
      end
    end

    describe "what it collects" do
      test "one value per expression" do
        assert_equal({ 0 => "Hello" }, dynamics("<h1><%= @title %></h1>", title: "Hello"))
      end

      test "nothing for a template with no expressions" do
        assert_empty dynamics("<h1>Static only</h1>")
      end

      test "the value of an expression that is not written as markup" do
        assert_equal({ 0 => "helper(1)" }, dynamics("<%= helper_with_argument(1) %>"))
      end

      test "values in the order the template evaluates them" do
        assert_equal({ 0 => "a", 1 => "b", 2 => "c" }, dynamics("<%= @a %><p><%= @b %></p><%= @c %>", a: "a", b: "b", c: "c"))
      end

      test "a statement that assigns is still run" do
        assert_equal({ 0 => "42" }, dynamics("<% total = 40 + 2 %><span><%= total %></span>"))
      end
    end

    describe "conditionals" do
      test "names the branch that ran and nests what it rendered" do
        assert_equal({ 0 => { branch: 0, slots: { 1 => "s" } } }, dynamics(CONDITIONAL, admin: true, secret: "s", public: "p"))
      end

      test "names the other branch when the condition flips" do
        assert_equal({ 0 => { branch: 1, slots: { 2 => "p" } } }, dynamics(CONDITIONAL, admin: false, secret: "s", public: "p"))
      end

      test "counts an elsif as its own branch" do
        source = "<% if @a %>A<% elsif @b %><%= @y %><% else %><%= @z %><% end %>"

        assert_equal({ 0 => { branch: 1, slots: { 1 => "y" } } }, dynamics(source, a: false, b: true, y: "y", z: "z"))
      end

      test "counts each when of a case as its own branch" do
        source = "<% case @n %><% when 1 %><%= @a %><% when 2 %><%= @b %><% end %>"

        assert_equal({ 0 => { branch: 1, slots: { 2 => "b" } } }, dynamics(source, n: 2, a: "a", b: "b"))
      end

      test "reports a conditional that matched nothing rather than leaving it out" do
        assert_equal({ 0 => { branch: nil } }, dynamics("<% if @a %><%= @x %><% end %>", a: false, x: "x"))
      end

      test "leaves out the slots of a branch that did not run" do
        result = dynamics(CONDITIONAL, admin: true, secret: "s", public: "p")

        assert_equal [1], result[0][:slots].keys
      end

      test "reports a conditional whose branches lay out the same as one value" do
        source = "<% if @admin %><%= @secret %><% else %><%= @public %><% end %>"

        assert_equal({ 0 => "s" }, dynamics(source, admin: true, secret: "s", public: "p"))
        assert_equal({ 0 => "p" }, dynamics(source, admin: false, secret: "s", public: "p"))
      end
    end

    describe "collections" do
      test "groups by item rather than by slot" do
        users = [View::User.new("Marco", "Roth"), View::User.new("Joe", "Doe")]
        source = %(<% @users.each do |u| %><li id="<%= u.firstname %>"><%= u.lastname %></li><% end %>)

        assert_equal({ 0 => { items: { "Marco" => { 1 => "Marco", 2 => "Roth" }, "Joe" => { 1 => "Joe", 2 => "Doe" } }, order: ["Marco", "Joe"] } }, dynamics(source, users: users))
      end

      test "reports a collection that rendered no items" do
        assert_equal({ 0 => { items: {}, order: [] } }, dynamics(%(<% @users.each do |u| %><li id="<%= u %>"><%= u %></li><% end %>), users: []))
      end

      test "keeps the items of a nested collection inside the item that produced them" do
        source = %(<% @items.each do |r| %><ul id="<%= r.first %>"><% r.each do |c| %><li id="<%= c %>"><%= c %></li><% end %></ul><% end %>)

        assert_equal({ 0 => { items: { "1" => { 1 => "1", 2 => { items: { "1" => { 3 => "1", 4 => "1" }, "2" => { 3 => "2", 4 => "2" } }, order: ["1", "2"] } }, "3" => { 1 => "3", 2 => { items: { "3" => { 3 => "3", 4 => "3" } }, order: ["3"] } } }, order: ["1", "3"] } }, dynamics(source, items: [[1, 2], [3]]))
      end

      test "nests a conditional inside the item it ran in" do
        source = %(<% @xs.each_with_index do |x, i| %><li id="<%= i %>"><% if x %><%= x %><% end %></li><% end %>)

        assert_equal({ 0 => { items: { "0" => { 1 => "0", 2 => { branch: 0, slots: { 3 => "a" } } }, "1" => { 1 => "1", 2 => { branch: nil } } }, order: ["0", "1"] } }, dynamics(source, xs: ["a", nil]))
      end

      test "nests a collection inside the branch it ran in" do
        source = %(<% if @on %><% @xs.each do |x| %><li id="<%= x %>"><%= x %></li><% end %><% end %>)

        assert_equal({ 0 => { branch: 0, slots: { 1 => { items: { "a" => { 2 => "a", 3 => "a" }, "b" => { 2 => "b", 3 => "b" } }, order: ["a", "b"] } } } }, dynamics(source, on: true, xs: ["a", "b"]))
      end

      test "keys items by the key the template declared" do
        users = [View::User.new("Ada", "L"), View::User.new("Grace", "H")]
        source = %(<% @users.each do |u| %><li id="<%= u.firstname %>"><%= u.lastname %></li><% end %>)

        assert_equal({ 0 => { items: { "Ada" => { 1 => "Ada", 2 => "L" }, "Grace" => { 1 => "Grace", 2 => "H" } }, order: ["Ada", "Grace"] } }, dynamics(source, users: users))
      end

      test "keys the items of an unkeyed collection by position" do
        source = %(<% @users.each do |u| %><%= u.firstname %><% end %>)
        users = [View::User.new("Ada", "L"), View::User.new("Grace", "H")]

        assert_equal({ 0 => { items: { "0" => { 1 => "Ada" }, "1" => { 1 => "Grace" } }, order: ["0", "1"] } }, dynamics(source, users: users))
      end

      test "restarts the position of a nested unkeyed collection for every outer item" do
        source = %(<% @rows.each do |row| %><p><% row.each do |cell| %><b><%= cell %></b><% end %></p><% end %>)

        assert_equal(
          {
            0 => {
              items: {
                "0" => { 1 => { items: { "0" => { 2 => "a" } }, order: ["0"] } },
                "1" => { 1 => { items: { "0" => { 2 => "b" }, "1" => { 2 => "c" } }, order: ["0", "1"] } },
              },
              order: ["0", "1"],
            },
          },
          dynamics(source, rows: [["a"], ["b", "c"]])
        )
      end

      test "leaves a skipped iteration out of the positions it would have held" do
        source = %(<% @xs.each do |x| %><% next if x == "b" %><%= x %><% end %>)

        assert_equal({ 0 => { items: { "0" => { 1 => "a" }, "2" => { 1 => "c" } }, order: ["0", "2"] } }, dynamics(source, xs: ["a", "b", "c"]))
      end

      test "treats a for loop as a collection" do
        assert_equal({ 0 => { items: { "0" => { 1 => "a" }, "1" => { 1 => "b" } }, order: ["0", "1"] } }, dynamics("<% for x in @xs %><%= x %><% end %>", xs: ["a", "b"]))
      end
    end

    describe "how values are escaped" do
      test "escapes an attribute value as an attribute" do
        assert_equal({ 0 => "/a?b=1&amp;c=2" }, dynamics(%(<a href="<%= @url %>"></a>), url: "/a?b=1&c=2"))
      end

      test "reports nothing for script content, which has no slot to address" do
        assert_empty dynamics("<script>var x = <%= @raw %>;</script>", raw: "<b>")
      end

      test "leaves text content to the engine's own escaping" do
        assert_equal({ 0 => "<b>" }, dynamics("<p><%= @raw %></p>", raw: "<b>"))
      end
    end

    LINK = %(<%= link_to @label, "/profile", class: "link" %>)

    describe "lowered helpers" do
      test "collects the text of a lowered link" do
        assert_equal({ 0 => "Alice" }, dynamics(LINK, label: "Alice"))
      end

      test "carries the version of the markup the helper stands for" do
        assert_equal payload(%(<a class="link" href="/profile"><%= @label %></a>))[:version], payload(LINK)[:version]
      end

      test "collects a lowered attribute as an attribute value, not as text" do
        assert_equal({ 0 => "T", 1 => "/x" }, dynamics(%(<%= link_to "Static", @path, title: @title %>), path: "/x", title: "T"))
      end

      test "collects lowered text that reads a state" do
        assert_equal({ 0 => "Alice" }, dynamics(%(<%# herb:state (label: "Alice") %><%= link_to label, "/profile" %>)))
      end

      test "a keyed row carries its link text in its values and its statics" do
        source = <<~ERB
          <%# herb:slots server %>
          <ul><% @people.each do |person| %><%# herb:key person[:id] %><li><%= link_to person[:name], person[:path], class: "link" %></li><% end %></ul>
        ERB

        entry = dynamics(source, people: [{ id: 2, name: "New person", path: "/people/2" }]).fetch(0)

        assert_equal({ "2" => { 1 => "/people/2", 2 => "New person" } }, entry.fetch(:items))
        assert_snapshot_matches(entry.fetch(:statics), "dynamics_compiler_test-lowered-link-statics")
      end
    end

    describe "tags that take a block" do
      test "collects the whole block as one value" do
        source = %(<div><%= form_with(model: @user) do |f| %><span><%= f.label %></span><% end %></div>)

        assert_equal({ 0 => "<form><span>Name</span></form>", 1 => "Name" }, dynamics(source))
      end

      test "reports what is inside it as well as the markup around it" do
        source = %(<div><%= form_with(model: @user) do |f| %><span><%= f.label %></span><% end %></div>)

        assert_equal "Name", dynamics(source)[1]
      end

      test "nests" do
        source = %(<%= wrapper do %>a<%= form_with(model: 1) do |f| %><%= f.label %><% end %><% end %>)

        assert_equal({ 0 => "[a<form>Name</form>]", 2 => "Name" }, dynamics(source))
      end

      test "takes an index of its own so the tags after it keep theirs" do
        source = %(<%= form_with(model: 1) do |f| %><%= f.label %><% end %><%= @after %>)

        assert_equal({ 0 => "<form>Name</form>", 1 => "Name", 2 => "A" }, dynamics(source, after: "A"))
      end

      test "hands the block back marked safe, so a helper that captures it keeps the markup" do
        source = %(<%= capturing_form_with(model: 1) do |f| %><span class="field"><%= f.input %></span><% end %>)
        expected = %(<form><span class="field"><input name="body"></span></form>)

        assert_equal expected, dynamics(source)[0]
      end

      test "still reports the value inside a captured block on its own index" do
        source = %(<%= capturing_form_with(model: 1) do |f| %><span class="field"><%= f.input %></span><% end %>)

        assert_equal %(<input name="body">), dynamics(source)[1]
      end
    end

    describe "the template it came from" do
      test "names itself, since an index means nothing without the template numbering it" do
        assert_equal "app/views/test.html.erb", payload("<p><%= @a %></p>")[:template]
      end

      test "carries the version the markers on the page were emitted with" do
        assert_match(/\A[0-9a-f]{8}\z/, payload("<p><%= @a %></p>")[:version])
      end

      test "changes version when the slots move and not when they hold something else" do
        moved = payload("<p><%= @a %></p><b><%= @b %></b>")[:version]

        assert_equal payload("<p><%= @a %></p>", a: "x")[:version], payload("<p><%= @a %></p>", a: "y")[:version]
        refute_equal payload("<p><%= @a %></p>")[:version], moved
      end
    end

    describe "rendering another template" do
      test "keeps the partial's own values rather than flattening them into a string" do
        assert_equal({ template: "app/views/card.html.erb", version: PARTIAL_VERSION, occurrence: 0, slots: { 0 => "inner" } },
                     dynamics(%(<div><%= render "card" %></div>))[0])
      end

      test "leaves the slots after it addressable" do
        assert_equal "A", dynamics(%(<div><%= render "card" %><%= @after %></div>), after: "A")[1]
      end

      test "keeps the partial's own values when a tag that takes a block renders it" do
        source = %(<%= form_with(model: 1) do |f| %><%= render "card" %><% end %>)

        assert_equal({ template: "app/views/card.html.erb", version: PARTIAL_VERSION, occurrence: 0, slots: { 0 => "inner" } },
                     dynamics(source)[1])
      end

      test "leaves the slots after a block that renders a partial addressable" do
        source = %(<%= form_with(model: 1) do |f| %><%= render "card" %><%= f.label %><% end %><%= @after %>)

        assert_equal({ 2 => "Name", 3 => "A" }, dynamics(source, after: "A").slice(2, 3))
      end

      test "leaves the partial's markup out of the block that renders it" do
        source = %(<%= form_with(model: 1) do |f| %><%= render "card" %><% end %>)

        assert_equal "<form></form>", dynamics(source)[0]
      end

      test "writes a render that comes back as markup into the block" do
        source = %(<%= form_with(model: 1) do |f| %><%= render "card" %><% end %>)

        assert_equal({ 1 => "<i>markup</i>", 0 => "<form><i>markup</i></form>" }, rendering_dynamics(source, "<i>markup</i>"))
      end

      test "adds nothing to the block when a render comes back empty, as an empty collection does" do
        source = %(<%= form_with(model: 1) do |f| %><%= render "card" %><% end %>)

        assert_equal({ 1 => nil, 0 => "<form></form>" }, rendering_dynamics(source, nil))
      end

      test "keeps the partial's own values when it takes a block" do
        assert_equal CARD_PAYLOAD, dynamics(%(<%= render("card") do %>x<% end %>))[0]
      end

      test "keeps the partial's own values when it takes a block and escaping is on" do
        compiled = Herb::Engine::Slots::DynamicsCompiler.new(%(<%= render("card") do %>x<% end %>), filename: "app/views/test.html.erb", escape: true).src

        assert_equal CARD_PAYLOAD, View.new.instance_eval(compiled)[:slots][0]
      end

      test "keeps the partial's own values when it takes a block inside a tag that takes a block" do
        source = %(<%= form_with(model: 1) do |f| %><%= render("card") do %>x<% end %><% end %>)

        assert_equal({ 1 => CARD_PAYLOAD, 0 => "<form></form>" }, dynamics(source))
      end

      test "writes a render with a block that comes back as markup into the block" do
        source = %(<%= form_with(model: 1) do |f| %><%= render("card") do %>x<% end %><% end %>)

        assert_equal({ 1 => "<i>markup</i>", 0 => "<form><i>markup</i></form>" }, rendering_dynamics(source, "<i>markup</i>"))
      end
    end

    describe "what it compiles to" do
      test "collects into a Hash rather than a String" do
        assert_snapshot_matches(Herb::Engine::Slots::DynamicsCompiler.new("<p>x</p>").src, "dynamics_compiler_test-3")
      end

      test "names its buffers so a template's own locals cannot collide" do
        source = %(<%= form_with(model: 1) do |f| %><%= f.label %><% end %>)
        compiled = Herb::Engine::Slots::DynamicsCompiler.new(source).src

        assert_snapshot_matches(compiled, "dynamics_compiler_test-4")
      end

      test "leaves the static markup out" do
        assert_snapshot_matches(Herb::Engine::Slots::DynamicsCompiler.new("<p>hello</p>").src, "dynamics_compiler_test-5")
      end
    end

    STEERABLE = %(<%# herb:state (editing: false, q: "") %><% if editing %><b>on</b><% else %><i>off</i><% end %><span><%= q.length + 1 %></span>)

    describe "state overrides" do
      test "the values program initializes states through the override channel" do
        source = Herb::Engine::Slots::DynamicsCompiler.new(STEERABLE, filename: "app/views/test.html.erb").src

        assert_snapshot_matches(source, "dynamics_compiler_test-6")
      end

      test "an override steers the branch and the dependent reads" do
        values = steered(STEERABLE, { "app/views/test.html.erb" => { "editing" => true, "q" => "abc" } })

        assert_equal 0, values[:slots][0][:branch]
        assert_equal "4", values[:slots][1]
      end

      test "no hook and no overrides both fall back to the defaults" do
        assert_equal 1, payload(STEERABLE)[:slots][0][:branch]
        assert_equal 1, steered(STEERABLE, nil)[:slots][0][:branch]
      end

      test "a wrongly typed override falls back to the default" do
        values = steered(STEERABLE, { "app/views/test.html.erb" => { "editing" => "sideways" } })

        assert_equal 1, values[:slots][0][:branch]
      end

      test "each occurrence of a template steers with the values sent for it" do
        compiled = Herb::Engine::Slots::DynamicsCompiler.new(STEERABLE, filename: "app/views/test.html.erb").src
        view = SteeredView.new
        view.__herb_state_overrides = { "app/views/test.html.erb" => { "editing" => false, "@occurrences" => { "1" => { "editing" => true } } } }

        payloads = Array.new(3) { view.instance_eval(compiled) }

        steered = payloads.map { |values| [values[:occurrence], values[:slots][0][:branch]] }

        assert_equal [[0, 1], [1, 0], [2, 1]], steered
      end

      test "each occurrence of a rendered page steers with the values sent for it" do
        engine = Herb::Engine.new(STEERABLE, visitors: [Herb::Engine::Slots::Visitor.new(mode: :server, fatal: false)], filename: "app/views/test.html.erb")
        view = SteeredView.new
        view.__herb_state_overrides = { "app/views/test.html.erb" => { "editing" => false, "@occurrences" => { "1" => { "editing" => true } } } }

        rendered = Array.new(3) { view.instance_eval(engine.src)[%r{<[bi]>\w+</[bi]>}] }

        assert_equal ["<i>off</i>", "<b>on</b>", "<i>off</i>"], rendered
      end

      test "a derived state re-derives from its overridden base" do
        template = %(<%# herb:state (count: 0, loud: count > 2) %><% if loud %>a<% else %>b<% end %>)
        values = steered(template, { "app/views/test.html.erb" => { "count" => 5 } })

        assert_equal 0, values[:slots][0][:branch]
      end
    end

    describe "branch statics in the payload" do
      def parity(mode)
        <<~ERB
          <%# herb:slots #{mode} %>
          <% if @on %>
            <b>lit <%= @watts %></b>
          <% else %>
            <i>dark</i>
          <% end %>
        ERB
      end

      def keyed_rows(mode)
        <<~ERB
          <%# herb:slots #{mode} %>
          <ul><% @people.each do |person| %><%# herb:key person[:id] %><li><%= person[:name] %></li><% end %></ul>
        ERB
      end

      test "a server-mode payload brings the taken branch's markup along" do
        entry = dynamics(parity("server"), on: false).fetch(0)

        assert_equal 1, entry.fetch(:branch)

        assert_snapshot_matches(entry.fetch(:statics), "dynamics_compiler_test-7")

        lit = dynamics(parity("server"), on: true, watts: 60).fetch(0)

        assert_equal 0, lit.fetch(:branch)

        assert_snapshot_matches(lit.fetch(:statics), "dynamics_compiler_test-8")
      end

      test "a client-mode payload sends no statics, since the page parks them" do
        entry = dynamics(parity("client"), on: false).fetch(0)

        refute entry.key?(:statics)
      end

      test "a payload takes server mode from the slot visitor when the template has no directive" do
        undirected = parity("server").lines.drop(1).join
        visitor = Herb::Engine::Slots::Visitor.new(mode: :server, mark: false)

        entry = dynamics(undirected, slot_visitor: visitor, on: true, watts: 60).fetch(0)

        assert_equal dynamics(parity("server"), on: true, watts: 60).fetch(0).fetch(:statics), entry.fetch(:statics)
      end

      test "a payload takes server mode for a keyed collection from the slot visitor when the template has no directive" do
        rows = %(<ul><% @people.each do |person| %><%# herb:key person[:id] %><li><%= person[:name] %></li><% end %></ul>)
        visitor = Herb::Engine::Slots::Visitor.new(mode: :server, mark: false)

        entry = dynamics(rows, slot_visitor: visitor, people: [{ id: 1, name: "Marco" }]).fetch(0)

        assert_equal dynamics("<%# herb:slots server %>\n#{rows}", people: [{ id: 1, name: "Marco" }]).fetch(0).fetch(:statics), entry.fetch(:statics)
      end

      test "a server-mode payload brings the row markup along with the rows of a keyed collection" do
        entry = dynamics(keyed_rows("server"), people: [{ id: 1, name: "Marco" }]).fetch(0)

        assert_equal ["1"], entry.fetch(:order)
        assert_snapshot_matches(entry.fetch(:statics), "dynamics_compiler_test-server-item-statics")
      end

      test "a server-mode payload sends no row markup for a collection without rows" do
        assert_equal({ items: {}, order: [] }, dynamics(keyed_rows("server"), people: []).fetch(0))
      end

      test "a server-mode payload sends no row markup for a nested collection without rows" do
        source = <<~ERB
          <%# herb:slots server %>
          <% @teams.each do |team| %>
            <%# herb:key team[:id] %>
            <ul><% team[:people].each do |person| %><%# herb:key person[:id] %><li><%= person[:name] %></li><% end %></ul>
          <% end %>
        ERB

        teams = [{ id: 1, people: [{ id: 2, name: "Marco" }] }, { id: 3, people: [] }]
        items = dynamics(source, teams: teams).fetch(0).fetch(:items)

        assert_equal([[:items, :order, :statics], [:items, :order]], items.values.map { |item| item.fetch(1).keys })
      end

      test "a payload takes client mode from the slot visitor over a server directive" do
        visitor = Herb::Engine::Slots::Visitor.new(mode: :client, mark: false)

        entry = dynamics(parity("server"), slot_visitor: visitor, on: false).fetch(0)

        refute entry.key?(:statics)
      end
    end

    KNOB = %(<%# herb:slots client %>\n<span class="knob <%= @dark ? "far" : "" %>" id="k"></span>) #: String

    describe "a conditional inside an attribute" do
      test "the payload carries the taken branch's text as the attribute's part" do
        assert_equal ["far"], dynamics(KNOB, dark: true).fetch(0)
        assert_equal [""], dynamics(KNOB, dark: false).fetch(0)
      end

      test "the slot the payload fills is the attribute the visitor modeled" do
        compiler = Herb::Engine::Slots::DynamicsCompiler.new(KNOB, filename: "app/views/test.html.erb")

        assert_equal :attribute_interpolation, compiler.slot_visitor.slots.fetch(0).type
      end

      test "a fragment's values always take the primary branch and skip the fallback" do
        source = <<~ERB
          <%# herb:slots client %>
          <Fragment>
            <p><%= helper_with_argument(1) %></p>
            <Fallback><p>waiting for <%= @never %></p></Fallback>
          </Fragment>
        ERB

        values = dynamics(source)

        assert_equal({ 0 => { branch: 0, slots: { 1 => "helper(1)" } } }, values)
      end

      test "a fragment numbers identically in the values and page compiles" do
        source = <<~ERB
          <%# herb:slots client %>
          <span><%= @before %></span>
          <Fragment>
            <p><%= @inside %></p>
            <Fallback><p>waiting</p></Fallback>
          </Fragment>
          <em><%= @after %></em>
        ERB

        values_visitor = Herb::Engine::Slots::DynamicsCompiler.new(source, filename: "app/views/test.html.erb").slot_visitor

        page_visitor = Herb::Engine::Slots::Visitor.new(mode: :client, fatal: false)
        Herb::Engine.new(source, visitors: [page_visitor], filename: "app/views/test.html.erb")

        assert_equal(page_visitor.slots.map { |slot| [slot.index, slot.type] }, values_visitor.slots.map { |slot| [slot.index, slot.type] })
      end

      test "a whole-value attribute conditional assigns the scalar the visitor expects" do
        source = %(<%# herb:slots client %>\n<span class="<%= @on ? "is-\#{@tone}" : "off" %>"></span>)

        assert_equal "is-calm", dynamics(source, on: true, tone: "calm").fetch(0)
        assert_equal "off", dynamics(source, on: false).fetch(0)
      end

      test "a keyed element groups its key with the slots inside it" do
        source = %(<%# herb:slots client %>\n<div herb-key="<%= @track %>:<%= @number %>" data-playing="<%= @playing %>">beat <%= @number %></div>)

        assert_equal(
          { key: "warehouse:3", slots: { 1 => "true", 2 => "3" } },
          dynamics(source, track: "warehouse", number: 3, playing: true).fetch(0)
        )
      end
    end

    test "a statement on its own line after a right-trimmed output leaves no whitespace" do
      assert_equal("[vZ]", dynamics("<%= wrapper do %><%= @value -%>\n  <% y = 1 %>\nZ<% end %>", value: "v").fetch(0))
    end

    test "indentation before an output block is kept after a folded helper" do
      source = "<%= wrapper do %><%= content_tag :p do %>x\n  <% end %><%= wrapper do %>\ny<% end %><% end %>"

      assert_equal("[<p>x\n  </p>[\ny]]", dynamics(source).fetch(0))
    end

    test "indentation before an output block is kept after a comment" do
      assert_equal("[\n  [\ny]]", dynamics("<%= wrapper do %>\n  <%# note %><%= wrapper do %>\ny<% end %><% end %>").fetch(0))
    end

    test "a folded helper's end tag on its own line after a right-trimmed output leaves no newline" do
      source = "<%= wrapper do %><%= content_tag :p do %><%= @value -%>\n<% end %>\n<% end %>"

      assert_equal("[<p>v</p>]", dynamics(source, value: "v").fetch(0))
    end
  end
end
