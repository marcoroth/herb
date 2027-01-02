# frozen_string_literal: true

require_relative "../test_helper"

require "yaml"

module Parser
  class ValidateAttributesTest < Minitest::Spec
    EXAMPLES = YAML.load_file(File.expand_path("../fixtures/validate_attributes.yml", __dir__)).fetch("examples")

    EXAMPLES.each do |example|
      test example.fetch("name") do
        result = Herb.parse(
          example.fetch("source"),
          validate_attributes: true,
          action_view_helpers: example.fetch("action_view_helpers", false)
        )

        assert_equal(example.fetch("warnings"), result.warnings.map { |warning| serialize(warning) })
      end
    end

    test "attributes are not checked by default" do
      result = Herb.parse(%(<input plceholder="Name">))

      assert_empty result.warnings
      assert_equal false, result.options.validate_attributes
    end

    test "warnings do not make a parse fail" do
      result = Herb.parse(%(<input plceholder="Name">), validate_attributes: true)

      assert_predicate result, :success?
      assert_empty result.errors
      assert_equal true, result.options.validate_attributes
    end

    test "warnings have a class for each type" do
      source = %(<input plceholder="Name" href="/" type="foo">)
      warnings = Herb.parse(source, validate_attributes: true).warnings

      assert_equal [
        Herb::Warnings::UnknownAttributeWarning,
        Herb::Warnings::MisplacedAttributeWarning,
        Herb::Warnings::InvalidAttributeValueWarning
      ], warnings.map(&:class)
    end

    test "warnings keep their location without track_locations" do
      warning = Herb.parse("<input foo>", validate_attributes: true, track_locations: false).warnings.first

      assert_equal({ start: { line: 1, column: 7 }, end: { line: 1, column: 10 } }, warning.location.to_hash)
    end

    test "many warnings are all reported" do
      result = Herb.parse("<input foo>" * 1_000, validate_attributes: true)

      assert_equal 1_000, result.warnings.size
    end

    private

    def serialize(warning)
      start_position = warning.location.start
      end_position = warning.location.end

      warning.to_hash.merge(
        location: "#{start_position.line}:#{start_position.column}-#{end_position.line}:#{end_position.column}"
      ).transform_keys(&:to_s)
    end
  end
end
