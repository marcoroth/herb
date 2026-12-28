# frozen_string_literal: true

require_relative "../../test_helper"
require_relative "../../snapshot_utils"
require_relative "../../../lib/herb/engine"

module Engine
  class CaseTest < Minitest::Spec
    include SnapshotUtils

    test "case when in same ERB tag" do
      template = <<~ERB
        <% case status when "pending" %>
          <span>Pending</span>
        <% when "approved" %>
          <span>Approved</span>
        <% else %>
          <span>Unknown</span>
        <% end %>
      ERB

      error = assert_raises(Herb::Engine::CompilationError) do
        Herb::Engine.new(template, parser_options: { strict: true })
      end

      assert_equal ["ERBCaseWithConditionsError"], error.diagnostics.map(&:code)

      assert_evaluated_snapshot(template, { status: "pending" }, { escape: false, parser_options: { strict: false } })
      assert_evaluated_snapshot(template, { status: "approved" }, { escape: false, parser_options: { strict: false } })
      assert_evaluated_snapshot(template, { status: "other" }, { escape: false, parser_options: { strict: false } })
    end

    test "case in pattern in same ERB tag" do
      template = <<~ERB
        <% case count in 1 %>
          <span>One</span>
        <% in 2 %>
          <span>Two</span>
        <% else %>
          <span>Other</span>
        <% end %>
      ERB

      [true, false].each do |strict|
        error = assert_raises(Herb::Engine::CompilationError) do
          Herb::Engine.new(template, parser_options: { strict: strict })
        end

        assert_equal ["ERBCaseInlinePatternMatchError"], error.diagnostics.map(&:code)
      end
    end

    test "case when on newline in same ERB tag" do
      template = <<~ERB
        <% case status
           when "pending" %>
          <span>Pending</span>
        <% when "approved" %>
          <span>Approved</span>
        <% end %>
      ERB

      error = assert_raises(Herb::Engine::CompilationError) do
        Herb::Engine.new(template, parser_options: { strict: true })
      end

      assert_equal ["ERBCaseWithConditionsError"], error.diagnostics.map(&:code)

      assert_evaluated_snapshot(template, { status: "pending" }, { escape: false, parser_options: { strict: false } })
      assert_evaluated_snapshot(template, { status: "approved" }, { escape: false, parser_options: { strict: false } })
    end

    test "case in on newline in same ERB tag" do
      template = <<~ERB
        <% case count
           in 1 %>
          <span>One</span>
        <% in 2 %>
          <span>Two</span>
        <% end %>
      ERB

      error = assert_raises(Herb::Engine::CompilationError) do
        Herb::Engine.new(template, parser_options: { strict: true })
      end

      assert_equal ["ERBCaseWithConditionsError"], error.diagnostics.map(&:code)

      assert_evaluated_snapshot(template, { count: 1 }, { escape: false, parser_options: { strict: false } })
      assert_evaluated_snapshot(template, { count: 2 }, { escape: false, parser_options: { strict: false } })
    end

    test "case in with a capture in a hash pattern" do
      template = <<~ERB
        <% case value %>
        <% in { title: String => title } if title.start_with?("A") %>
          <h1><%= title %></h1>
        <% in { post: { title: String => title } } %>
          <h2><%= title %></h2>
        <% in { count: Integer => count } then doubled = count * 2 %>
          <p><%= doubled %></p>
        <% in {
          name: String => name
        } %>
          <b><%= name %></b>
        <% else %>
          <i>None</i>
        <% end %>
      ERB

      assert_evaluated_snapshot(template, { value: { title: "Apple" } }, { escape: false })
      assert_evaluated_snapshot(template, { value: { title: "Banana" } }, { escape: false })
      assert_evaluated_snapshot(template, { value: { post: { title: "Nested" } } }, { escape: false })
      assert_evaluated_snapshot(template, { value: { count: 21 } }, { escape: false })
      assert_evaluated_snapshot(template, { value: { name: "Herb" } }, { escape: false })
    end

    test "case in with a capture in a hash pattern and end in same ERB tag" do
      template = <<~ERB
        <% case value %>
        <% in { title: String => title } then result = title.upcase
        end %>
        <p><%= result %></p>
      ERB

      assert_evaluated_snapshot(template, { value: { title: "Apple" } }, { escape: false })
    end
  end
end
