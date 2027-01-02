# frozen_string_literal: true

require_relative "action_view_test_helper"

module Engine
  module ActionView
    class LinkToTest < Minitest::Spec
      include ActionViewTestHelper

      Profile = Data.define(:id, :name) do
        def to_s = "/profiles/#{id}"
        def model_name = "Profile"
      end

      test "link_to with text and url" do
        assert_optimized_snapshot('<%= link_to "Click me", "#" %>')
      end

      test "link_to with html options" do
        assert_optimized_snapshot('<%= link_to "Click me", "#", class: "example" %>')
      end

      test "link_to with block" do
        assert_optimized_snapshot('<%= link_to "#" do %>Click me<% end %>')
      end

      test "link_to with block and class" do
        assert_optimized_snapshot('<%= link_to "#", class: "btn" do %>Click me<% end %>')
      end

      test "link_to with :back" do
        assert_optimized_snapshot('<%= link_to "Back", :back %>')
      end

      test "link_to with inline block" do
        assert_optimized_snapshot('<%= link_to("#") { "Click me" } %>')
      end

      test "link_to with inline block and attributes" do
        assert_optimized_snapshot('<%= link_to("/about", class: "btn") { "About" } %>')
      end

      test "link_to with path helper" do
        assert_optimized_snapshot(
          '<%= link_to "Click me", root_path %>',
          { root_path: "/home" }
        )
      end

      test "link_to with model" do
        assert_optimized_snapshot(
          "<%= link_to @profile %>",
          { "@profile": Profile.new(id: 42, name: "Alice") }
        )
      end

      test "link_to with inline block and ruby expression" do
        assert_optimized_snapshot(
          '<%= link_to("#") { @user_name } %>',
          { "@user_name": "Alice" }
        )
      end

      test "link_to with block containing HTML and object method call" do
        assert_optimized_snapshot(<<~ERB, { "@profile": Profile.new(id: 100, name: "Alice") })
          <%= link_to @profile do %>
            <strong><%= @profile.name %></strong> -- <span>Check it out!</span>
          <% end %>
        ERB
      end

      test "link_to with aria-label string key" do
        assert_optimized_snapshot('<%= link_to "More", "#", "aria-label": "Learn more about GitHub" %>')
        assert_parsed_snapshot('<%= link_to "More", "#", "aria-label": "Learn more about GitHub" %>', action_view_helpers: true)
      end

      test "link_to with aria hash label" do
        assert_optimized_snapshot('<%= link_to "More", "#", aria: { label: "Learn more about GitHub" } %>')
        assert_parsed_snapshot('<%= link_to "More", "#", aria: { label: "Learn more about GitHub" } %>', action_view_helpers: true)
      end

      test "link_to as the fallback of || when the left side is present" do
        assert_optimized_snapshot(
          '<%= @primary || link_to("Fallback", "/fallback") %>',
          { "@primary": "Primary" }
        )
      end

      test "link_to as the fallback of || when the left side is nil" do
        assert_optimized_snapshot(
          '<%= @primary || link_to("Fallback", "/fallback") %>',
          { "@primary": nil }
        )
      end

      test "link_to in the true branch of a ternary when the condition is true" do
        assert_optimized_snapshot(
          '<%= @condition ? link_to("Open", "/open") : "Closed" %>',
          { "@condition": true }
        )
      end

      test "link_to in the true branch of a ternary when the condition is false" do
        assert_optimized_snapshot(
          '<%= @condition ? link_to("Open", "/open") : "Closed" %>',
          { "@condition": false }
        )
      end

      test "link_to with a modifier if when the condition is true" do
        assert_optimized_snapshot(
          '<%= link_to("Open", "/open") if @condition %>',
          { "@condition": true }
        )
      end

      test "link_to with a modifier if when the condition is false" do
        assert_optimized_snapshot(
          '<%= link_to("Open", "/open") if @condition %>',
          { "@condition": false }
        )
      end

      test "link_to with hash rocket attributes" do
        assert_optimized_snapshot('<%= link_to "Home", "/", "data-turbo-frame" => "_top", :class => "nav" %>')
      end

      test "link_to with hash rocket attributes and dynamic values" do
        assert_optimized_snapshot(
          '<%= link_to "Home", "/", "data-turbo-frame" => frame_id, :title => title %>',
          { frame_id: "_top", title: "Go home" }
        )
      end

      test "link_to with nil data attribute" do
        assert_optimized_snapshot('<%= link_to "Cart", "/cart", id: "cart", data: { turbo_permanent: nil } %>')
      end

      test "link_to with data attribute from a nil local" do
        assert_optimized_snapshot('<%= link_to "Cart", "/cart", data: { turbo_permanent: permanent } %>', { permanent: nil })
      end

      test "link_to with data attribute from a false local" do
        assert_optimized_snapshot('<%= link_to "Cart", "/cart", data: { turbo_permanent: permanent } %>', { permanent: false })
      end

      test "link_to with data attribute from an empty string local" do
        assert_optimized_snapshot('<%= link_to "Cart", "/cart", data: { turbo_permanent: permanent } %>', { permanent: "" })
      end

      test "link_to with class from a nil local" do
        assert_optimized_snapshot('<%= link_to "Cart", "/cart", class: css_class %>', { css_class: nil })
      end

      test "link_to with dasherized string key from a nil local" do
        assert_optimized_snapshot('<%= link_to "Cart", "/cart", "data-turbo-permanent": permanent %>', { permanent: nil })
      end

      test "link_to with a splat" do
        assert_optimized_snapshot('<%= link_to "Home", "/", **attrs %>', { attrs: { class: "nav", data: { turbo: false } } })
      end

      test "link_to with a splat carrying method" do
        assert_optimized_snapshot('<%= link_to "Home", "/", **attrs %>', { attrs: { method: :delete } })
      end

      # TODO: The options passed as a variable next to a block are dropped (#2737).
      test "link_to with a block and options in a variable" do
        assert_optimized_mismatch_snapshot('<%= link_to "/", options do %>Home<% end %>', { options: { class: "nav" } })
      end

      test "button_to with a splat" do
        assert_optimized_snapshot('<%= button_to "Delete", "/posts/1", **attrs %>', { attrs: { class: "btn", form: { id: "delete" } } })
      end

      test "link_to with remote" do
        assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", remote: true %>')
      end

      test "link_to with remote false" do
        assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", remote: false %>')
      end

      test "link_to with remote nil" do
        assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", remote: nil %>')
      end

      test "link_to with remote string" do
        assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", remote: "x" %>')
      end

      test "link_to with method" do
        assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", method: :delete %>')
      end

      test "link_to with method get" do
        assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", method: :get %>')
      end

      test "link_to with uppercase method get" do
        assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", method: "GET" %>')
      end

      test "link_to with method nil" do
        assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", method: nil %>')
      end

      test "link_to with method false" do
        assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", method: false %>')
      end

      test "link_to with data method" do
        assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", data: { method: "x" } %>')
      end

      test "link_to with rel and method" do
        assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", rel: "x", method: :delete %>')
      end

      test "link_to with method and rel" do
        assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", method: :delete, rel: "x" %>')
      end

      test "link_to with nofollow rel and method" do
        assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", rel: "nofollow noopener", method: :delete %>')
      end

      test "link_to with empty rel and method" do
        assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", rel: "", method: :delete %>')
      end

      test "link_to with nil rel and method" do
        assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", rel: nil, method: :delete, class: "btn" %>')
      end

      test "link_to with method, remote and class" do
        assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", method: :delete, remote: true, class: "btn" %>')
      end

      test "link_to with a remote local" do
        [true, false, nil, "x"].each do |value|
          assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", remote: value %>', { value: value })
        end
      end

      test "link_to with a method local" do
        [:delete, :get, "GET", nil, false].each do |value|
          assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", method: value %>', { value: value })
        end
      end

      test "link_to with a rel array and a method local" do
        [:delete, nil].each do |value|
          assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", rel: %w[a b], method: value %>', { value: value })
        end
      end

      test "link_to with a rel string and a method local" do
        [:delete, :get, nil].each do |value|
          assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", rel: "x", method: value %>', { value: value })
        end
      end

      test "link_to with a rel local and a method" do
        ["x", "nofollow", "", nil].each do |value|
          assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", rel: value, method: :delete %>', { value: value })
        end
      end

      test "link_to with an interpolated method" do
        ["delete", "get"].each do |value|
          assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", method: "#{value}" %>', { value: value })
        end
      end

      test "link_to with method shorthand" do
        assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", method: %>', { method: :delete })
        assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", method: %>', { method: nil })
      end

      test "link_to with remote shorthand" do
        assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", remote: %>', { remote: true })
        assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", remote: %>', { remote: false })
      end

      test "link_to with a block and method" do
        assert_optimized_snapshot('<%= link_to "/posts/1", method: :delete do %>Delete<% end %>')
      end

      test "link_to with a block, rel and method" do
        assert_optimized_snapshot('<%= link_to "/posts/1", rel: "x", method: :delete do %>Delete<% end %>')
      end

      test "link_to with a block and a method local" do
        [:delete, :get, nil].each do |value|
          assert_optimized_snapshot('<%= link_to "/posts/1", method: value, remote: value do %>Delete<% end %>', { value: value })
        end
      end

      test "link_to with an inline block and method" do
        assert_optimized_snapshot('<%= link_to("/posts/1", method: :delete) { "Delete" } %>')
      end

      test "link_to with a splat and a later remote nil" do
        assert_optimized_snapshot('<%= link_to "Home", "/", **attrs, remote: nil %>', { attrs: { remote: true } })
      end

      test "link_to with a splat and a later method" do
        assert_optimized_snapshot('<%= link_to "Home", "/", **attrs, method: false %>', { attrs: { method: :patch } })
        assert_optimized_snapshot('<%= link_to "Home", "/", **attrs, method: :get %>', { attrs: { method: :patch } })
      end

      test "link_to with a splat with string and symbol keys and a later method" do
        attrs = { "method" => :patch, method: :delete }

        assert_optimized_snapshot('<%= link_to "Home", "/", **attrs, "method" => nil %>', { attrs: attrs })
        assert_optimized_snapshot('<%= link_to "Home", "/", **attrs, method: nil %>', { attrs: attrs })
      end

      test "link_to with an array rel and a method local" do
        [:delete, :get, nil].each do |value|
          assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", rel: ["a&b", "nofollow"], method: value %>', { value: value })
        end
      end

      test "link_to with a rel local containing an array and a method" do
        assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", rel: value, method: :delete %>', { value: ["nofollow", "noopener"] })
        assert_optimized_snapshot('<%= link_to "Delete", "/posts/1", rel: value, method: :get, class: "btn" %>', { value: "x" })
      end

      test "link_to with an interpolated remote" do
        assert_optimized_snapshot('<%= link_to "Show", "/posts/1", remote: "#{values.shift}" %><%= values.size %>', { values: [1, 2] })
      end

      test "link_to with a heredoc rel and a method local" do
        assert_optimized_snapshot(<<~ERB, { value: :delete })
          <%= link_to "Delete", "/posts/1", rel: <<~REL, method: value
            noopener
          REL
          %>
        ERB
      end

      test "link_to with an interpolated heredoc method" do
        assert_optimized_snapshot(<<~'ERB', { value: "lete" })
          <%= link_to "Delete", "/posts/1", method: <<~METHOD
            de#{value}
          METHOD
          %>
        ERB
      end

      test "link_to with multiple statements in remote" do
        ["true", "false", "nil"].each do |result|
          assert_optimized_snapshot("<%= link_to \"Show\", \"/posts/1\", remote: (values.shift; #{result}) %><%= values.size %>", { values: [1, 2] })
        end
      end

      test "link_to with multiple statements in method" do
        [":delete", ":get", "nil"].each do |result|
          assert_optimized_snapshot("<%= link_to \"Delete\", \"/posts/1\", method: (values.shift; #{result}) %><%= values.size %>", { values: [1, 2] })
        end
      end

      test "link_to with method and data-method" do
        assert_optimized_snapshot('<%= link_to "Open", "/posts/1", method: :get, "data-method" => :delete %>')
        assert_optimized_snapshot('<%= link_to "Open", "/posts/1", "data-method": "put", method: value %>', { value: :delete })
      end

      test "link_to with remote and data-remote" do
        assert_optimized_snapshot('<%= link_to "Open", "/posts/1", remote: true, "data-remote" => false %>')
        assert_optimized_snapshot('<%= link_to "Open", "/posts/1", "data-remote": "x", remote: value %>', { value: true })
      end
    end
  end
end
