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

      test "postfix if reading a local assigned in the body" do
        assert_optimized_output_match("<%= x = 'a' if x.nil? %>\n")
      end

      test "postfix unless reading a local assigned in the body" do
        assert_optimized_output_match("<%= x = 'a' unless x %>\n")
      end

      test "postfix if reading a local assigned with an operator in the body" do
        assert_optimized_output_match("<%= (x ||= 'a') if x.nil? %>\n")
      end

      test "postfix if reading a local assigned with multiple assignment in the body" do
        assert_optimized_output_match("<%= (x, y = 'a', 'b').first if x.nil? %>\n")
      end

      test "postfix if reading a local assigned in a ternary in the body" do
        assert_optimized_output_match("<%= (x = 'a') ? 'b' : 'c' if x.nil? %>\n")
      end

      test "postfix if reading a local assigned in a helper option" do
        assert_optimized_output_match("<%= tag.div(id: (x = 'a')) if x.nil? %>\n")
      end

      test "postfix if with a local assigned in the body and an unrelated condition" do
        assert_optimized_output_match("<%= x = 'a' if y %>\n", { y: true })
      end

      test "postfix if with the same block parameter in the body and the condition" do
        assert_optimized_output_match("<%= z.map { |x| x }.first if z.any? { |x| x } %>\n", { z: ["a"] })
      end

      test "postfix if reading a local assigned in the body with a heredoc" do
        assert_optimized_output_match("<%= x = format(<<~M\n  a\nM\n) if x.nil? %>\n")
      end

      test "postfix if assigning a local the body calls as a method" do
        engine = Herb::Engine.new("<%= x if (x = y) %>", escape: false, visitors: [Herb::Engine::OptimizeVisitor.new])

        assert_equal "method", action_view_eval(engine.src, { x: "method", y: "local" })
      end
    end
  end
end
