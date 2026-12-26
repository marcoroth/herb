# frozen_string_literal: true

require_relative "action_view_test_helper"

module Engine
  module ActionView
    class AdjacentStringsTest < Minitest::Spec
      include ActionViewTestHelper

      test "static string before an interpolated string" do
        assert_optimized_snapshot(<<~'ERB', { size: 1 })
          <%= tag.div "Content", class: "box " "size-#{size}" %>
        ERB
      end

      test "interpolated string before a static string" do
        assert_optimized_snapshot(<<~'ERB', { size: 1 })
          <%= tag.div "Content", class: "size-#{size}" " box" %>
        ERB
      end

      test "two interpolated strings" do
        assert_optimized_snapshot(<<~'ERB', { size: 1, color: "red" })
          <%= tag.div "Content", class: "size-#{size}" " color-#{color}" %>
        ERB
      end

      test "static, interpolated and single quoted strings" do
        assert_optimized_snapshot(<<~'ERB', { size: 1 })
          <%= tag.div "Content", title: "a" "b" "c#{size}" 'd#{size}' %>
        ERB
      end

      test "only static strings" do
        assert_optimized_snapshot(<<~ERB)
          <%= tag.div "Content", class: "box " "large" %>
        ERB
      end

      test "strings on separate lines" do
        assert_optimized_snapshot(<<~'ERB', { size: 1 })
          <%= tag.div "Content",
                class: "box " \
                       "size-#{size}" %>
        ERB
      end

      test "nested data value" do
        assert_optimized_snapshot(<<~'ERB', { size: 1 })
          <%= tag.div "Content", data: { id: "item-" "#{size}" } %>
        ERB
      end

      test "option in link_to" do
        assert_optimized_snapshot(<<~'ERB', { size: 1 })
          <%= link_to "About", "/about", class: "box " "size-#{size}" %>
        ERB
      end

      test "option in image_tag" do
        assert_optimized_snapshot(<<~'ERB', { size: 1 })
          <%= image_tag "/icon.png", alt: "Icon " "size-#{size}" %>
        ERB
      end

      test "static turbo_frame_tag id" do
        assert_optimized_snapshot(<<~ERB)
          <%= turbo_frame_tag "frame-" "one" %>
        ERB
      end

      test "interpolated turbo_frame_tag id" do
        assert_optimized_snapshot(<<~'ERB', { size: 1 })
          <%= turbo_frame_tag "frame-" "#{size}", src: "/frames/" "#{size}" %>
        ERB
      end

      test "single interpolated turbo_frame_tag id" do
        assert_optimized_snapshot(<<~'ERB', { size: 1 })
          <%= turbo_frame_tag "frame-#{size}" %>
        ERB
      end

      test "turbo_frame_tag id with an ERB block" do
        assert_optimized_snapshot('<%= turbo_frame_tag "frame-" "one" do %>Content<% end %>')
      end
    end
  end
end
