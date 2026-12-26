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

      test "link_to with a block and options in a variable" do
        assert_optimized_snapshot('<%= link_to "/", options do %>Home<% end %>', { options: { class: "nav" } })
      end

      test "button_to with a splat" do
        assert_optimized_snapshot('<%= button_to "Delete", "/posts/1", **attrs %>', { attrs: { class: "btn", form: { id: "delete" } } })
      end

      test "link_to with options in a variable" do
        assert_optimized_snapshot('<%= link_to "Home", "/", options %>', { options: { class: "nav", data: { turbo: false } } })
      end

      test "link_to with a URL and options in variables" do
        assert_optimized_snapshot('<%= link_to "Home", url, options %>', { url: "/home", options: { class: "nav" } })
      end

      test "link_to with a method in an options variable" do
        assert_optimized_snapshot('<%= link_to "Delete", "/", options %>', { options: { method: :delete, rel: "external" } })
      end

      test "link_to with remote in an options variable" do
        assert_optimized_snapshot('<%= link_to "Load", "/", options %>', { options: { remote: true } })
      end

      test "link_to with an href in an options variable" do
        assert_optimized_snapshot('<%= link_to "Home", "/", options %>', { options: { href: "/other" } })
      end

      test "link_to with a nil options variable" do
        assert_optimized_snapshot('<%= link_to "Home", "/", options %>', { options: nil })
      end

      test "link_to with a false options variable" do
        assert_optimized_snapshot('<%= link_to "Home", "/", options %>', { options: false })
      end

      test "link_to with options from a ternary" do
        assert_optimized_snapshot('<%= link_to "Home", "/", active ? { class: "active" } : nil %>', { active: true })
      end

      test "link_to with a method in an options variable and a block" do
        assert_optimized_snapshot('<%= link_to "/", options do %>Delete<% end %>', { options: { method: :delete } })
      end

      test "link_to with a nil options variable and a block" do
        assert_optimized_snapshot('<%= link_to "/", options do %>Home<% end %>', { options: nil })
      end

      test "link_to with a block ignores a third argument" do
        assert_optimized_snapshot('<%= link_to("/", options, { id: "ignored" }) do %>Home<% end %>', { options: { class: "nav" } })
      end

      test "link_to with an inline block ignores a third argument" do
        assert_optimized_snapshot('<%= link_to("/", options, { id: "ignored" }) { "Home" } %>', { options: { class: "nav" } })
      end

      test "link_to with only an argument splat" do
        assert_optimized_snapshot("<%= link_to(*args) %>", { args: ["Home", "/", { class: "nav" }] })
      end

      test "link_to with a trailing argument splat" do
        assert_optimized_snapshot('<%= link_to "Home", "/", *rest %>', { rest: [{ class: "nav" }] })
      end

      test "link_to with a block argument" do
        assert_optimized_snapshot('<%= link_to("/", &block) %>', { block: BlockArgument.new("Home") })
      end

      test "link_to with options and a block argument" do
        assert_optimized_snapshot('<%= link_to("/", options, &block) %>', { options: { class: "nav" }, block: BlockArgument.new("Home") })
      end

      test "link_to with an argument splat and an inline block" do
        assert_optimized_snapshot('<%= link_to(*args) { "Home" } %>', { args: ["/", { class: "nav" }] })
      end
    end
  end
end
