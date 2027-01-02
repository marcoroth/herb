# frozen_string_literal: true

require_relative "action_view_test_helper"

module Engine
  module ActionView
    class AttributeValuesTest < Minitest::Spec
      include ActionViewTestHelper

      class SafeJSON
        def to_json(*)
          '{"a":"b &amp; c"}'.html_safe
        end
      end

      class SafeString
        def to_s
          'a" onload="b &amp; c'.html_safe
        end
      end

      VALUES = {
        "an array" => ["a", "b"],
        "an array with characters to escape" => ["a & b", "<c>", '"d"', "it's"],
        "an array with nil and blank strings" => ["a", nil, "", "b"],
        "an array with a non-breaking space" => ["a", "\u00a0"],
        "an array of non-breaking spaces" => ["\u00a0"],
        "an array with duplicates" => ["a", "a b"],
        "a nested array" => [["a", ["b"]], "c"],
        "an array with a hash" => ["a", { b: true, c: false }],
        "an array of numbers and symbols" => [1, :a],
        "an empty array" => [],
        "a hash" => { a: true, b: false },
        "a hash with a false key" => { false => true, a: true },
        "a hash with only a false key" => { false => true },
        "an array with an html_safe string" => ["a &amp; b".html_safe, '"c"'.html_safe, "it's".html_safe, "d & e"],
        "an html_safe string" => 'a &amp; "b" &copy;'.html_safe,
        "an object with an html_safe to_s" => SafeString.new,
        "an array with an object with an html_safe to_s" => [SafeString.new, "d & e"],
        "a regular expression" => /a"b/,
        "a string" => "a & b",
        "an empty string" => "",
        "a symbol" => :a,
        "a number" => 1,
        "true" => true,
        "false" => false,
        "nil" => nil,
      }.freeze

      TEMPLATES = {
        "tag.div title" => "<%= tag.div title: value %>",
        "tag.div class" => "<%= tag.div class: value %>",
        "tag.div dasherized data key" => '<%= tag.div "data-x": value %>',
        "tag.div dasherized aria key" => '<%= tag.div "aria-x": value %>',
        "tag.div data hash" => "<%= tag.div data: { x: value } %>",
        "tag.div aria hash" => "<%= tag.div aria: { x: value } %>",
        "content_tag title" => '<%= content_tag :div, "Content", title: value %>',
        "link_to rel" => '<%= link_to "D", "/d", rel: value %>',
        "image_tag alt" => '<%= image_tag "/image.png", alt: value %>',
      }.freeze

      test "tag.div title from an array local" do
        assert_optimized_snapshot("<%= tag.div title: value %>", { value: ["a", "b"] })
      end

      test "tag.div class from an array local" do
        assert_optimized_snapshot("<%= tag.div class: value %>", { value: ["a", "b"] })
      end

      test "tag.div data hash from an array local" do
        assert_optimized_snapshot("<%= tag.div data: { x: value } %>", { value: ["a", "b"] })
      end

      test "tag.div aria hash from an array local" do
        assert_optimized_snapshot("<%= tag.div aria: { labelledby: value } %>", { value: ["a", "b"] })
      end

      test "tag.div aria hash from an empty array local" do
        assert_optimized_snapshot("<%= tag.div aria: { labelledby: value } %>", { value: [] })
      end

      test "link_to rel from an array local" do
        assert_optimized_snapshot('<%= link_to "D", "/d", rel: value %>', { value: ["a", "b"] })
      end

      test "tag.div title from an array literal" do
        assert_optimized_snapshot("<%= tag.div title: [value, 'b'] %>", { value: "a" })
      end

      test "tag.div title with a custom attrfunc" do
        assert_compiled_snapshot("<%= tag.div title: value %>", escape: false, attrfunc: "CustomEscape.attribute", visitors: [Herb::Engine::OptimizeVisitor.new])
      end

      TEMPLATES.each do |template_name, template|
        VALUES.each do |value_name, value|
          test "#{template_name} with #{value_name}" do
            assert_optimized_output_match(template, { value: value })
          end
        end
      end

      test "tag.div data hash from an object with an html_safe to_json" do
        assert_optimized_output_match("<%= tag.div data: { x: value } %>", { value: SafeJSON.new })
      end

      test "quotes in html_safe values are encoded before a custom output buffer" do
        assert_equal "{&quot;a&quot;:&quot;b &amp; c&quot;}", ::Herb::Engine.nested_attribute_value(SafeJSON.new)
        assert_equal "a&quot; onload=&quot;b &amp; c", ::Herb::Engine.tag_attribute_value(SafeString.new)
        assert_equal "a&quot; onload=&quot;b &amp; c", ::Herb::Engine.class_attribute_value(SafeString.new)
        assert_equal "a&quot; onload=&quot;b &amp; c", ::Herb::Engine.aria_attribute_value(SafeString.new)
      end

      test "plain HTML attribute from an array local uses to_s" do
        engine = Herb::Engine.new('<div title="<%= value %>"></div>', escape: false, visitors: [Herb::Engine::OptimizeVisitor.new])

        assert_equal '<div title="[&quot;a&quot;, &quot;b&quot;]"></div>', action_view_eval(engine.src, { value: ["a", "b"] })
      end

      test "tag.div class from an array literal is escaped once" do
        assert_optimized_output_match('<%= tag.div class: [value, "d"] %>', { value: "a & b" })
        assert_optimized_output_match('<%= tag.div class: [value, "d"] %>', { value: "a &amp; b".html_safe })
      end

      test "plain HTML attribute from an html_safe local is escaped" do
        engine = Herb::Engine.new('<div title="<%= value %>"></div>', escape: false, visitors: [Herb::Engine::OptimizeVisitor.new])

        assert_equal '<div title="a&quot; onload=&quot;b"></div>', action_view_eval(engine.src, { value: 'a" onload="b'.html_safe })
      end

      test "html_safe array items with escape: true" do
        engine = Herb::Engine.new("<%= tag.div title: value %>", escape: true, visitors: [Herb::Engine::OptimizeVisitor.new])

        assert_equal '<div title="a &amp; b c &amp; d"></div>', action_view_eval(engine.src, { value: ["a &amp; b".html_safe, "c & d"] })
      end

      test "html_safe array items are kept and the others are escaped" do
        value = ::Herb::Engine.tag_attribute_value(["a &amp; b".html_safe, '"c"'.html_safe, "d & e"])

        assert_equal "a &amp; b &quot;c&quot; d &amp; e", value
        assert_predicate value, :html_safe?
      end
    end
  end
end
