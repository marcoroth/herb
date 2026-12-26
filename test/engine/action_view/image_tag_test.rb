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

      test "image_tag with a quote and literal interpolation syntax in adjacent string literals" do
        assert_optimized_snapshot(%q(<%= image_tag 'a"' '#{1+1}.png' %>))
      end

      test "image_tag with a method call on a heredoc source" do
        assert_optimized_snapshot("<%= image_tag <<~TEXT.strip, alt: \"x\"\n  hello\nTEXT\n%>")
      end

      test "image_tag with a method call on a heredoc value" do
        assert_optimized_snapshot("<%= image_tag \"a.png\", alt: <<~TEXT.strip\n  hello\nTEXT\n%>")
      end
    end
  end
end
