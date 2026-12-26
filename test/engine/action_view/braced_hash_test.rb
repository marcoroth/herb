# frozen_string_literal: true

require_relative "action_view_test_helper"

module Engine
  module ActionView
    class BracedHashTest < Minitest::Spec
      include ActionViewTestHelper

      test "content_tag with a static inline block" do
        assert_optimized_snapshot(<<~ERB)
          <%= content_tag(:div, { class: "box" }) { "Content" } %>
        ERB
      end

      test "content_tag with a dynamic inline block" do
        assert_optimized_snapshot(<<~ERB, { name: "One" })
          <%= content_tag(:div, { class: "box" }) { name } %>
        ERB
      end

      test "content_tag with an ERB block" do
        assert_optimized_snapshot('<%= content_tag(:div, { class: "box" }) do %>Content<% end %>')
      end

      test "content_tag with string keys and nested data" do
        assert_optimized_snapshot(<<~ERB)
          <%= content_tag(:div, { "class" => "box", data: { id: 1 } }) { "Content" } %>
        ERB
      end

      test "content_tag with a splat in the hash" do
        assert_optimized_snapshot(<<~ERB, { options: { id: "one" } })
          <%= content_tag(:div, { **options, class: "box" }) { "Content" } %>
        ERB
      end

      test "content_tag with an empty hash" do
        assert_optimized_snapshot(<<~ERB)
          <%= content_tag(:div, {}) { "Content" } %>
        ERB
      end

      test "content_tag with content before the hash" do
        assert_optimized_snapshot(<<~ERB)
          <%= content_tag(:div, "Content", { class: "box" }) %>
        ERB
      end

      test "content_tag with nil content, a hash and a block" do
        assert_optimized_snapshot(<<~ERB)
          <%= content_tag(:div, nil, { class: "box" }) { "Content" } %>
        ERB
      end

      test "content_tag with a hash and no block" do
        assert_optimized_snapshot(<<~ERB)
          <%= content_tag(:div, { class: "box" }) %>
        ERB
      end

      test "content_tag with a hash before the escape argument" do
        assert_optimized_snapshot(<<~ERB)
          <%= content_tag(:div, "Content", { class: "box" }, false) %>
        ERB
      end

      test "content_tag with a hash and a block argument" do
        assert_optimized_snapshot(<<~ERB)
          <%= content_tag(:div, { class: "box" }, &-> { "Content" }) %>
        ERB
      end

      test "content_tag with ignored dynamic content and a block" do
        assert_optimized_snapshot(<<~ERB, { name: "One" })
          <%= content_tag(:div, name) { "Content" } %>
        ERB
      end

      test "tag with a hash as content" do
        assert_optimized_snapshot(<<~ERB)
          <%= tag.div({ class: "box" }) %>
        ERB
      end

      test "tag with a hash and an inline block" do
        assert_optimized_snapshot(<<~ERB)
          <%= tag.div({ class: "box" }) { "Content" } %>
        ERB
      end

      test "tag with a hash and an ERB block" do
        assert_optimized_snapshot('<%= tag.div({ class: "box" }) do %>Content<% end %>', evaluate: false)
      end

      test "turbo_frame_tag with a hash as an id" do
        assert_optimized_snapshot(<<~ERB)
          <%= turbo_frame_tag("frame", { class: "box" }) %>
        ERB
      end

      test "image_tag" do
        assert_optimized_snapshot(<<~ERB)
          <%= image_tag("/icon.png", { alt: "Icon", skip_pipeline: true }) %>
        ERB
      end

      # TODO: Attribute ordering (src after options vs before)
      test "javascript_include_tag" do
        assert_optimized_mismatch_snapshot(<<~ERB)
          <%= javascript_include_tag("/app.js", { type: "module" }) %>
        ERB
      end

      test "javascript_include_tag with a path option" do
        assert_optimized_snapshot(<<~ERB)
          <%= javascript_include_tag("/app", { extname: false }) %>
        ERB
      end

      test "javascript_include_tag with multiple sources" do
        assert_optimized_snapshot(<<~ERB)
          <%= javascript_include_tag("/one.js", "/two.js", { type: "module" }) %>
        ERB
      end

      test "stylesheet_link_tag" do
        assert_optimized_snapshot(<<~ERB)
          <%= stylesheet_link_tag("/app.css", { media: "print" }) %>
        ERB
      end

      test "stylesheet_link_tag with multiple sources" do
        assert_optimized_snapshot(<<~ERB)
          <%= stylesheet_link_tag("/one.css", "/two.css", { media: "print" }) %>
        ERB
      end

      test "javascript_tag with a static inline block" do
        assert_optimized_snapshot(<<~ERB)
          <%= javascript_tag({ type: "module" }) { "run()" } %>
        ERB
      end

      test "javascript_tag with a dynamic inline block" do
        assert_optimized_snapshot(<<~ERB, { code: "run()" })
          <%= javascript_tag({ type: "module" }) { code } %>
        ERB
      end

      test "javascript_tag with an ERB block" do
        assert_optimized_snapshot('<%= javascript_tag({ type: "module" }) do %>run()<% end %>')
      end

      test "link_to with an inline block" do
        assert_optimized_snapshot(<<~ERB)
          <%= link_to("/about", { class: "box" }) { "About" } %>
        ERB
      end
    end
  end
end
