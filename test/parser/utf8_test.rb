# frozen_string_literal: true

require "json"
require_relative "../test_helper"

module Parser
  class UTF8Test < Minitest::Spec
    include SnapshotUtils

    test "opening guillemet" do
      assert_parsed_snapshot(<<~ERB)
        <%= link_to '«', url %>
      ERB
    end

    test "closing guillemet" do
      assert_parsed_snapshot(<<~ERB)
        <%= link_to '»', url %>
      ERB
    end

    test "single opening guillemet" do
      assert_parsed_snapshot(<<~ERB)
        <%= link_to '‹', url %>
      ERB
    end

    test "single closing guillemet" do
      assert_parsed_snapshot(<<~ERB)
        <%= link_to '›', url %>
      ERB
    end

    test "block character in html content" do
      assert_parsed_snapshot(<<~ERB)
        <div>▌</div>
      ERB
    end

    test "emoji in html content" do
      assert_parsed_snapshot(<<~ERB)
        <div>🌿</div>
      ERB
    end

    test "multiple utf8 characters in html content" do
      assert_parsed_snapshot(<<~ERB)
        <div>▌🌿▌</div>
      ERB
    end

    test "mixed ascii and utf8 characters" do
      assert_parsed_snapshot(<<~ERB)
        <div>Hello ▌ World 🌿!</div>
      ERB
    end

    test "issue 327 reproduction case" do
      assert_parsed_snapshot(<<~ERB)
        <div>▌</div>
        <div>🌿</div>
      ERB
    end

    test "multi-byte characters inside an ERB tag do not inflate columns" do
      assert_parsed_snapshot(<<~ERB)
        <%= "grüß" %>X
      ERB
    end

    test "multi-byte characters in an ERB tag do not shift the nodes after it" do
      assert_parsed_snapshot(<<~ERB)
        <% ü %><p>after</p>
      ERB
    end

    test "error messages do not split a multi-byte character at the truncation limit" do
      ["é", "▌", "🌿"].each do |character|
        (1..character.bytesize).each do |available_bytes|
          prefix = "a" * (128 - available_bytes)
          expected = available_bytes == character.bytesize ? "#{prefix}#{character}" : prefix

          assert_equal(
            "Strict locals declaration requires parentheses. Expected `locals: (...)` but got `locals: #{expected}`.",
            strict_locals_error_message("#{prefix}#{character}#{"b" * 20}")
          )
        end
      end
    end

    test "truncated error messages with multi-byte characters can be serialized to JSON" do
      message = strict_locals_error_message("#{"a" * 127}é#{"b" * 20}")

      assert_predicate message, :valid_encoding?
      assert_equal message, JSON.parse(message.to_json)
    end

    test "error messages truncate ASCII values at the limit" do
      assert_equal(
        "Strict locals declaration requires parentheses. Expected `locals: (...)` but got `locals: #{"a" * 128}`.",
        strict_locals_error_message("a" * 150)
      )
    end

    private

    def strict_locals_error_message(rest)
      Herb.parse("<%# locals: #{rest} %>", strict_locals: true).errors.first.message
    end
  end
end
