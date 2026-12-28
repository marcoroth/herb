# frozen_string_literal: true

require_relative "../test_helper"

module Parser
  class ParserTest < Minitest::Spec
    include SnapshotUtils

    test "nil" do
      assert_parsed_snapshot(nil)
    end

    test "empty file" do
      assert_parsed_snapshot("")
    end

    test "parse releases the GVL and leaves its input mutable" do
      source = "<div><%= value %></div>\n" * 10_000
      parser = Thread.new { Herb.parse(source, track_locations: false) }
      observed_without_gvl = false

      while parser.alive?
        observed_without_gvl ||= parser.status == "sleep"
        Thread.pass
      end

      parser.value
      assert observed_without_gvl

      source << "<p>still mutable</p>"
      assert_predicate source, :valid_encoding?
    end

    test "parse allows concurrent parses of the same mutable source" do
      source = "<div><%= value %></div>\n" * 10_000

      expected = Herb.parse(source, track_locations: false).value.children.size
      results = Array.new(4) { Thread.new { Herb.parse(source, track_locations: false) } }.map(&:value)

      assert_equal [expected], results.map { |result| result.value.children.size }.uniq
      refute(results.any?(&:failed?))
    end

    test "parse is unaffected by mutating the source from another thread" do
      source = "<div><%= value %></div>\n" * 10_000
      expected = Herb.parse(source, track_locations: false).value.children.size

      parser = Thread.new { Herb.parse(source, track_locations: false) }
      Thread.pass while parser.status != "sleep"
      source << "<p>appended mid-parse</p>"

      assert_equal expected, parser.value.value.children.size
    end

    test "deeply nested Ruby reports a stack error on the stack of a thread" do
      source = "<%= #{"(" * 2000}1#{")" * 2000} %>"
      error = Thread.new { Herb.parse(source) }.value.errors.first

      assert_equal(
        [Herb::Errors::RubyParseError, "stack_exhausted", "stack", "stack level too deep"],
        [error.class, error.diagnostic_id, error.level, error.error_message]
      )
    end

    test "deeply nested Ruby reports a stack error on the stack of a fiber" do
      source = "<%= #{"(" * 2000}1#{")" * 2000} %>"
      error = Fiber.new { Herb.parse(source) }.resume.errors.first

      assert_equal(
        [Herb::Errors::RubyParseError, "stack_exhausted", "stack", "stack level too deep"],
        [error.class, error.diagnostic_id, error.level, error.error_message]
      )
    end

    test "parse_file" do
      file = Tempfile.new
      file.write(%(<h1><%= RUBY_VERSION %></h1>))
      file.rewind

      result = Herb.parse_file(file.path)

      assert_equal <<~SNAPSHOT.chomp, result.value.inspect
        @ DocumentNode (location: (1:0)-(1:28))
        └── children: (1 item)
            └── @ HTMLElementNode (location: (1:0)-(1:28))
                ├── open_tag:
                │   └── @ HTMLOpenTagNode (location: (1:0)-(1:4))
                │       ├── tag_opening: "<" (location: (1:0)-(1:1))
                │       ├── tag_name: "h1" (location: (1:1)-(1:3))
                │       ├── tag_closing: ">" (location: (1:3)-(1:4))
                │       ├── children: []
                │       └── is_void: false
                │
                ├── tag_name: "h1" (location: (1:1)-(1:3))
                ├── body: (1 item)
                │   └── @ ERBContentNode (location: (1:4)-(1:23))
                │       ├── tag_opening: "<%=" (location: (1:4)-(1:7))
                │       ├── content: " RUBY_VERSION " (location: (1:7)-(1:21))
                │       ├── tag_closing: "%>" (location: (1:21)-(1:23))
                │       ├── parsed: true
                │       └── valid: true
                │
                ├── close_tag:
                │   └── @ HTMLCloseTagNode (location: (1:23)-(1:28))
                │       ├── tag_opening: "</" (location: (1:23)-(1:25))
                │       ├── tag_name: "h1" (location: (1:25)-(1:27))
                │       ├── children: []
                │       └── tag_closing: ">" (location: (1:27)-(1:28))
                │
                ├── is_void: false
                └── element_source: "HTML"
      SNAPSHOT

      file.unlink
    end
  end
end
