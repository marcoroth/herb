# frozen_string_literal: true

require_relative "../test_helper"
require_relative "../../lib/herb/engine"

module Engine
  class EngineSubclassHooksTest < Minitest::Spec
    class RailsHandler < Herb::Engine
      def initialize(input, properties = {})
        @newline_pending = 0

        properties = properties.dup

        properties[:bufvar] ||= "@output_buffer"
        properties[:preamble] ||= ""
        properties[:postamble] ||= properties[:bufvar].to_s

        properties[:escapefunc] = ""
        properties[:attrfunc] = nil
        properties[:jsfunc] = nil
        properties[:cssfunc] = nil

        super
      end

      private

      def add_text(text)
        return if text.empty?

        if text == "\n"
          @newline_pending += 1
        else
          with_buffer do
            src << ".safe_append='"
            src << ("\n" * @newline_pending) if @newline_pending.positive?
            src << text.gsub(/['\\]/, '\\\\\&') << @text_end
          end

          @newline_pending = 0
        end
      end

      def add_expression_block(indicator, code)
        add_expression(indicator, code, block: true)
      end

      def add_expression(indicator, code, block: false)
        flush_newline_if_pending(src)

        with_buffer do
          src << (indicator == "==" || @escape ? ".safe_expr_append=" : ".append=")

          if block
            src << " " << code
          else
            src << "(" << code << trailing_newline(code) << ")"
          end
        end
      end

      def add_code(code)
        flush_newline_if_pending(src)

        super
      end

      def add_postamble(_)
        flush_newline_if_pending(src)

        super
      end

      def flush_newline_if_pending(src)
        return unless @newline_pending.positive?

        with_buffer { src << ".safe_append='#{"\n" * @newline_pending}" << @text_end }

        @newline_pending = 0
      end
    end

    def assert_compiles_like_output_buffer(*templates)
      templates.product([false, true]).each do |template, escape|
        expected = Herb::Engine.new(template, bufvar: "@output_buffer", append_protocol: :output_buffer, escape: escape).src
        actual = RailsHandler.new(template, escape: escape).src

        assert_equal expected, actual, "escape: #{escape} for #{template.inspect}"
      end
    end

    test "text batches newlines through the overridden add_text" do
      assert_compiles_like_output_buffer(
        "<p>plain</p>\n",
        "foo\n\n<%= name %>\n\nbar\n",
        "it's a \\ backslash\n",
        "\n\n\n"
      )
    end

    test "expressions go through the overridden add_expression" do
      assert_compiles_like_output_buffer(
        "<p><%= name %></p>\n",
        "<p><%== name %></p>\n",
        "<p><%= name # trailing comment %></p>\n",
        "<p><%= <<~TXT\n  hello\nTXT\n%></p>\n"
      )
    end

    test "code reaches the engine through super from the overridden add_code" do
      assert_compiles_like_output_buffer(
        "<%# a comment %>\n<div>content</div>\n",
        "<% if name %>\n  <span><%= name %></span>\n<% else %>\n  <span>anonymous</span>\n<% end %>\n",
        "<ul>\n<% 3.times do |i| %>\n  <li><%= i %></li>\n<% end %>\n</ul>\n",
        "<% value = 1 -%>\n<p><%= value %></p>\n",
        "text\n  <%- value = 1 %>\n<p><%= value %></p>\n",
        "<div>\n  <% if name -%>\n    <span>x</span>\n  <% end -%>\n</div>\n"
      )
    end

    test "capturing helpers open through add_expression_block and close through add_code" do
      assert_compiles_like_output_buffer(
        "<%= form_for(:post) do %>\n  <span><%= name %></span>\n<% end %>\n",
        "<%= link_to \"x\", path do %>text<% end %>",
        "<%= wrap do %><%= wrap do %>nested<% end %><% end %>",
        "a\n<%= wrap do %>b<% end %>\nc\n",
        "<%= tag.div class: \"a\" do %>\n  <%== raw_bit %>\n<% end %>\n",
        "<%=\n  render(\n    x\n  ) do |c|\n%>\n  <%= c %>\n<% end %>\n"
      )
    end

    test "attribute, script and style values fall back to the overridden hooks" do
      assert_compiles_like_output_buffer(
        "<input type=\"text\" name=\"<%= name %>\">\n",
        "<script>\n  var name = \"<%= name %>\";\n</script>\n",
        "<style>\n  .a { color: <%= color %>; }\n</style>\n",
        "<a href=\"#anchor\"><%= \"#anchor\" %></a>\n"
      )
    end
  end
end
