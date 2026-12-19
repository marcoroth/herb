# frozen_string_literal: true

require_relative "action_view_test_helper"
require_relative "../../../lib/herb/engine/slots/visitor"
require_relative "../../../lib/herb/engine/slots/dynamics_compiler"

module Engine
  module ActionView
    class TagAttributesTest < Minitest::Spec
      include ActionViewTestHelper

      test "tag.attributes with class array and dynamic id" do
        assert_optimized_snapshot(
          '<div data-controller="one" <%= tag.attributes(class: ["one", "two", name], id: dom_id) %>>Content</div>',
          { name: "three", dom_id: "post_1" }
        )
      end

      test "tag.attributes with simple attributes" do
        assert_optimized_snapshot(
          '<input <%= tag.attributes(type: :text, aria: { label: "Search" }) %>>'
        )
      end

      test "tag.attributes with attributes before and after" do
        assert_optimized_snapshot(
          '<button class="primary" <%= tag.attributes(id: "cta", disabled: false) %> data-action="click->submit">Go</button>'
        )
      end

      # TODO: Rails HTML-escapes `>` in attribute values to `&gt;`, we don't
      test "tag.attributes with data hash containing special characters" do
        assert_optimized_mismatch_snapshot(
          '<div <%= tag.attributes(data: { controller: "hello", action: "click->hello#greet" }) %>></div>'
        )
      end

      test "tag.attributes with multiline HTML and dynamic values" do
        template = <<~ERB
          <div
            data-controller="one"
            <%= tag.attributes(class: ["one", "two", "three"], id: dom_id) %>
          >
            Content
          </div>
        ERB

        assert_optimized_snapshot(template, { dom_id: "post_1" })
      end

      test "tag.attributes with dynamic boolean attribute" do
        assert_optimized_snapshot(
          "<option <%= tag.attributes(selected: option == current) %>>One</option>",
          { option: "one", current: "two" }
        )
      end

      test "tag.div with a splat and a block" do
        assert_optimized_snapshot(
          "<%= tag.div(**attrs) do %>x<% end %>",
          { attrs: { id: "root", class: "primary", role: "button", data: { controller: "hello" } } }
        )
      end

      test "tag.div with a splat" do
        assert_optimized_snapshot(
          "<%= tag.div(**attrs) %>",
          { attrs: { id: "root", class: "primary", role: "button", data: { controller: "hello" } } }
        )
      end

      test "tag.input with a splat" do
        assert_optimized_snapshot(
          "<%= tag.input(**attrs) %>",
          { attrs: { id: "root", class: "primary", role: "button", data: { controller: "hello" } } }
        )
      end

      test "content_tag with a splat" do
        assert_optimized_snapshot(
          '<%= content_tag(:div, "x", **attrs) %>',
          { attrs: { id: "root", class: "primary", role: "button", data: { controller: "hello" } } }
        )
      end

      test "tag.attributes with a splat" do
        assert_optimized_snapshot(
          "<div <%= tag.attributes(**attrs) %>>x</div>",
          { attrs: { id: "root", class: "primary", role: "button", data: { controller: "hello" } } }
        )
      end

      test "tag.div with a splat after another attribute" do
        assert_optimized_snapshot(
          '<%= tag.div(class: "primary", **attrs) do %>x<% end %>',
          { attrs: { title: %("<&>), aria: { label: "Search" }, hidden: true } }
        )
      end

      test "tag.attributes with a splat between attributes" do
        assert_optimized_snapshot(
          '<div id="root" <%= tag.attributes(**attrs) %> role="button">x</div>',
          { attrs: { title: %("<&>), hidden: false } }
        )
      end

      test "tag.div with an empty splat" do
        assert_optimized_snapshot("<%= tag.div(**attrs) %>", { attrs: {} })
      end

      test "tag.div with an empty splat after another attribute" do
        assert_optimized_snapshot('<%= tag.div(id: "root", **attrs) %>', { attrs: {} })
      end

      test "attribute splats compile without a visitor in both escape modes" do
        template = "<%= tag.div(**attrs) %>"
        locals = { attrs: { title: '"<&>', disabled: true } }

        [false, true].each do |escape|
          engine = Herb::Engine.new(template, escape: escape, parser_options: { action_view_helpers: true })

          assert_equal render_with_action_view(template, locals), action_view_eval(engine.src, locals)
        end
      end

      test "tag.div with splats inside data and aria hashes" do
        assert_optimized_snapshot(
          "<%= tag.div(data: { **data_attrs }, aria: { **aria_attrs }) %>",
          { data_attrs: { controller: "hello" }, aria_attrs: { label: "Search" } }
        )
      end

      test "a splat after another attribute keeps its markup safe" do
        attributes = Herb::Engine.spaced_attributes(%(title="T").html_safe)

        assert_predicate attributes, :html_safe?
        assert_equal %( title="T"), attributes
      end

      test "tag.style with a splat" do
        assert_optimized_snapshot("<%= tag.style(**attrs) %>", { attrs: { media: "print", nonce: "abc" } })
      end

      test "tag.script with a splat" do
        assert_optimized_snapshot("<%= tag.script(**attrs) %>", { attrs: { type: "module", nonce: "abc" } })
      end

      test "tag.div with a splat renders its attributes with slots on" do
        template = %(<%# herb:slots %>\n<%= tag.div(class: "card", **attrs) do %>x<% end %>)
        engine = Herb::Engine.new(template, visitors: [Herb::Engine::Slots::Visitor.new], filename: "app/views/test.html.erb")

        assert_snapshot_matches(action_view_eval(engine.src, { attrs: { id: "root", data: { controller: "hello" } } }), "tag_attributes_test-slots-splat")
      end

      test "tag.div with a splat overriding an explicit attribute with slots on" do
        template = %(<%# herb:slots %>\n<%= tag.div(class: "card", id: name, **attrs) do %>x<% end %>)
        engine = Herb::Engine.new(template, visitors: [Herb::Engine::Slots::Visitor.new], filename: "app/views/test.html.erb")

        assert_snapshot_matches(action_view_eval(engine.src, { name: "a", attrs: { class: "override", id: "b" } }), "tag_attributes_test-slots-splat-override")
      end

      test "tag.div with a splat that does not override an explicit attribute with slots on" do
        template = %(<%# herb:slots %>\n<%= tag.div(class: "card", id: name, **attrs) do %>x<% end %>)
        engine = Herb::Engine.new(template, visitors: [Herb::Engine::Slots::Visitor.new], filename: "app/views/test.html.erb")

        assert_snapshot_matches(action_view_eval(engine.src, { name: "a", attrs: { class: "override" } }), "tag_attributes_test-slots-splat-no-override")
      end

      test "tag.div with an attribute from a nil local and a splat with slots on" do
        template = %(<%# herb:slots %>\n<%= tag.div(class: css_class, **attrs) do %>x<% end %>)
        engine = Herb::Engine.new(template, visitors: [Herb::Engine::Slots::Visitor.new], filename: "app/views/test.html.erb")

        assert_snapshot_matches(action_view_eval(engine.src, { css_class: nil, attrs: { id: "b" } }), "tag_attributes_test-slots-splat-nil-attribute")
      end

      test "tag.div with a splat updates its attributes as one slot with slots on" do
        template = %(<%# herb:slots %>\n<%= tag.div(class: "card", id: name, **attrs) do %><%= label %><% end %>)
        locals = { name: "a", attrs: { id: "b", title: "t" }, label: "Label" }
        engine = Herb::Engine.new(template, visitors: [Herb::Engine::Slots::Visitor.new], filename: "app/views/test.html.erb")
        dynamics = Herb::Engine::Slots::DynamicsCompiler.new(template, filename: "app/views/test.html.erb")

        assert_snapshot_matches(action_view_eval(engine.src, locals), "tag_attributes_test-slots-splat-element-markup")
        assert_snapshot_matches(action_view_eval(dynamics.src, locals).inspect, "tag_attributes_test-slots-splat-element-dynamics")
      end
    end
  end
end
