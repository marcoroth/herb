# frozen_string_literal: true

require_relative "action_view_test_helper"

module Engine
  module ActionView
    class JavascriptTagTest < Minitest::Spec
      include ActionViewTestHelper

      test "javascript_tag with content" do
        assert_optimized_snapshot("<%= javascript_tag \"alert('Hello')\" %>")
      end

      test "javascript_tag with block" do
        assert_optimized_snapshot(<<~ERB)
          <%= javascript_tag do %>
            alert('Hello')
          <% end %>
        ERB
      end

      test "javascript_tag with type attribute" do
        assert_optimized_snapshot('<%= javascript_tag "alert(\'Hello\')", type: "application/javascript" %>')
      end

      # TODO: content_security_policy_nonce is not available without Rails CSP setup
      test "javascript_tag with nonce true" do
        assert_optimized_snapshot(<<~ERB, evaluate: false)
          <%= javascript_tag nonce: true do %>
            alert('Hello')
          <% end %>
        ERB
      end

      test "javascript_tag with nonce false" do
        assert_optimized_snapshot(<<~ERB)
          <%= javascript_tag nonce: false do %>
            alert('Hello')
          <% end %>
        ERB
      end

      test "javascript_tag with an output tag in the block and a tag after it" do
        assert_optimized_snapshot(<<~ERB, { "@name": "Alice", "@after": "done" })
          <%= javascript_tag do %>
            console.log("<%= @name %>");
          <% end %>
          <p><%= @after %></p>
        ERB
      end

      test "javascript_tag with a conditional in the block" do
        assert_optimized_snapshot(<<~ERB)
          <%= javascript_tag do %>
            var a = 1
            <% if true %>
            var b = 2
            <% else %>
            var c = 3
            <% end %>
          <% end %>
        ERB
      end

      test "javascript_tag with a conditional on an instance variable, true branch" do
        assert_optimized_snapshot(<<~ERB, { "@production": true })
          <%= javascript_tag do %>
            <% if @production %>
            window.analytics = true;
            <% elsif @staging %>
            window.analytics = "staging";
            <% else %>
            window.analytics = false;
            <% end %>
          <% end %>
        ERB
      end

      test "javascript_tag with a conditional on an instance variable, elsif branch" do
        assert_optimized_snapshot(<<~ERB, { "@production": false, "@staging": true })
          <%= javascript_tag do %>
            <% if @production %>
            window.analytics = true;
            <% elsif @staging %>
            window.analytics = "staging";
            <% else %>
            window.analytics = false;
            <% end %>
          <% end %>
        ERB
      end

      test "javascript_tag with a conditional on an instance variable, else branch" do
        assert_optimized_snapshot(<<~ERB, { "@production": false, "@staging": false })
          <%= javascript_tag do %>
            <% if @production %>
            window.analytics = true;
            <% elsif @staging %>
            window.analytics = "staging";
            <% else %>
            window.analytics = false;
            <% end %>
          <% end %>
        ERB
      end

      test "javascript_tag with an each block in the block" do
        assert_optimized_snapshot(<<~ERB, { "@names": ["Alice", "Bob"] })
          <%= javascript_tag do %>
            <% @names.each do |name| %>
            console.log("<%= name %>");
            <% end %>
          <% end %>
        ERB
      end

      test "javascript_tag with a nested content_tag :style block" do
        assert_optimized_snapshot("<%= javascript_tag do %><%= content_tag :style do %>body {}<% end %><% end %>")
      end

      test "javascript_tag with a right trim on the opening tag" do
        assert_optimized_snapshot(<<~ERB)
          <%= javascript_tag do -%>
            run();
          <% end -%>
          after
        ERB
      end

      test "javascript_tag with right trims on the opening tag and a conditional" do
        assert_optimized_snapshot(<<~ERB, { "@enabled": true })
          <%= javascript_tag do -%>
            <% if @enabled -%>
            run();
            <% end -%>
          <% end -%>
          after
        ERB
      end

      test "javascript_tag with an indented end on its own line" do
        assert_optimized_snapshot(<<~ERB)
          <div>
            <%= javascript_tag do %>
              run();
            <% end %>
          </div>
        ERB
      end

      test "javascript_tag inside a conditional" do
        assert_optimized_snapshot(<<~ERB, { "@enabled": true })
          <% if @enabled %>
          <%= javascript_tag do %>
          run();
          <% end %>
          <% end %>
        ERB
      end

      test "javascript_tag with an empty block on one line" do
        assert_optimized_snapshot("<%= javascript_tag do %><% end %>\nafter\n")
      end

      test "javascript_tag with a CDATA end in the block" do
        assert_optimized_snapshot(<<~ERB)
          <%= javascript_tag do %>
            var marker = "]]>";
          <% end %>
        ERB
      end
    end
  end
end
