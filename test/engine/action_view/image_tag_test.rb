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

      test "image_tag with an interpolated width" do
        assert_optimized_mismatch_snapshot('<%= image_tag "/icon.png", size: "#{width}x32" %>', { width: 16 })
      end

      test "image_tag with an interpolated height" do
        assert_optimized_mismatch_snapshot('<%= image_tag "/icon.png", size: "32x#{height}" %>', { height: 16 })
      end

      test "image_tag with an interpolated width and height" do
        assert_optimized_mismatch_snapshot('<%= image_tag "/icon.png", size: "#{width}x#{height}" %>', { width: 16, height: 32 })
      end

      test "image_tag with an interpolated size" do
        assert_optimized_mismatch_snapshot('<%= image_tag "/icon.png", size: "#{size}" %>', { size: "16x32" })
      end

      test "image_tag with an interpolation after a digit" do
        assert_optimized_mismatch_snapshot('<%= image_tag "/icon.png", size: "1#{digit}x32" %>', { digit: 6 })
      end

      test "image_tag with a ternary size" do
        assert_optimized_mismatch_snapshot('<%= image_tag "/icon.png", size: large ? "32x32" : "16x16" %>', { large: true })
      end

      test "image_tag with an operator in the size" do
        assert_optimized_mismatch_snapshot('<%= image_tag "/icon.png", size: width + "x32" %>', { width: "16" })
      end

      test "image_tag with an interpolated size in a braced hash" do
        assert_optimized_mismatch_snapshot('<%= image_tag "/icon.png", { size: "#{width}x32" } %>', { width: 16 })
      end

      test "image_tag with an interpolated heredoc size" do
        assert_optimized_snapshot(<<~'ERB', { width: 16 })
          <%= image_tag "/icon.png", size: <<~SIZE.chomp
            #{width}x32
          SIZE
          %>
        ERB
      end

      test "image_tag with a heredoc nested in the size" do
        assert_optimized_snapshot(<<~ERB, { width: 16 })
          <%= image_tag "/icon.png", size: format(<<~SIZE.chomp, width)
            %dx32
          SIZE
          %>
        ERB
      end

      test "image_tag with a hash rocket skip_pipeline" do
        assert_optimized_snapshot('<%= image_tag "icon.png", :skip_pipeline => true %>')
      end

      test "image_tag with a string key skip_pipeline" do
        assert_optimized_snapshot('<%= image_tag "icon.png", "skip_pipeline" => true %>')
      end

      test "image_tag with a shorthand skip_pipeline" do
        assert_optimized_snapshot('<%= image_tag "icon.png", skip_pipeline: %>', { skip_pipeline: true })
      end

      test "image_tag with a braced skip_pipeline" do
        assert_optimized_snapshot('<%= image_tag "icon.png", { skip_pipeline: true } %>')
      end
    end
  end
end
