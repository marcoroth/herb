# frozen_string_literal: true

require "prism"

require_relative "../../test_helper"
require_relative "../../snapshot_utils"
require_relative "../../../lib/herb/engine"
require_relative "../../../lib/herb/engine/slots/visitor"

module Engine
  module Slots
    class CoveredGuardsTest < Minitest::Spec
      include SnapshotUtils

      class GuardCollector < Prism::Visitor
        Guard = Struct.new(:predicate, :start_line, :end_line, :enclosing, keyword_init: true)

        attr_reader :guards

        def initialize
          super
          @guards = []
          @stack = []
        end

        def visit_if_node(node)
          return super unless node.predicate.slice.include?("@_herb_covered")

          collect(node) { super }
        end

        def visit_unless_node(node)
          collect(node) { super }
        end

        private

        def collect(node)
          predicate = node.predicate.slice.strip

          @guards << Guard.new(
            predicate: predicate,
            start_line: node.location.start_line,
            end_line: node.location.end_line,
            enclosing: @stack.dup
          )

          @stack.push(predicate)
          yield
          @stack.pop
        end
      end

      def options
        { visitors: [Herb::Engine::Slots::Visitor.new(mode: :client)], filename: "app/views/test.html.erb" }
      end

      def compile(template, **extra)
        Herb::Engine.new(template, **options, **extra).src
      end

      def covered_guards(template)
        collector = GuardCollector.new
        Prism.parse(compile(template)).value.accept(collector)

        collector.guards.select { |guard| guard.predicate.include?("@_herb_covered") }
      end

      def assert_no_redundant_guard(template)
        guards = covered_guards(template)

        refute_empty guards, "expected the template to park statics behind @_herb_covered guards"

        redundant = guards.select { |guard| guard.enclosing.include?(guard.predicate) }

        assert_empty redundant, <<~MESSAGE
          An `unless` repeats the predicate of an `unless` it is nested in, so its skip branch can never run:
          #{redundant.map { |guard| "  line #{guard.start_line}: unless #{guard.predicate}" }.join("\n")}

          #{compile(template)}
        MESSAGE
      end

      def assert_guards_within_source(template)
        guards = covered_guards(template)
        last_line = template.lines.count

        refute_empty guards, "expected the template to park statics behind @_herb_covered guards"

        outside = guards.select { |guard| guard.end_line > last_line }

        assert_empty outside, <<~MESSAGE
          The template has #{last_line} lines, but these guards reach past it, where no simplecov:disable comment can exclude them:
          #{outside.map { |guard| "  lines #{guard.start_line}-#{guard.end_line}: unless #{guard.predicate}" }.join("\n")}

          #{compile(template)}
        MESSAGE
      end

      collection = <<~ERB
        <ul>
          <% %i[a b].each do |item| %>
            <li><%= item %></li>
          <% end %>
        </ul>
      ERB

      conditional = <<~ERB
        <%# herb:state (admin: false) %>
        <div>
          <% if admin %>
            <b>Admin</b>
          <% end %>
        </div>
      ERB

      two_conditionals = <<~ERB
        <%# herb:state (a: false, b: false) %>
        <div>
          <% if a %>
            <b>a</b>
          <% end %>
          <% if b %>
            <i>b</i>
          <% end %>
        </div>
      ERB

      inside_local_branch = <<~ERB
        <%# herb:state (open: false) %>
        <div>
          <% if @owner %>
            <% if open %>
              <b>open</b>
            <% end %>
          <% end %>
        </div>
      ERB

      beside_local_branch = <<~ERB
        <%# herb:state (open: false) %>
        <div>
          <% if open %>
            <i>open</i>
          <% end %>
          <% if @owner %>
            <% if open %>
              <b>open</b>
            <% end %>
          <% end %>
        </div>
      ERB

      test "does not nest a guard for a collection's only parked entry inside a guard on the same key" do
        assert_no_redundant_guard(collection)
      end

      test "does not nest a guard for a conditional's only parked entry inside a guard on the same key" do
        assert_no_redundant_guard(conditional)
      end

      test "keeps a guard per entry when several entries are parked, since each can be covered on its own" do
        guards = covered_guards(two_conditionals)
        outer = guards.find { |guard| guard.predicate.include?("&&") }

        assert outer, "expected an outer guard covering every entry"

        inner = guards.select { |guard| guard.enclosing.include?(outer.predicate) }

        assert_equal 2, inner.size
        assert_no_redundant_guard(two_conditionals)
      end

      test "keeps the guards of a parked collection row on the source's lines" do
        assert_guards_within_source(collection)
      end

      test "keeps the guards of a parked conditional branch on the source's lines" do
        assert_guards_within_source(conditional)
      end

      test "keeps the guards of several parked entries on the source's lines" do
        assert_guards_within_source(two_conditionals)
      end

      test "parks a row template whose markup keeps the source's newlines, whatever line its code sits on" do
        template = <<~ERB
          <ul>
            <% @items.each do |item| %>
              <li><%= item %></li>
            <% end %>
          </ul>
        ERB

        output = evaluate_herb_source(compile(template), { "@items" => [] })
        parked = output[%r{<template data-herb-region="[^"]+">(.*)</template>}m, 1]

        assert parked, "expected an empty collection to park its row template"
        assert_snapshot_matches(parked, template)
      end

      test "renders a trailing silent tag's newline as the compiler trims it" do
        template = <<~ERB
          <%# herb:state (a: true) %><div><% if a %>x<% end %></div>
          <% nil %>
        ERB

        [true, false].each do |trim|
          output = evaluate_herb_source(compile(template, trim: trim), {})

          assert_snapshot_matches(output, template, { trim: trim })
        end
      end

      test "renders the held newline and the parked markup of a CRLF template with LF line endings" do
        template = "<ul>\r\n  <% @items.each do |item| %>\r\n    <li><%= item %></li>\r\n  <% end %>\r\n</ul>\r\n"

        output = evaluate_herb_source(compile(template), { "@items" => [] })

        assert_snapshot_matches(output, template)
      end

      test "does not nest a guard for an entry parked inside a branch on a local inside a guard on the same key" do
        assert_no_redundant_guard(inside_local_branch)
      end

      test "guards an entry parked inside a branch on a local on whether that branch rendered" do
        guards = covered_guards(beside_local_branch)
        rendered = guards.select { |guard| guard.predicate.include?("rendered:") }

        assert_equal 2, rendered.size
        assert_no_redundant_guard(beside_local_branch)
      end

      test "keeps the guards of an entry parked inside a branch on a local on the source's lines" do
        assert_guards_within_source(inside_local_branch)
        assert_guards_within_source(beside_local_branch)
      end
    end
  end
end
