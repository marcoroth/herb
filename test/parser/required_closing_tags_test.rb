# frozen_string_literal: true

require_relative "../test_helper"

module Parser
  class RequiredClosingTagsTest < Minitest::Spec
    include SnapshotUtils

    REQUIRED = {
      "p before summary" => ["<details><p>Text<summary>S</summary></details>", ["p"]],
      "p at the end of a link" => ["<a><p>Text</a>", ["p"]],
      "p at the end of ins" => ["<ins><p>Text</ins>", ["p"]],
      "p at the end of a custom element" => ["<turbo-frame><p>Text</turbo-frame>", ["p"]],
      "dt at the end of dl" => ["<dl><dt>Term</dl>", ["dt"]],
      "dt at the end of a div in dl" => ["<dl><div><dt>Term</div></dl>", ["dt"]],
      "thead at the end of table" => ["<table><thead><tr><th>A</table>", ["thead"]],
      "tr before caption" => ["<table><tr><td>A<caption>B</caption></table>", ["tr"]],
      "rb before rt" => ["<ruby><rb>A<rt>B</ruby>", ["rb"]],
      "empty p before summary" => ["<details><p><summary>S</summary></details>", ["p"]],
    }.freeze

    OPTIONAL = {
      "p before div" => "<p>Text<div></div>",
      "p at the end of div" => "<div><p>Text</div>",
      "p at the end of the template" => "<p>Text",
      "p at the end of li, which ends before the next li" => "<ul><li><p>Text<li>Text</ul>",
      "li in a list in a custom element" => "<my-list><ul><li>Text</ul></my-list>",
      "dt before dd" => "<dl><dt>Term<dd>Text</dl>",
      "dt at the end of an ERB block" => "<% terms.each do |term| %><dt>Term<% end %>",
      "table cells at the end of table" => "<table><tr><td>A</table>",
    }.freeze

    def errors_of(node)
      node.errors + node.compact_child_nodes.flat_map { |child| errors_of(child) }
    end

    REQUIRED.each do |name, (source, tag_names)|
      test "requires the closing tag of #{name}" do
        errors = errors_of(Herb.parse(source).value).grep(Herb::Errors::MissingRequiredClosingTagError)
        result = Herb.parse(source, strict: false)
        reported_names = errors.map { |error| error.opening_tag.value }
        error_locations = errors.map { |error| error.location.to_hash }
        warning_locations = result.warnings.map { |warning| warning.location.to_hash }

        assert_equal tag_names, reported_names
        assert_empty errors_of(result.value)
        assert_equal tag_names, result.warnings.map(&:tag_name)
        assert_equal errors.map(&:message), result.warnings.map(&:message)
        assert_equal error_locations, warning_locations
      end
    end

    OPTIONAL.each do |name, source|
      test "allows omitting the closing tag of #{name}" do
        errors = errors_of(Herb.parse(source).value)
        result = Herb.parse(source, strict: false)

        assert_equal [Herb::Errors::OmittedClosingTagError], errors.map(&:class).uniq
        assert_empty errors_of(result.value)
        assert_empty result.warnings
      end
    end

    test "p before summary" do
      assert_parsed_snapshot("<details><p>Text<summary>S</summary></details>")
    end

    test "strict mode reports an error instead of a warning" do
      result = Herb.parse("<dl><dt>Term</dl>")

      assert_empty result.warnings
      assert_predicate result, :failed?
      assert_equal(
        ["Opening tag `<dt>` at (1:5) doesn't have a matching closing tag `</dt>`, which HTML requires here. Add it at (1:12)."],
        result.errors.map(&:message)
      )
    end

    test "a template with a warning still parses successfully" do
      result = Herb.parse("<dl><dt>Term</dl>", strict: false)

      assert_predicate result, :success?
      assert_equal [Herb::Warnings::MissingRequiredClosingTagWarning], result.warnings.map(&:class)
    end

    test "attribute warnings are reported next to closing tag warnings" do
      result = Herb.parse(%(<dl><dt foo>Term</dl>), strict: false, validate_attributes: true)

      assert_equal [Herb::Warnings::MissingRequiredClosingTagWarning, Herb::Warnings::UnknownAttributeWarning], result.warnings.map(&:class)
    end

    {
      "tag.a" => ["<%= tag.a do %><p>Text<% end %>", ["p"]],
      "content_tag" => ["<%= content_tag :dl do %><dt>Term<% end %>", ["dt"]],
      "link_to" => [%(<%= link_to "/" do %><p>Text<% end %>), ["p"]],
      "turbo_frame_tag" => [%(<%= turbo_frame_tag "posts" do %><p>Text<% end %>), ["p"]],
      "tag.div" => ["<%= tag.div do %><p>Text<% end %>", []],
    }.each do |name, (source, tag_names)|
      test "the element of a #{name} block is the parent of its content" do
        errors = errors_of(Herb.parse(source, action_view_helpers: true).value).grep(Herb::Errors::MissingRequiredClosingTagError)
        result = Herb.parse(source, action_view_helpers: true, strict: false)

        assert_equal(tag_names, errors.map { |error| error.opening_tag.value })
        assert_equal tag_names, result.warnings.map(&:tag_name)
        assert_empty errors_of(result.value)
      end
    end
  end
end
