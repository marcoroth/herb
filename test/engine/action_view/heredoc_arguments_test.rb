# frozen_string_literal: true

require_relative "action_view_test_helper"

module Engine
  module ActionView
    class HeredocArgumentsTest < Minitest::Spec
      include ActionViewTestHelper

      EXPRESSIONS = {
        "heredoc" => "<<~M",
        "method called on a heredoc" => "<<~M.strip",
        "heredoc in parentheses" => "(<<~M.strip)",
        "heredoc in a method argument" => "format(<<~M.strip)",
        "heredoc in an interpolation" => "\"a \#{<<~M.strip} b\"",
      }.freeze

      TEMPLATES = {
        "tag option" => "tag.div title: %s",
        "tag class" => "tag.div class: %s",
        "tag data option" => "tag.div data: { a: %s }",
        "tag splat" => "tag.div(**{ title: %s })",
        "tag content" => "tag.p %s",
        "tag inline block" => "tag.p { %s }",
        "content_tag option" => "content_tag :div, \"c\", title: %s",
        "content_tag content" => "content_tag :div, %s",
        "link_to option" => "link_to \"D\", \"/d\", title: %s",
        "link_to content" => "link_to %s, \"/d\"",
        "link_to URL" => "link_to \"D\", %s",
        "image_tag option" => "image_tag \"/i.png\", alt: %s",
        "image_tag source" => "image_tag %s",
        "image_tag path option" => "image_tag \"/i.png\", skip_pipeline: %s",
        "javascript_include_tag option" => "javascript_include_tag \"/a.js\", \"/b.js\", title: %s",
        "javascript_include_tag source" => "javascript_include_tag %s",
        "javascript_include_tag path option" => "javascript_include_tag \"a\", host: %s",
        "stylesheet_link_tag option" => "stylesheet_link_tag \"/a.css\", media: %s",
        "stylesheet_link_tag source" => "stylesheet_link_tag %s",
        "stylesheet_link_tag path option" => "stylesheet_link_tag \"a\", host: %s",
        "javascript_tag option" => "javascript_tag \"c\", title: %s",
        "javascript_tag content" => "javascript_tag %s",
        "turbo_frame_tag option" => "turbo_frame_tag \"a\", title: %s",
        "turbo_frame_tag id" => "turbo_frame_tag %s",
        "postfix conditional" => "tag.div(title: %s) if true",
        "ternary conditional" => "true ? tag.div(title: %s) : nil",
      }.freeze

      test "tag with a method called on a heredoc option" do
        assert_optimized_snapshot("<%= tag.div title: <<~M.strip\n  x\nM\n%>\n")
      end

      test "tag with an interpolated heredoc option" do
        assert_optimized_snapshot("<%= tag.div title: <<~M\n  x \#{y}\nM\n%>\n", { y: "z" })
      end

      test "tag with an embedded variable in a heredoc option" do
        assert_optimized_snapshot("<%= tag.div title: <<~M\n  x \#@y\nM\n%>\n", { "@y": "z" })
      end

      test "tag with a heredoc in a class array" do
        assert_optimized_snapshot("<%= tag.div class: [<<~M, \"b\"]\n  a\nM\n%>\n")
      end

      test "tag.attributes with a method called on a heredoc option" do
        assert_optimized_snapshot("<div <%= tag.attributes title: <<~M.strip\n  x\nM\n%>></div>\n")
      end

      test "link_to with a method called on a heredoc option" do
        assert_optimized_snapshot("<%= link_to \"D\", \"/d\", title: <<~M.strip\n  x\nM\n%>\n")
      end

      test "postfix conditional with a heredoc in the condition" do
        assert_optimized_snapshot("<%= tag.div if y == <<~M\n  x\nM\n%>\n", { y: "x\n" })
      end

      test "postfix conditional with a complete heredoc in the condition" do
        assert_optimized_snapshot("<%= tag.div if (y == <<~M\n  x\nM\n) %>\n", { y: "x\n" })
      end

      test "postfix conditional with a complete heredoc in the body" do
        assert_optimized_snapshot("<%= format(<<~M\n  x\nM\n) if y %>\n", { y: true })
      end

      test "ternary conditional with a complete heredoc in the condition" do
        assert_optimized_snapshot("<%= (y == <<~M\n  x\nM\n) ? tag.div : nil %>\n", { y: "x\n" })
      end

      test "ternary conditional with a complete heredoc in a branch" do
        assert_optimized_snapshot("<%= y ? format(<<~M\n  x\nM\n) : nil %>\n", { y: true })
      end

      test "conditional tag.attributes with a complete heredoc in the condition passes the security validator" do
        template = "<div <%= tag.attributes(id: 1) if (y == <<~M\n  x\nM\n) %>></div>\n"
        visitors = [Herb::Engine::Validators::SecurityValidator.new, Herb::Engine::OptimizeVisitor.new]

        engine = Herb::Engine.new(template, escape: false, visitors: visitors)

        assert_equal "<div id=\"1\"></div>\n", action_view_eval(engine.src, { y: "x\n" })
        assert_optimized_output_match(template, { y: "x\n" })
        assert_optimized_output_match(template, { y: "z\n" })
      end

      TEMPLATES.each do |template_name, template|
        EXPRESSIONS.each do |expression_name, expression|
          test "#{template_name} with a #{expression_name}" do
            assert_optimized_output_match("<%= #{format(template, expression)}\n  x\nM\n%>\n")
          end
        end
      end
    end
  end
end
