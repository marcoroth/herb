# frozen_string_literal: true

require_relative "../../../test_helper"

module Analyze::ActionView::TagHelper
  class AttributeInterpolationTest < Minitest::Spec
    include SnapshotUtils

    test "tag.div with only interpolated adjacent strings" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= tag.div role: "#{b}" "#{c}" %>
      HTML
    end

    test "tag.div with only an empty interpolation" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= tag.div role: "#{}" %>
      HTML
    end

    test "tag.div with an embedded class variable and global variable" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= tag.div role: "a#@@b#$c" %>
      HTML
    end

    test "tag.div with an interpolated string next to a string literal in a data hash" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= tag.div data: { controller: "a" "b#{c}" } %>
      HTML
    end

    test "tag.div with an embedded variable in a data hash" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= tag.div data: { controller: "a#@b" } %>
      HTML
    end

    test "tag.div with an empty interpolation in a data hash" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= tag.div data: { controller: "a#{}" } %>
      HTML
    end

    test "tag.attributes with an interpolated string between string literals" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <div <%= tag.attributes(role: "a" "#{b}" "c") %>></div>
      HTML
    end

    test "tag.attributes with only interpolated adjacent strings" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <div <%= tag.attributes(role: "#{b}" "#{c}") %>></div>
      HTML
    end

    test "tag.attributes with an embedded variable" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <div <%= tag.attributes(role: "a#@b") %>></div>
      HTML
    end

    test "tag.attributes with an empty interpolation" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <div <%= tag.attributes(role: "a#{}") %>></div>
      HTML
    end
  end
end
