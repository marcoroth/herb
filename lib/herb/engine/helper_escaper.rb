# frozen_string_literal: true
# typed: true

require_relative "helpers"

module Herb
  class Engine
    # Escapes the static strings of the Action View helpers the parser resolved, the way Action
    # View escapes them when it calls the helper.
    #
    # The parser keeps a string the way Ruby sees it, so the text of `<%= tag.div "a<b" %>` is
    # `a<b`. That is what the linter, the rewriters, and the language server read. The engine
    # writes its tree out as markup, where that text has to be `a&lt;b`. It runs this over every
    # tree it parses before the first visitor does, so a visitor finds markup in every literal, no
    # matter if the literal came from a helper or was written as HTML.
    #
    # `tag` and `turbo_frame_tag` take an `escape:` option, and `content_tag` takes the same thing
    # as its fourth argument. Action View leaves the strings alone when it is `false` or `nil`,
    # except for a double quote in an attribute value, which it always replaces, and the string an
    # inline block returns, which `capture` escapes before the helper reads the option. The content
    # of `javascript_tag` is never escaped.
    #
    class HelperEscaper < Herb::Visitor
      OPTION_SOURCES = [
        "ActionView::Helpers::TagHelper#tag",
        "Turbo::FramesHelper#turbo_frame_tag"
      ].freeze #: Array[String]

      ARGUMENT_SOURCE = "ActionView::Helpers::TagHelper#content_tag" #: String
      ARGUMENT_POSITION = 3 #: Integer

      #: (Herb::AST::HTMLElementNode) -> void
      def visit_html_element_node(node)
        open_tag = node.open_tag

        return super unless open_tag.is_a?(Herb::AST::ERBOpenTagNode)

        code = open_tag.content&.value.to_s
        escape = escape?(node.element_source.to_s, code)

        open_tag.children.each { |child| escape_value(child, escape) if child.is_a?(Herb::AST::HTMLAttributeNode) }

        return visit_all(node.body) unless node.close_tag.is_a?(Herb::AST::HTMLVirtualCloseTagNode)

        escape_content(node.body) if escape || block_content?(code)
      end

      #: (Herb::AST::HTMLAttributeNode) -> void
      def visit_html_attribute_node(node)
        return super unless resolved?(node)

        escape_value(node, true)
      end

      private

      #: (Herb::AST::HTMLAttributeNode) -> bool
      def resolved?(attribute)
        return false unless attribute.equals && attribute.value
        return true unless attribute.equals.value.strip == "="

        attribute.value.children.any?(Herb::AST::RubyLiteralNode)
      end

      #: (Herb::AST::HTMLAttributeNode, bool) -> void
      def escape_value(attribute, escape)
        children = attribute.value&.children

        return unless children

        children.map! { |child|
          next child unless child.is_a?(Herb::AST::LiteralNode)

          content = child.content.to_s
          escaped = escape ? Engine.h(content) : content.gsub('"', "&quot;")

          next child if escaped == content

          Herb::AST::LiteralNode.build(content: escaped, location: child.location, errors: child.errors)
        }

        nil
      end

      #: (Array[Herb::AST::Node]) -> void
      def escape_content(body)
        body.map! { |child|
          next child unless child.is_a?(Herb::AST::HTMLTextNode)

          content = child.content.to_s
          escaped = Engine.h(content)

          next child if escaped == content

          Herb::AST::HTMLTextNode.build(content: escaped, location: child.location, errors: child.errors)
        }

        nil
      end

      #: (String, String) -> bool
      def escape?(source, code)
        argument = escape_argument(source, code)

        return true unless argument

        !(argument.is_a?(Prism::FalseNode) || argument.is_a?(Prism::NilNode))
      end

      #: (String, String) -> Prism::Node?
      def escape_argument(source, code)
        if OPTION_SOURCES.include?(source)
          code.include?("escape") ? escape_option(arguments(code).last) : nil
        elsif source == ARGUMENT_SOURCE
          code.match?(/\b(?:false|nil)\b/) ? arguments(code)[ARGUMENT_POSITION] : nil
        end
      end

      #: (Prism::Node?) -> Prism::Node?
      def escape_option(options)
        return unless options.is_a?(Prism::KeywordHashNode)

        options.elements.each do |pair|
          next unless pair.is_a?(Prism::AssocNode)

          key = pair.key

          return pair.value if key.is_a?(Prism::SymbolNode) && key.unescaped == "escape"
        end

        nil
      end

      #: (String) -> bool
      def block_content?(code)
        found = call(code)

        return false unless found

        found.block.is_a?(Prism::BlockNode)
      end

      #: (String) -> Array[Prism::Node]
      def arguments(code)
        call(code)&.arguments&.arguments || []
      end

      #: (String) -> Prism::CallNode?
      def call(code)
        return unless Helpers.prism_available?

        found = Prism.parse(code).value.statements.body.first

        found if found.is_a?(Prism::CallNode)
      end
    end
  end
end
