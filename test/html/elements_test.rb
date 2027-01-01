# frozen_string_literal: true

require_relative "../test_helper"

module HTML
  class ElementsTest < Minitest::Spec
    Elements = Herb::HTML::Elements

    test "find returns the categories and the content of the element" do
      button = Elements.find("button")

      assert_equal "button", button.name
      assert_equal [:flow, :phrasing, :interactive, :listed, :labelable, :submittable, :form_associated, :palpable], button.categories
      assert_equal Elements::ContentModel.new([:phrasing], [], true, false, [:interactive], []), button.content
      assert_equal [], button.content_conditions
    end

    test "docs link to MDN" do
      assert_equal "https://developer.mozilla.org/docs/Web/HTML/Reference/Elements/button", Elements.find("button").docs
      assert_equal "https://developer.mozilla.org/docs/Web/HTML/Reference/Elements/Heading_Elements", Elements.find("h2").docs
      assert_nil Elements.find("blink").docs
    end

    test "find is case insensitive" do
      assert_equal "ul", Elements.find("UL").name
    end

    test "find returns nil for elements HTML doesn't define" do
      assert_nil Elements.find("my-element")
      assert_nil Elements.find("")
    end

    test "content lists categories and elements" do
      assert_equal Elements::ContentModel.new([:script_supporting], ["li"], false, false, [], []), Elements.find("ul").content
      assert_equal Elements::ContentModel.new([], ["source", "track"], false, true, [], ["audio", "video"]), Elements.find("video").content
    end

    test "content depends on the position of the element" do
      assert_equal [
        Elements::ContentCondition.new(["dl"], [], Elements::ContentModel.new([:script_supporting], ["dt", "dd"], false, false, [], [])),
        Elements::ContentCondition.new([], ["option", "optgroup", "select"], Elements::ContentModel.new([], [], false, true, [], []))
      ], Elements.find("div").content_conditions
    end

    test "void elements allow nothing" do
      nothing = Elements::ContentModel.new([], [], false, false, [], [])

      assert_equal [nothing], Elements::VOID_ELEMENTS.map { |name| Elements.find(name).content }.uniq
    end

    test "every element that isn't obsolete describes its content, except for foreign elements and template" do
      unrestricted = Elements::ELEMENTS.values.select { |element| element.content.nil? && !element.deprecated }

      assert_equal ["math", "svg", "template"], unrestricted.map(&:name)
    end

    test "transparent elements are phrasing content without a condition" do
      ["a", "del", "ins", "map"].each do |name|
        element = Elements.find(name)

        assert_equal [true, false], [element.categories.include?(:phrasing), element.conditional_categories.include?(:phrasing)], name
      end

      assert_equal [:interactive], Elements.find("a").conditional_categories
      assert_equal [:flow, :phrasing], Elements.find("area").conditional_categories
    end

    test "conditional categories are part of the categories" do
      assert_equal [:interactive], Elements.find("img").conditional_categories

      additional = Elements::ELEMENTS.values.flat_map { |element| element.conditional_categories - element.categories }

      assert_equal [], additional
    end
  end
end
