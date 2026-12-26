# frozen_string_literal: true

require_relative "action_view_test_helper"

module Engine
  module ActionView
    class PostfixConditionalTest < Minitest::Spec
      include ActionViewTestHelper

      test "tag.div with postfix if condition" do
        assert_optimized_snapshot(
          '<%= tag.div("visible", class: "notice") if condition %>',
          { condition: true }
        )
      end

      test "tag.div with postfix unless condition" do
        assert_optimized_snapshot(
          '<%= tag.div("hidden", class: "warning") unless condition %>',
          { condition: false }
        )
      end

      test "link_to with postfix if condition" do
        assert_optimized_snapshot(
          '<%= link_to "Settings", "/settings" if condition %>',
          { condition: true }
        )
      end

      test "image_tag with postfix if condition" do
        assert_optimized_snapshot(
          '<%= image_tag "icon.png", alt: "Icon" if condition %>',
          { condition: true }
        )
      end

      test "content_tag with postfix unless condition" do
        assert_optimized_snapshot(
          '<%= content_tag(:p, "Notice", class: "alert") unless condition %>',
          { condition: false }
        )
      end

      test "string literal with postfix if condition" do
        assert_optimized_snapshot(
          '<%= "Notice" if condition %>',
          { condition: true }
        )
      end

      test "string literal that would be HTML-escaped with postfix if condition" do
        assert_compiled_snapshot(
          '<%= "5 > 3" if condition %>',
          escape: true,
          visitors: [Herb::Engine::OptimizeVisitor.new]
        )
      end

      test "tag.div with a heredoc value and postfix if condition" do
        assert_optimized_snapshot("<%= tag.div title: <<~TEXT if condition\n  hello\nTEXT\n%>", { condition: true })
      end

      test "tag.div with a method call on a heredoc value and postfix if condition" do
        assert_optimized_snapshot("<%= tag.div title: <<~TEXT.strip if condition\n  hello\nTEXT\n%>", { condition: true })
      end

      test "tag.div with a method call on a heredoc value and postfix unless condition" do
        assert_optimized_snapshot("<%= tag.div title: <<~TEXT.strip unless condition\n  hello\nTEXT\n%>", { condition: true })
      end

      test "tag.div with a heredoc in its postfix condition" do
        assert_optimized_snapshot("<%= tag.div \"a\" if condition == <<~TEXT.strip\n  hello\nTEXT\n%>", { condition: "hello" })
      end

      test "ternary with a heredoc value and postfix if condition" do
        assert_optimized_snapshot("<%= (condition ? tag.div(title: <<~TEXT) : \"b\") if condition\n  hello\nTEXT\n%>", { condition: true })
      end

      test "method call on a heredoc with postfix if condition" do
        assert_optimized_snapshot("<%= <<~TEXT.strip if condition\n  hello\nTEXT\n%>", { condition: true })
      end

      test "heredoc literal with postfix if condition" do
        assert_optimized_snapshot("<%= <<~TEXT if condition\n  hello\nTEXT\n%>", { condition: true })
      end
    end
  end
end
