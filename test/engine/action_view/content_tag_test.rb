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

      test "content_tag :style with a conditional in the block" do
        assert_optimized_snapshot(<<~ERB, { "@dark": true })
          <%= content_tag :style do %>
            <% if @dark %>
            body { background: black; }
            <% else %>
            body { background: white; }
            <% end %>
          <% end %>
        ERB
      end

      test "content_tag with a CDATA section in the block" do
        assert_optimized_snapshot("<%= content_tag :div do %><![CDATA[\n  <% x = 1 %>]]><% end %>")
      end

      test "content_tag with a right trim on the opening tag" do
        assert_optimized_snapshot(<<~ERB)
          <%= content_tag :div do -%>
            content
          <% end -%>
          after
        ERB
      end

      test "content_tag with an indented end on its own line" do
        assert_optimized_snapshot(<<~ERB)
          <div>
            <%= content_tag :p do %>
              content
            <% end %>
          </div>
        ERB
      end

      test "content_tag with an end followed by text on its line" do
        assert_optimized_snapshot(<<~ERB)
          <%= content_tag :p do %>
            content
            <% end %> after
        ERB
      end

      test "content_tag with an end after content on its line" do
        assert_optimized_snapshot(<<~ERB)
          <%= content_tag :p do %>content<% end %>
          after
        ERB
      end

      test "content_tag inside a conditional" do
        assert_optimized_snapshot(<<~ERB, { "@visible": true })
          <% if @visible %>
          <%= content_tag :p do %>
          content
          <% end %>
          <% end %>
        ERB
      end

      test "content_tag inside an each block" do
        assert_optimized_snapshot(<<~ERB, { "@items": ["a", "b"] })
          <% @items.each do |item| %>
            <%= content_tag :li do %>
              <%= item %>
            <% end %>
          <% end %>
        ERB
      end
    end
  end
end
