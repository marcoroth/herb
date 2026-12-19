# frozen_string_literal: true

require_relative "action_view_test_helper"

module Engine
  module ActionView
    class ImageTagTest < Minitest::Spec
      include ActionViewTestHelper

      test "image_tag with string source" do
        assert_optimized_snapshot('<%= image_tag "icon.png" %>')
      end

      test "image_tag with alt attribute" do
        assert_optimized_snapshot('<%= image_tag "icon.png", alt: "Icon" %>')
      end

      test "image_tag with multiple attributes" do
        assert_optimized_snapshot('<%= image_tag "photo.jpg", alt: "Photo", class: "avatar" %>')
      end

      test "image_tag with URL source" do
        assert_optimized_snapshot('<%= image_tag "http://example.com/icon.png" %>')
      end

      test "image_tag with protocol-relative URL" do
        assert_optimized_snapshot('<%= image_tag "//cdn.example.com/icon.png" %>')
      end

      test "image_tag with ruby expression source" do
        assert_optimized_snapshot(
          "<%= image_tag user_avatar %>",
          { user_avatar: "http://example.com/avatar.png" }
        )
      end

      test "image_tag with data attributes" do
        assert_optimized_snapshot('<%= image_tag "icon.png", data: { controller: "image" } %>')
      end

      test "image_tag with a splat" do
        assert_optimized_snapshot('<%= image_tag "/logo.png", **attrs %>', { attrs: { alt: "Logo", class: "logo" } })
      end

      test "image_tag with a splat carrying size" do
        assert_optimized_snapshot('<%= image_tag "/logo.png", **attrs %>', { attrs: { size: "30x45", alt: "Logo" } })
      end

      test "image_tag with a splat carrying srcset" do
        assert_optimized_snapshot('<%= image_tag "/logo.png", **attrs %>', { attrs: { srcset: { "/logo-2x.png" => "2x", "/logo-3x.png" => "3x" } } })
      end

      test "image_tag with a splat carrying skip_pipeline" do
        assert_optimized_snapshot('<%= image_tag "logo.png", **attrs %>', { attrs: { skip_pipeline: true, alt: "Logo" } })
      end

      test "image_tag evaluates its source before a splat" do
        assert_optimized_snapshot(
          '<% log = [] %><%= image_tag (log << "source"; "/logo.png"), alt: (log << "alt"; "Logo"), **(log << "splat"; attrs) %><%= log.join(" ") %>',
          { attrs: { alt: "Other" } }
        )
      end
    end
  end
end
