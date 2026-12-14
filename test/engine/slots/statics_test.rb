# frozen_string_literal: true

require_relative "../../test_helper"
require_relative "../../snapshot_utils"
require_relative "../../../lib/herb/engine"
require_relative "../../../lib/herb/engine/slots/visitor"
require_relative "../../../lib/herb/engine/slots/dynamics_compiler"

module Engine
  module Slots
    class StaticsTest < Minitest::Spec
      include SnapshotUtils

      def options
        { visitors: [Herb::Engine::Slots::Visitor.new(mode: :client)], filename: "app/views/test.html.erb" }
      end

      def render(template, locals = {})
        evaluate_herb_source(Herb::Engine.new(template, **options).src, locals)
      end

      def parked(template, locals = {})
        render(template, locals)[%r{<template data-herb-region="[^"]+">(.*)</template>}m, 1]
      end

      test "parks both branches when only one of them rendered" do
        assert_evaluated_snapshot(
          "<%# herb:state (admin: false) %><div><% if admin %><b>Hi <%= @name %></b><% else %><i>guest</i><% end %></div>",
          { "@name" => "Marco" },
          options
        )
      end

      test "parks every arm of a case, including the one that ran" do
        assert_evaluated_snapshot(
          "<%# herb:state (s: 3) %><div><% case s %><% when 1 %>one<% when 2 %>two<% else %>other<% end %></div>",
          {},
          options
        )
      end

      test "parks both branches whichever one ran first" do
        assert_evaluated_snapshot(
          "<%# herb:state (admin: true) %><div><% if admin %><b>Hi <%= @name %></b><% else %><i>guest</i><% end %></div>",
          { "@name" => "Marco" },
          options
        )
      end

      test "parks a conditional nested in a branch on its own rather than inside its parent" do
        assert_evaluated_snapshot(
          "<%# herb:state (a: false, b: false) %><p><% if a %><% if b %>deep<% end %>outer<% end %></p>",
          {},
          options
        )
      end

      test "keeps the markers of the slots inside a branch, so the client can fill them" do
        assert_evaluated_snapshot(
          %(<%# herb:state (a: false) %><div><% if a %><span class="<%= @c %>"><%= @name %></span><% end %></div>),
          { "@c" => "item", "@name" => "Marco" },
          options
        )
      end

      test "parks nothing for a template that has no conditionals" do
        assert_evaluated_snapshot("<p>Hi <%= @name %></p>", { "@name" => "Marco" }, options)
      end

      test "names the template it belongs to, so it does not depend on where it sits" do
        output = render("<%# herb:state (a: false) %><div><% if a %>x<% end %></div>")

        assert_match(%r{<template data-herb-region="app/views/test\.html\.erb:[0-9a-f]{8}">}, output)
      end

      test "names the version the region marker names" do
        output = render("<%# herb:state (a: false) %><div><% if a %>x<% end %></div>")

        assert_snapshot_matches(output, "statics_test-0")
      end

      test "sits outside the region it belongs to" do
        output = render("<%# herb:state (a: false) %><div><% if a %>x<% end %></div>")

        assert_operator output.index("<!--/herb-region:"), :<, output.index("<template")
      end

      test "carries the branch marker, which is what says which parked branch is which" do
        assert_equal "<!--herb-branch:0:0-->x", parked("<%# herb:state (a: false) %><div><% if a %>x<% end %></div>")
      end

      test "orders branches by the slot they belong to" do
        markup = parked("<%# herb:state (a: false, b: false, c: false) %><% if a %>a<% if b %>b<% end %><% end %><% if c %>c<% end %>")

        assert_equal ["0:0", "1:0", "2:0"], markup.scan(/herb-branch:(\d+:\d+)/).flatten
      end

      test "parks a conditional's only branch even once it has rendered" do
        assert_evaluated_snapshot("<%# herb:state (a: true) %><div><% if a %>x<% end %></div>", {}, options)
      end

      test "leaves a conditional on a row's own value to the server, since no state picks its branch" do
        template = "<ul><% @items.each do |i| %><li><% if i.odd? %>odd<% else %>even<% end %></li><% end %></ul>"

        assert_evaluated_snapshot(template, { "@items" => [1, 2] }, options)
        assert_evaluated_snapshot(template, { "@items" => [1, 3] }, options)
      end

      test "parks a keyed collection's item template only when no row rendered" do
        template = %(<ul><% @items.each do |item| %><li id="<%= item %>"><%= item %></li><% end %></ul>)

        assert_evaluated_snapshot(template, { "@items" => ["a", "b"] }, options)
      end

      test "parks the item template, with its values blanked, when the collection rendered nothing" do
        assert_evaluated_snapshot(
          %(<ul><% @items.each do |item| %><li id="<%= item %>"><%= item %></li><% end %></ul>),
          { "@items" => [] },
          options
        )
      end

      test "parks an item template for an unkeyed collection, which is addressed by position" do
        assert_evaluated_snapshot("<ul><% @items.each do |item| %><li><%= item %></li><% end %></ul>", { "@items" => ["a", "b"] }, options)
      end

      test "parks the branches of every conditional, taken or not" do
        markup = parked("<%# herb:state (a: true, b: false) %><% if a %>a<% end %><% if b %>b<% end %>")

        assert_equal ["0:0", "1:0"], markup.scan(/herb-branch:(\d+:\d+)/).flatten
      end

      test "keeps what it counts to itself" do
        assert_compiled_snapshot("<%# herb:state (a: false) %><div><% if a %>x<% end %></div>", options)
      end

      test "parks a branch once for a partial rendered many times in one response" do
        source = Herb::Engine.new("<%# herb:state (a: true) %><div><% if a %>x<% else %>y<% end %></div>", **options).src
        view = Object.new
        view.instance_variable_set(:@_herb_covered, {})
        view.define_singleton_method(:render) do
          instance_eval(source, __FILE__, __LINE__)
        end

        rendered = Array.new(3) { view.render }.join

        assert_equal 1, rendered.scan("<template").size
      end

      test "parks nothing at all in server mode, and counts nothing either" do
        compiled = Herb::Engine.new(
          "<div><% if @a %>x<% else %>y<% end %></div>",
          visitors: [Herb::Engine::Slots::Visitor.new(mode: :server)],
          filename: "app/views/test.html.erb"
        ).src

        assert_snapshot_matches(compiled, "compiled in server mode")
        assert_snapshot_matches(evaluate_herb_source(compiled, { "@a" => false }), "rendered in server mode")
      end

      test "parks nothing for an interpolated attribute, whose stretches the manifest carries" do
        assert_evaluated_snapshot(
          %(<div id="message_<%= @id %>" class="row-<%= @kind %>-of-<%= @size %>">x</div>),
          { "@id" => 7, "@kind" => "a", "@size" => "b" },
          options
        )
      end

      test "carries an interpolated attribute's static segments in the manifest" do
        visitor = Herb::Engine::Slots::Visitor.new(mode: :client)

        Herb::Engine.new(%(<div id="message_<%= @id %>" class="row-<%= @kind %>-of-<%= @size %>">x</div>), visitors: [visitor], filename: "app/views/test.html.erb")

        assert_equal({ "0" => ["message_", ""], "1" => ["row-", "-of-", ""] }, visitor.manifest["parts"])
      end

      test "the values payload carries an interpolated attribute as its dynamic parts" do
        template = %(<div class="row-<%= @kind %>-of-<%= @size %>">x</div>)
        source = Herb::Engine::Slots::DynamicsCompiler.new(template, filename: "app/views/test.html.erb").src
        payload = evaluate_herb_source(source, { "@kind" => "a", "@size" => "b" })

        assert_equal ["a", "b"], payload[:slots][0]
      end

      test "parks no segments for an attribute holding more than outputs" do
        assert_evaluated_snapshot(%(<%# herb:state (a: true) %><div class="x<% if a %>y<% end %>z">c</div>), {}, options)
      end

      test "parks nothing at all unless the mode asks for it" do
        source = Herb::Engine.new(
          "<div><% if @a %>x<% end %></div>",
          visitors: [Herb::Engine::Slots::Visitor.new],
          filename: "app/views/test.html.erb"
        ).src

        assert_snapshot_matches(evaluate_herb_source(source, { "@a" => false }), "rendered with no delivery asked for")
      end

      test "wraps a branch inside an svg in a foreign root, so the client parses it as SVG" do
        assert_evaluated_snapshot(%(<%# herb:state (a: false) %><svg><% if a %><circle r="4"/><title>t</title><% end %></svg>), {}, options)
      end

      test "wraps a keyed collection's item template inside an svg in a foreign root" do
        assert_evaluated_snapshot(
          %(<svg><g><% @items.each do |item| %><circle id="<%= item %>" r="4"/><% end %></g></svg>),
          { "@items" => [] },
          options
        )
      end

      test "wraps a keyed element inside an svg in a foreign root" do
        assert_evaluated_snapshot(%(<%# herb:slots %>\n<svg><g herb-key="<%= @id %>"><circle r="4"/><text><%= @name %></text></g></svg>), { "@id" => "a", "@name" => "Marco" }, options)
      end

      test "wraps a branch inside a math element in a foreign root" do
        assert_evaluated_snapshot(%(<%# herb:state (a: false) %><math><mrow><% if a %><mi>x</mi><mspace/><% end %></mrow></math>), {}, options)
      end

      test "does not wrap a branch inside a foreignObject, which holds HTML" do
        assert_evaluated_snapshot(%(<%# herb:state (a: false) %><svg><foreignObject><% if a %><b>x</b><% end %></foreignObject></svg>), {}, options)
      end

      test "does not wrap a branch inside an HTML integration point of MathML" do
        assert_evaluated_snapshot(%(<%# herb:state (a: false) %><math><mtext><% if a %><b>x</b><% end %></mtext></math>), {}, options)
      end

      test "closes a block tag helper inside a parked branch" do
        assert_evaluated_snapshot(
          %(<%# herb:state (open: false) %><div><% if open %><%= tag.div id: "a" do %>Open<% end %><% else %><p>Closed</p><% end %></div>),
          {},
          options
        )
      end

      test "closes a block content_tag inside a parked branch" do
        assert_evaluated_snapshot(
          %(<%# herb:state (open: false) %><div><% if open %><%= content_tag :section, id: "a" do %>Open<% end %><% else %><p>Closed</p><% end %></div>),
          {},
          options
        )
      end

      test "closes a block tag helper before the sibling that follows it in a parked branch" do
        assert_evaluated_snapshot(
          %(<%# herb:state (open: false) %><div><% if open %><%= tag.div id: "a" do %>Open<% end %><p>After</p><% else %><p>Closed</p><% end %></div>),
          {},
          options
        )
      end

      test "closes a block tag helper in a collection's item template" do
        assert_evaluated_snapshot("<ul><% @items.each do |item| %><%= tag.li do %><%= item %><% end %><% end %></ul>", { "@items" => [] }, options)
      end

      test "closes a keyed block tag helper" do
        visitor = Herb::Engine::Slots::Visitor.new(mode: :client)

        Herb::Engine.new(%(<%# herb:slots %>\n<div><%= tag.section "herb-key": @id do %><b><%= @name %></b><% end %></div>), visitors: [visitor], filename: "app/views/test.html.erb")

        assert_equal({ "0:item" => %(<!--herb-branch:0:item--><section><b data-herb-slot="1:child"></b></section>) }, visitor.statics)
      end

      test "keeps a conditional whose branches differ only in where a block tag helper closes" do
        visitor = Herb::Engine::Slots::Visitor.new(mode: :client)

        Herb::Engine.new(
          "<div><% if @a %><%= tag.b do %><%= @x %><% end %>!<% else %><%= tag.b do %><%= @x %>!<% end %><% end %></div>",
          visitors: [visitor],
          filename: "app/views/test.html.erb"
        )

        assert_equal [:conditional, :child, :child], visitor.slots.map(&:type)
      end

      test "writes hash rocket tag helper attributes with an equals sign in a parked branch" do
        assert_evaluated_snapshot(
          %(<%# herb:state (open: false) %><div><% if open %><%= tag.div "Open", "data-turbo-frame" => "modal", :class => "panel", :title => @title %><% else %><p>Closed</p><% end %></div>),
          { "@title" => "Saved" },
          options
        )
      end

      test "leaves a helper attribute set to nil out of a parked branch" do
        assert_evaluated_snapshot(%(<%# herb:state (open: false) %><div><% if open %><%= tag.div id: "a", class: nil, data: { turbo_permanent: nil } do %>Open<% end %><% else %><p>Closed</p><% end %></div>), {}, options)
      end

      test "leaves a branch guarded by a local out of the page, so a user never receives markup the server chose not to render" do
        assert_evaluated_snapshot(
          %(<p>Hello <%= name %></p><% if owner %><a href="/comments/1/edit">Edit</a><% end %>),
          { "name" => "Ada", "owner" => false },
          options
        )
      end

      test "leaves both branches of a conditional on a local to the server, whichever one rendered" do
        assert_evaluated_snapshot("<div><% if @admin %><b>admin</b><% else %><i>guest</i><% end %></div>", { "@admin" => true }, options)
      end

      test "parks a state's branches next to a conditional on a local that stays with the server" do
        assert_evaluated_snapshot(
          "<%# herb:state (open: false) %><% if open %><p>open</p><% end %><% if @admin %><b>admin</b><% end %>",
          { "@admin" => false },
          options
        )
      end

      test "withholds what is parked inside a branch on a local when that branch did not render" do
        assert_evaluated_snapshot(
          %(<%# herb:state (open: false) %><% if @owner %><a href="/edit">Edit</a><% if open %><form action="/moderate"></form><% end %><% end %>),
          { "@owner" => false },
          options
        )
      end

      test "parks what sits inside a branch on a local once that branch rendered" do
        assert_evaluated_snapshot(
          %(<%# herb:state (open: false) %><% if @owner %><a href="/edit">Edit</a><% if open %><form action="/moderate"></form><% end %><% end %>),
          { "@owner" => true },
          options
        )
      end

      test "withholds a row template inside a branch on a local when that branch did not render" do
        assert_evaluated_snapshot(
          %(<% if @owner %><ul><% @items.each do |item| %><li><a href="/items/<%= item %>/edit">Edit</a></li><% end %></ul><% end %>),
          { "@owner" => false, "@items" => [] },
          options
        )
      end

      test "parks what a branch on a local holds once for a partial rendered many times, as soon as one rendering took that branch" do
        source = Herb::Engine.new(%(<%# herb:state (open: false) %><% if @owner %><% if open %><form></form><% end %><% end %>), **options).src
        view = Object.new
        view.instance_variable_set(:@_herb_covered, {})
        view.define_singleton_method(:render) do |owner|
          @owner = owner
          instance_eval(source, __FILE__, __LINE__)
        end

        assert_snapshot_matches([false, true, true, false].map { |owner| view.render(owner) }.join, "rendered for a non-owner, two owners, a non-owner")
      end

      test "the client values payload carries the markup of a branch on a local, since the page never received it" do
        template = %(<%# herb:slots client %><%# herb:state (open: false) %><% if @owner %><a href="/edit">Edit</a><% if open %><form></form><% end %><% end %><% if open %><p>open</p><% end %>)
        source = Herb::Engine::Slots::DynamicsCompiler.new(template, filename: "app/views/test.html.erb").src
        payload = evaluate_herb_source(source, { "@owner" => true })

        assert_snapshot_matches(JSON.pretty_generate(payload), template)
      end
    end
  end
end
