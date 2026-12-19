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

      OUTPUT_ITERATION_IN_CONDITIONAL = <<~ERB
        <% if @show %>
          <p>Keep me</p>
          <%= @items.each do |item| %>
            <% record = item.record %>
            <li id="row-<%= record.id %>"><%= record.title %></li>
          <% end %>
        <% end %>
      ERB

      EMBEDDED_DOCUMENT = <<~ERB
        <% @items.each do |item| %>
          <% record = item.record
        =begin
        notes
        =end
          %>
          <li id="row-<%= record.id %>"><%= record.title %></li>
        <% end %>
      ERB

      ASSIGNED_IN_KEY = <<~ERB
        <% @items.each do |item| %>
          <li id="row-<%= record = item.record; record.id %>">x</li>
        <% end %>
      ERB

      ASSIGNED_IN_DEFAULT_PARAMETER_BODY = <<~ERB
        <% @items.each do |item| %>
          <% ignored = ->(callback = ->(item) {}) { item = item.record }.call %>
          <li id="row-<%= item.id %>">x</li>
        <% end %>
      ERB

      ASSIGNED_IN_SINGLETON_CLASS_EXPRESSION = <<~ERB
        <% @items.each do |item| %>
          <% singleton = (class << (record = item.record); self; end) %>
          <li id="row-<%= record.id %>">x</li>
        <% end %>
      ERB

      SHADOWED_IN_BLOCK_ACROSS_TAGS = <<~ERB
        <% prefix = "row" %>
        <% @items.each do |item| %>
          <li id="<%= prefix %>-<%= item.record.id %>">x</li>
          <% [1].each do |prefix| %><% prefix = 2 %><% end %>
        <% end %>
      ERB

      ESCAPED = <<~ERB
        <% @items.each do |item| %>
          <%%= item = 1 %>
          <li id="row-<%= item.record.id %>">x</li>
        <% end %>
      ERB

      READ_BEFORE_ASSIGNED_IN_KEY = <<~ERB
        <% @items.each do |item| %>
          <% record = item.record %>
          <li id="row-<%= record.id %>-<%= record = item.record; record.id %>">x</li>
        <% end %>
      ERB

      SHADOWED_BY_BLOCK_LOCAL = <<~ERB
        <% prefix = "row" %>
        <% @items.each do |item| %>
          <li id="<%= prefix %>-<%= item.record.id %>">x</li>
          <% [1].each do |value; prefix| %>
            <% prefix = "inner" %>
          <% end %>
        <% end %>
      ERB

      ReActionViewHerb = ReActionView::Template::Handlers::Herb::Herb

      def from_parameter(template)
        template.sub("row-<%= record.id %>", "row-<%= item.record.id %>")
      end

      def view
        lookup_context = ::ActionView::LookupContext.new([])
        view = ::ActionView::Base.with_empty_template_cache.new(lookup_context, {}, nil)
        view.instance_variable_set(:@items, ITEMS)
        view
      end

      def render(template, mode: :server, trim: true, assigns: {})
        engine = ReActionViewHerb.new(template, escape: true, trim: trim, filename: FILE, visitors: [Herb::Engine::Slots::Visitor.new(mode: mode)])
        view = self.view
        assigns.each { |name, value| view.instance_variable_set(:"@#{name}", value) }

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

      test "an output iteration inside a conditional renders the text before it once" do
        [ITEMS, []].each do |items|
          assigns = { show: true, items: items }

          assert_equal render(from_parameter(OUTPUT_ITERATION_IN_CONDITIONAL), assigns: assigns), render(OUTPUT_ITERATION_IN_CONDITIONAL, assigns: assigns)
        end
      end

      test "an embedded document after the assignment stays out of the item" do
        assert_equal render(from_parameter(EMBEDDED_DOCUMENT)), render(EMBEDDED_DOCUMENT)
      end

      test "a key assigning the local it reads compiles" do
        assert_equal [], diagnostics(ASSIGNED_IN_KEY)
        assert_equal ["row-1", "row-2"], values(ASSIGNED_IN_KEY)[:slots][0][:items].keys
      end

      test "a parameter of a lambda in a default value does not shadow the outer local" do
        assert_equal ["row-1", "row-2"], values(ASSIGNED_IN_DEFAULT_PARAMETER_BODY)[:slots][0][:items].keys
      end

      test "an assignment in the expression a singleton class opens on counts" do
        assert_equal ["row-1", "row-2"], values(ASSIGNED_IN_SINGLETON_CLASS_EXPRESSION)[:slots][0][:items].keys
      end

      test "a block parameter reassigned in its own tag is not an assignment to the key's local" do
        assert_equal [], diagnostics(SHADOWED_IN_BLOCK_ACROSS_TAGS)
        assert_equal ["row-1", "row-2"], values(SHADOWED_IN_BLOCK_ACROSS_TAGS)[:slots][0][:items].keys
      end

      test "an escaped tag in the loop body is not an assignment" do
        assert_equal [], diagnostics(ESCAPED)
        assert_equal ["row-1", "row-2"], values(ESCAPED)[:slots][0][:items].keys
      end

      test "a key reading a local before assigning it still opens the item after the leading assignment" do
        assert_equal [], diagnostics(READ_BEFORE_ASSIGNED_IN_KEY)
        assert_equal ["row-1-1", "row-2-2"], values(READ_BEFORE_ASSIGNED_IN_KEY)[:slots][0][:items].keys
      end

      test "a block-local variable is not an assignment to the key's local" do
        assert_equal [], diagnostics(SHADOWED_BY_BLOCK_LOCAL)
        assert_equal ["row-1", "row-2"], values(SHADOWED_BY_BLOCK_LOCAL)[:slots][0][:items].keys
      end
    end
  end
end
