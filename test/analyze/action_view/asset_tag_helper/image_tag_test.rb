# frozen_string_literal: true

require_relative "../../../test_helper"

module Analyze::ActionView::AssetTagHelper
  class ImageTagTest < Minitest::Spec
    include SnapshotUtils

    test "image_tag" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= image_tag "example.jpg" %>
      HTML
    end

    test "image_tag with alt" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= image_tag "example.jpg", alt: "Example" %>
      HTML
    end

    test "image_tag with asset_path" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= image_tag asset_path("example.jpg") %>
      HTML
    end

    test "image_tag with asset_url" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= image_tag asset_url("example.jpg") %>
      HTML
    end

    test "image_tag with data attributes" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= image_tag "example.jpg", data: { controller: "example", user_id: 123 } %>
      HTML
    end

    test "image_tag with string source and attributes" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= image_tag "logo.png", alt: "Logo", class: "brand" %>
      HTML
    end

    test "image_tag with skip_pipeline" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= image_tag "icon.png", skip_pipeline: true %>
      HTML
    end

    test "image_tag with static size WxH" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= image_tag "icon.png", size: "32x32" %>
      HTML
    end

    test "image_tag with static size N" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= image_tag "icon.png", size: "32" %>
      HTML
    end

    test "image_tag with dynamic size" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= image_tag "icon.png", size: some_var %>
      HTML
    end

    test "image_tag with size and other attributes" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= image_tag "icon.png", size: "32x32", alt: "Icon", class: "avatar" %>
      HTML
    end

    test "image_tag with a splat" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= image_tag "logo.png", **attrs %>
      HTML
    end

    test "image_tag with static size and a long width" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= image_tag "icon.png", size: "1234567890123456789012345678901234567890x1" %>
      HTML
    end

    test "image_tag with static size and a long height" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= image_tag "icon.png", size: "1x1234567890123456789012345678901234567890" %>
      HTML
    end

    test "image_tag with static size and a long single dimension" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= image_tag "icon.png", size: "1234567890123456789012345678901234567890" %>
      HTML
    end

    test "image_tag with an interpolated width" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= image_tag "icon.png", size: "#{width}x32" %>
      HTML
    end

    test "image_tag with an interpolated height" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= image_tag "icon.png", size: "32x#{height}" %>
      HTML
    end

    test "image_tag with an interpolated width and height" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= image_tag "icon.png", size: "#{width}x#{height}" %>
      HTML
    end

    test "image_tag with an interpolated size" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= image_tag "icon.png", size: "#{size}" %>
      HTML
    end

    test "image_tag with an interpolation after a digit" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= image_tag "icon.png", size: "1#{digit}x32" %>
      HTML
    end

    test "image_tag with a ternary size" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= image_tag "icon.png", size: large ? "32x32" : "16x16" %>
      HTML
    end

    test "image_tag with an operator in the size" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= image_tag "icon.png", size: width + "x32" %>
      HTML
    end

    test "image_tag with a method call size" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= image_tag "icon.png", size: icon.size %>
      HTML
    end

    test "image_tag with a ternary size in a braced hash" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= image_tag "icon.png", { size: large ? "32x32" : "16x16" } %>
      HTML
    end

    test "image_tag with an interpolated size in a braced hash" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= image_tag "icon.png", { size: "#{width}x32" } %>
      HTML
    end

    test "image_tag with an interpolated heredoc size" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= image_tag "icon.png", size: <<~SIZE
          #{width}x32
        SIZE
        %>
      HTML
    end

    test "image_tag with a heredoc nested in the size" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= image_tag "icon.png", size: format(<<~SIZE.chomp, width)
          %dx32
        SIZE
        %>
      HTML
    end

    test "image_tag with a hash rocket skip_pipeline" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= image_tag "icon.png", :skip_pipeline => true %>
      HTML
    end

    test "image_tag with a string key skip_pipeline" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= image_tag "icon.png", "skip_pipeline" => true %>
      HTML
    end

    test "image_tag with a shorthand skip_pipeline" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= image_tag "icon.png", skip_pipeline: %>
      HTML
    end

    test "image_tag with a braced skip_pipeline" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= image_tag "icon.png", { skip_pipeline: true } %>
      HTML
    end
  end
end
