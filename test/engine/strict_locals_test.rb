# frozen_string_literal: true

require_relative "../test_helper"
require_relative "../snapshot_utils"
require_relative "../../lib/herb/engine"

module Engine
  class StrictLocalsTest < Minitest::Spec
    include SnapshotUtils

    test "strict locals without defaults compile to nothing" do
      template = %(<%# locals: (name:) %>\n<p>hi</p>\n)

      assert_evaluated_snapshot(template, {}, parser_options: { strict_locals: true })
    end

    test "strict locals with a literal default compile to nothing" do
      template = %(<%# locals: (name:, greeting: "hello") %>\n<p>hi</p>\n)

      assert_evaluated_snapshot(template, {}, parser_options: { strict_locals: true })
    end

    test "strict locals with an expression default compile to nothing" do
      template = %(<%# locals: (name:, greeting: name.to_s) %>\n<p>hi</p>\n)

      assert_evaluated_snapshot(template, {}, parser_options: { strict_locals: true })
    end

    test "strict locals compile the same with and without the strict_locals parser option" do
      template = %(<%# locals: (name:, greeting: "hello") %>\n<p>hi</p>\n)

      assert_equal Herb::Engine.new(template).src, Herb::Engine.new(template, parser_options: { strict_locals: true }).src
    end

    PINNED_TITLE = %(<%# locals: (title:) %><% case { a: "hi" } %><% in { a: ^title } %>yes<% else %>no<% end %>)

    test "pinning a declared local in a pattern compiles" do
      assert_snapshot_matches(Herb::Engine.new(PINNED_TITLE, validate_ruby: true).src, PINNED_TITLE)
    end

    test "pinning a declared local in a pattern matches its value" do
      source = Herb::Engine.new(PINNED_TITLE).src
      render = eval("->(title) { #{source} }", binding, __FILE__, __LINE__)

      assert_equal "yes", render.call("hi")
      assert_equal "no", render.call("ho")
    end

    test "pinning a local that is not declared raises" do
      template = PINNED_TITLE.sub("title:", "other:")

      error = assert_raises(Herb::Engine::CompilationError) { Herb::Engine.new(template) }

      assert_snapshot_matches(error.message, template)
    end
  end
end
