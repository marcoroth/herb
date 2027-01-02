# frozen_string_literal: true

require_relative "../test_helper"
require_relative "../../lib/herb/engine"

module Engine
  class RequiredClosingTagsTest < Minitest::Spec
    include SnapshotUtils

    SOURCE = "<dl>\n  <dt><%= term %>\n</dl>\n"

    def compile(**options)
      Herb::Engine.new(SOURCE, filename: "terms.html.erb", **options).src
    end

    test "raises in strict mode" do
      error = assert_raises(Herb::Engine::ParseError) { compile(parser_options: { strict: true }) }

      assert_equal ["MissingRequiredClosingTagError"], error.diagnostics.map(&:code)
      assert_snapshot_matches(error.detailed_message, SOURCE, { strict: true })
    end

    test "reports a compile diagnostic without strict mode" do
      source = compile(parser_options: { strict: false }, visitors: Herb::Engine::Validators.all)

      assert_snapshot_matches(source, SOURCE, { strict: false })
    end

    test "compiles to the same source as before without validators" do
      refute_match(/record_compile_diagnostics/, compile(parser_options: { strict: false }))
    end
  end
end
