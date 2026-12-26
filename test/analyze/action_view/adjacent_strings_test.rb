# frozen_string_literal: true

require_relative "../../test_helper"

module Analyze::ActionView
  class AdjacentStringsTest < Minitest::Spec
    include SnapshotUtils

    test "static string before an interpolated string" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= tag.div "Content", class: "box " "size-#{size}" %>
      HTML
    end

    test "interpolated string before a static string" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= tag.div "Content", class: "size-#{size}" " box" %>
      HTML
    end

    test "two interpolated strings" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= tag.div "Content", class: "size-#{size}" " color-#{color}" %>
      HTML
    end

    test "static, interpolated and single quoted strings" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= tag.div "Content", title: "a" "b" "c#{size}" 'd#{size}' %>
      HTML
    end

    test "only static strings" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= tag.div "Content", class: "box " "large" %>
      HTML
    end

    test "strings on separate lines" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= tag.div "Content",
              class: "box " \
                     "size-#{size}" %>
      HTML
    end

    test "nested data value" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= tag.div "Content", data: { id: "item-" "#{size}" } %>
      HTML
    end

    test "option in link_to" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= link_to "About", "/about", class: "box " "size-#{size}" %>
      HTML
    end

    test "option in image_tag" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= image_tag "/icon.png", alt: "Icon " "size-#{size}" %>
      HTML
    end

    test "static turbo_frame_tag id" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= turbo_frame_tag "frame-" "one" %>
      HTML
    end

    test "interpolated turbo_frame_tag id" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= turbo_frame_tag "frame-" "#{size}", src: "/frames/" "#{size}" %>
      HTML
    end

    test "single interpolated turbo_frame_tag id" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= turbo_frame_tag "frame-#{size}" %>
      HTML
    end

    test "turbo_frame_tag id with an ERB block" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= turbo_frame_tag "frame-" "one" do %>Content<% end %>
      HTML
    end
  end
end
