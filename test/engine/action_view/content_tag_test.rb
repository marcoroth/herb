# frozen_string_literal: true

require_relative "action_view_test_helper"

module Engine
  module ActionView
    class ContentTagTest < Minitest::Spec
      include ActionViewTestHelper

      test "content_tag with block" do
        assert_optimized_snapshot(<<~ERB)
          <%= content_tag :div do %>
            Content
          <% end %>
        ERB
      end

      test "content_tag with content argument" do
        assert_optimized_snapshot('<%= content_tag :div, "Content" %>')
      end

      test "content_tag with content and attributes" do
        assert_optimized_snapshot('<%= content_tag :div, "Content", class: "example" %>')
      end

      test "content_tag with data attributes" do
        assert_optimized_snapshot('<%= content_tag :div, data: { controller: "example" } do %>Content<% end %>')
      end

      # TODO: Rails renders `<br></br>` (content_tag doesn't know about void elements).
      # We render `<br>` because we set is_void: true. Our output is more correct HTML.
      test "content_tag br void element" do
        assert_optimized_mismatch_snapshot("<%= content_tag :br %>")
      end

      test "content_tag with inline block" do
        assert_optimized_snapshot('<%= content_tag(:details) { "Some content" } %>')
      end

      test "content_tag with inline block and attributes" do
        assert_optimized_snapshot('<%= content_tag(:div, class: "container") { "Hello" } %>')
      end

      test "content_tag with inline block and ruby expression" do
        assert_optimized_snapshot(
          "<%= content_tag(:p) { @user_name } %>",
          { "@user_name": "Alice" }
        )
      end

      test "content_tag :script with nonce true" do
        assert_optimized_snapshot('<%= content_tag(:script, "alert(1)", nonce: true) %>')
      end

      test "content_tag :script with nonce false" do
        assert_optimized_snapshot('<%= content_tag(:script, "alert(1)", nonce: false) %>')
      end

      test "content_tag with block and a tag on the line after it" do
        assert_optimized_snapshot(<<~ERB, { "@name": "Alice", "@after": "done" })
          <%= content_tag :div do %>
            <%= @name %>
          <% end %>
          <p><%= @after %></p>
        ERB
      end

      test "content_tag with block and a tag on the same line as its end" do
        assert_optimized_snapshot(<<~ERB, { "@name": "Alice", "@after": "done" })
          <%= content_tag :div do %><%= @name %><% end %><p><%= @after %></p>
          <span><%= @name %></span>
        ERB
      end

      test "content_tag with hash rocket attributes" do
        assert_optimized_snapshot('<%= content_tag :div, "Content", "data-turbo-frame" => "modal", :class => "content" %>')
      end

      test "content_tag with hash rocket attributes and dynamic values" do
        assert_optimized_snapshot(
          '<%= content_tag :div, "Content", "data-turbo-frame" => frame_id, :title => title %>',
          { frame_id: "modal", title: "Saved" }
        )
      end

      test "content_tag with nil data attribute" do
        assert_optimized_snapshot('<%= content_tag :div, "1 item", id: "cart", data: { turbo_permanent: nil } %>')
      end

      test "content_tag with nil class" do
        assert_optimized_snapshot('<%= content_tag :div, "1 item", class: nil %>')
      end

      test "content_tag with class from a nil local" do
        assert_optimized_snapshot('<%= content_tag :div, "1 item", class: css_class %>', { css_class: nil })
      end

      test "content_tag with class from a false local" do
        assert_optimized_snapshot('<%= content_tag :div, "1 item", class: css_class %>', { css_class: false })
      end

      test "content_tag with class from an empty string local" do
        assert_optimized_snapshot('<%= content_tag :div, "1 item", class: css_class %>', { css_class: "" })
      end

      test "content_tag with data attribute from a nil local" do
        assert_optimized_snapshot('<%= content_tag :div, "1 item", id: "cart", data: { turbo_permanent: permanent } %>', { permanent: nil })
      end

      test "content_tag with dasherized string key from a nil local" do
        assert_optimized_snapshot('<%= content_tag :div, "1 item", id: "cart", "data-turbo-permanent": permanent %>', { permanent: nil })
      end

      test "content_tag with class from a nil local and a block" do
        assert_optimized_snapshot("<%= content_tag :div, class: css_class do %>1 item<% end %>", { css_class: nil })
      end

      test "content_tag with a block and a splat" do
        assert_optimized_snapshot(
          "<%= content_tag(:div, **attrs) do %>x<% end %>",
          { attrs: { id: "root", class: "primary", data: { controller: "hello" } } }
        )
      end

      test "content_tag with positional escape argument" do
        assert_optimized_snapshot('<%= content_tag(:div, "Content", { title: "Menu" }, false) %>')
      end

      test "content_tag with options from a variable" do
        assert_optimized_snapshot('<%= content_tag(:div, "Content", @options) %>', { "@options": { title: "Menu" } })
      end

      test "content_tag with symbol escape attribute" do
        assert_optimized_snapshot('<%= content_tag(:div, "Content", escape: false) %>')
      end

      test "content_tag with options from a nil variable" do
        assert_optimized_snapshot('<%= content_tag(:div, "Content", @options) %>', { "@options": nil })
      end

      test "content_tag with options from a ternary" do
        assert_optimized_snapshot('<%= content_tag(:div, "Content", active ? nil : { title: "Menu" }) %>', { active: true })
      end

      test "content_tag with only an argument splat" do
        assert_optimized_snapshot("<%= content_tag(*args) %>", { args: [:div, "Content", { class: "card" }] })
      end

      test "content_tag with an argument splat before keywords" do
        assert_optimized_snapshot('<%= content_tag(:div, *rest, class: "card") %>', { rest: ["Content"] })
      end

      test "content_tag with a block argument" do
        assert_optimized_snapshot('<%= content_tag(:div, class: "card", &block) %>', { block: BlockArgument.new("Content") })
      end
    end
  end
end
