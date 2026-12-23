# frozen_string_literal: true

require_relative "../../../test_helper"

module Analyze::ActionView::TagHelper
  class AttributeSeparatorTest < Minitest::Spec
    include SnapshotUtils

    test "tag.div with an interpolated attribute value" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= tag.div role: "a#{b}" %>
      HTML
    end

    test "tag.div with an interpolated attribute value and a hash rocket" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= tag.div :role => "a#{b}" %>
      HTML
    end

    test "tag.div with an adjacent-string attribute value" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= tag.div role: "a" "b" %>
      HTML
    end

    test "tag.div with an adjacent-string attribute value and a hash rocket" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= tag.div :role => "a" "b" %>
      HTML
    end

    test "tag.div with an interpolated value in a data hash" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= tag.div data: { controller: "a#{b}" } %>
      HTML
    end

    test "tag.attributes with an interpolated attribute value" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <div <%= tag.attributes(role: "a#{b}") %>></div>
      HTML
    end

    test "tag.attributes with an interpolated attribute value and a hash rocket" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <div <%= tag.attributes(:role => "a#{b}") %>></div>
      HTML
    end

    test "tag.attributes with an adjacent-string attribute value" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <div <%= tag.attributes(role: "a" "b") %>></div>
      HTML
    end

    test "tag.attributes with an adjacent-string attribute value and a hash rocket" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <div <%= tag.attributes(:role => "a" "b") %>></div>
      HTML
    end
  end
end
