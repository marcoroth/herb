# frozen_string_literal: true

require "action_view"
require "reactionview/template/handlers/herb/herb"

require_relative "../../test_helper"
require_relative "../../snapshot_utils"
require_relative "../../../lib/herb/engine"
require_relative "../../../lib/herb/engine/slots/visitor"
require_relative "../../../lib/herb/engine/slots/dynamics_compiler"

module Engine
  module Slots
    class ItemKeyTest < Minitest::Spec
      include SnapshotUtils

      FILE = "app/views/items/index.html.erb"

      Record = Data.define(:id, :title)
      Item = Data.define(:record)

      ITEMS = [Item.new(Record.new(1, "One")), Item.new(Record.new(2, "Two"))].freeze

      ASSIGNED_FIRST = <<~ERB
        <ul>
          <% @items.each do |item| %>
            <% record = item.record %>
            <li id="row-<%= record.id %>"><%= record.title %></li>
          <% end %>
        </ul>
      ERB

      SEVERAL_ASSIGNED_FIRST = <<~ERB
        <% @items.each do |item| %>
          <%# herb:key record.id %>
          <% record = item.record
             title = record.title %>
          <article><%= title %></article>
        <% end %>
      ERB

      KEYED_FROM_PARAMETER = ASSIGNED_FIRST.sub("row-<%= record.id %>", "row-<%= item.record.id %>")

      ASSIGNED_LATER = <<~ERB
        <ul>
          <% @items.each do |item| %>
            <li id="row-<%= record.id %>">x</li>
            <% record = item.record %>
          <% end %>
        </ul>
      ERB

      COMMENTED = ASSIGNED_FIRST.sub("<% record = item.record %>", "<% record = item.record # the row %>")

      ASSIGNED_IN_OUTPUT = <<~ERB
        <ul>
          <% @items.each do |item| %>
            <%= (record = item.record).title %>
            <li id="row-<%= record.id %>">x</li>
          <% end %>
        </ul>
      ERB

      SHADOWED_IN_BLOCK = <<~ERB
        <ul>
          <% @items.each do |item| %>
            <li id="row-<%= item.record.id %>">
              <% [item.record.title].each { |item| item = item.upcase } %>
            </li>
          <% end %>
        </ul>
      ERB

      LINE_NUMBERS = <<~ERB
        <ul>
          <% @items.each do |item| %>
            <%# herb:key record.id %>
            <% record = item.record %>
            <% assigned_on = __LINE__ %>
            <li><%= assigned_on %>:<%= __LINE__ %></li>
          <% end %>
        </ul>
      ERB

      LINE_NUMBERS_ACROSS_LINES = <<~ERB
        <% @items.each do |item| %>
          <% record = item.record
             assigned_on = __LINE__ %>
          <li id="row-<%= record.id %>"><%= assigned_on %>:<%= __LINE__ %></li>
        <% end %>
      ERB

      LINES_FROM_PARAMETER = LINE_NUMBERS.sub("herb:key record.id", "herb:key item.record.id")
      LINES_ACROSS_LINES_FROM_PARAMETER = LINE_NUMBERS_ACROSS_LINES.sub("row-<%= record.id %>", "row-<%= item.record.id %>")

      ReActionViewHerb = ReActionView::Template::Handlers::Herb::Herb

      def view
        lookup_context = ::ActionView::LookupContext.new([])
        view = ::ActionView::Base.with_empty_template_cache.new(lookup_context, {}, nil)
        view.instance_variable_set(:@items, ITEMS)
        view
      end

      def render(template, mode: :server, trim: true)
        engine = ReActionViewHerb.new(template, escape: true, trim: trim, filename: FILE, visitors: [Herb::Engine::Slots::Visitor.new(mode: mode)])

        view.instance_eval("@output_buffer = ::ActionView::OutputBuffer.new; #{engine.src}", __FILE__, __LINE__).to_s
      end

      def values(template)
        source = Herb::Engine::Slots::DynamicsCompiler.new(template, filename: FILE, bufvar: "@output_buffer", escape: true, escapefunc: "::ERB::Util.h", attrfunc: nil, jsfunc: nil, cssfunc: nil).src

        view.instance_eval(source)
      end

      test "a key reading a local the loop body assigns first renders each item under that key" do
        assert_snapshot_matches(render(ASSIGNED_FIRST), "item_key_test-assigned-first")
      end

      test "a key reading a local the loop body assigns first renders in client mode" do
        assert_snapshot_matches(render(ASSIGNED_FIRST, mode: :client), "item_key_test-assigned-first-client")
      end

      test "moving the assignment ahead of the item leaves the rendered markup as it was" do
        assert_equal render(KEYED_FROM_PARAMETER), render(ASSIGNED_FIRST)
      end

      test "the values key each item by the local the loop body assigns first" do
        items = values(ASSIGNED_FIRST)[:slots][0][:items]

        assert_equal ["row-1", "row-2"], items.keys
      end

      test "a herb:key directive reading locals assigned in one leading tag renders each item under that key" do
        assert_snapshot_matches(render(SEVERAL_ASSIGNED_FIRST), "item_key_test-several-assigned-first")

        assert_equal ["1", "2"], values(SEVERAL_ASSIGNED_FIRST)[:slots][0][:items].keys
      end

      def line_numbers(html)
        html.scan(%r{(\d+)<!--/herb-slot:\d+-->:<!--herb-slot:\d+-->(\d+)})
      end

      def diagnostics(template)
        visitor = Herb::Engine::Slots::Visitor.new(mode: :server, fatal: false)
        Herb::Engine.new(template, visitors: [visitor], filename: FILE)

        visitor.diagnostics.map { |diagnostic| [diagnostic.code, diagnostic.message, diagnostic.suggestion, diagnostic.location.start.line] }
      end

      test "assignments that open the item keep their source lines" do
        [true, false].each do |trim|
          assert_equal line_numbers(render(LINES_FROM_PARAMETER, trim: trim)), line_numbers(render(LINE_NUMBERS, trim: trim))
        end
      end

      test "an assignment spanning lines keeps its source lines" do
        [true, false].each do |trim|
          assert_equal line_numbers(render(LINES_ACROSS_LINES_FROM_PARAMETER, trim: trim)), line_numbers(render(LINE_NUMBERS_ACROSS_LINES, trim: trim))
        end
      end

      test "opening the item after the assignments leaves the rendered markup as it was without trimming" do
        assert_equal render(KEYED_FROM_PARAMETER, trim: false), render(ASSIGNED_FIRST, trim: false)
      end

      test "a key reading a local the loop body assigns after the item has started rendering does not compile" do
        assert_equal [
          [
            "herb-slots-key",
            "The key `\"row-\#{record.id}\"` reads `record`, which the loop body assigns after the item has started rendering. Each item opens with a marker carrying its key, so the key is evaluated before anything in the item renders.",
            "Assign `record` at the top of the loop body, or spell the key from the block parameter.",
            4
          ]
        ], diagnostics(ASSIGNED_LATER)
      end

      test "a key reading a local an output tag assigns before the item does not compile" do
        assert_equal [
          [
            "herb-slots-key",
            "The key `\"row-\#{record.id}\"` reads `record`, which the loop body assigns after the item has started rendering. Each item opens with a marker carrying its key, so the key is evaluated before anything in the item renders.",
            "Assign `record` at the top of the loop body, or spell the key from the block parameter.",
            3
          ]
        ], diagnostics(ASSIGNED_IN_OUTPUT)
      end

      test "a block parameter shadowing the key's local is not an assignment to it" do
        assert_equal [], diagnostics(SHADOWED_IN_BLOCK)
        assert_equal ["row-1", "row-2"], values(SHADOWED_IN_BLOCK)[:slots][0][:items].keys
      end

      test "a trailing comment on the assignment stays out of the item" do
        assert_equal render(ASSIGNED_FIRST), render(COMMENTED)
      end
    end
  end
end
