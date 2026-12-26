# frozen_string_literal: true

require_relative "../../test_helper"

module Analyze::ActionView
  class BracedHashTest < Minitest::Spec
    include SnapshotUtils

    test "content_tag with a static inline block" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= content_tag(:div, { class: "box" }) { "Content" } %>
      HTML
    end

    test "content_tag with a dynamic inline block" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= content_tag(:div, { class: "box" }) { name } %>
      HTML
    end

    test "content_tag with an ERB block" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= content_tag(:div, { class: "box" }) do %>Content<% end %>
      HTML
    end

    test "content_tag with string keys and nested data" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= content_tag(:div, { "class" => "box", data: { id: 1 } }) { "Content" } %>
      HTML
    end

    test "content_tag with a splat in the hash" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= content_tag(:div, { **options, class: "box" }) { "Content" } %>
      HTML
    end

    test "content_tag with an empty hash" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= content_tag(:div, {}) { "Content" } %>
      HTML
    end

    test "content_tag with content before the hash" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= content_tag(:div, "Content", { class: "box" }) %>
      HTML
    end

    test "content_tag with nil content, a hash and a block" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= content_tag(:div, nil, { class: "box" }) { "Content" } %>
      HTML
    end

    test "content_tag with a hash and no block" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= content_tag(:div, { class: "box" }) %>
      HTML
    end

    test "content_tag with a hash before the escape argument" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= content_tag(:div, "Content", { class: "box" }, false) %>
      HTML
    end

    test "content_tag with a hash and a block argument" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= content_tag(:div, { class: "box" }, &-> { "Content" }) %>
      HTML
    end

    test "content_tag with ignored dynamic content and a block" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= content_tag(:div, name) { "Content" } %>
      HTML
    end

    test "tag with a hash as content" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= tag.div({ class: "box" }) %>
      HTML
    end

    test "tag with a hash and an inline block" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= tag.div({ class: "box" }) { "Content" } %>
      HTML
    end

    test "tag with a hash and an ERB block" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= tag.div({ class: "box" }) do %>Content<% end %>
      HTML
    end

    test "turbo_frame_tag with a hash as an id" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= turbo_frame_tag("frame", { class: "box" }) %>
      HTML
    end

    test "image_tag" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= image_tag("/icon.png", { alt: "Icon", skip_pipeline: true }) %>
      HTML
    end

    test "javascript_include_tag" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag("/app.js", { type: "module" }) %>
      HTML
    end

    test "javascript_include_tag with a path option" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag("/app", { extname: false }) %>
      HTML
    end

    test "javascript_include_tag with multiple sources" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag("/one.js", "/two.js", { type: "module" }) %>
      HTML
    end

    test "stylesheet_link_tag" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag("/app.css", { media: "print" }) %>
      HTML
    end

    test "stylesheet_link_tag with multiple sources" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag("/one.css", "/two.css", { media: "print" }) %>
      HTML
    end

    test "javascript_tag with a static inline block" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_tag({ type: "module" }) { "run()" } %>
      HTML
    end

    test "javascript_tag with a dynamic inline block" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_tag({ type: "module" }) { code } %>
      HTML
    end

    test "javascript_tag with an ERB block" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_tag({ type: "module" }) do %>run()<% end %>
      HTML
    end

    test "link_to with an inline block" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= link_to("/about", { class: "box" }) { "About" } %>
      HTML
    end
  end
end
