# frozen_string_literal: true
# typed: true

require "prism"

module Herb
  module Analysis
    # Answers whether a snippet of Ruby references a name, instead of merely containing its
    # characters. `render "form"` does not reference a local named `form`, and `item.title` does
    # not reference a local named `title`.
    #
    #     Herb::Analysis::RubyReference.references?("render 'form'", "form") #=> false
    #     Herb::Analysis::RubyReference.references?("render form", "form")   #=> true
    #
    # A name that cannot be parsed falls back to matching the source, since a dependency that is
    # missed goes stale while one that is imagined only costs a rebuild.
    #
    class RubyReference
      DECLARATIONS = [
        Prism::LocalVariableTargetNode,
        Prism::RequiredParameterNode,
        Prism::OptionalParameterNode,
        Prism::RestParameterNode,
        Prism::RequiredKeywordParameterNode,
        Prism::OptionalKeywordParameterNode,
        Prism::KeywordRestParameterNode,
        Prism::BlockParameterNode,
        Prism::BlockLocalVariableNode
      ].freeze #: Array[untyped]

      #: (String?, String?) -> bool
      def self.references?(code, name)
        source = code.to_s
        target = name.to_s.split(".").first.to_s

        return false if source.empty? || target.empty?
        return false unless source.include?(target)

        nodes = nodes_in(source)

        return source.match?(boundary(target)) unless nodes

        nodes.any? { |node| names?(node, target) }
      end

      #: (untyped, ?Array[String]) -> Array[untyped]
      def self.reads_in(node, shadowed = [])
        inner = scope?(node) ? shadowed | declared_in(node.parameters) : shadowed
        hidden = declaration?(node) || (node.respond_to?(:name) && inner.include?(node.name.to_s))
        reads = hidden ? [] : [node] #: Array[untyped]

        reads + node.compact_child_nodes.flat_map { |child| reads_in(child, inner) }
      end

      #: (Array[untyped], String?) -> bool
      def self.any_named?(nodes, name)
        target = name.to_s.split(".").first.to_s

        nodes.any? { |node| names?(node, target) }
      end

      #: (untyped) -> Array[String]
      def self.declared_in(node)
        return [] if node.nil? || scope?(node) || node.is_a?(Prism::PinnedExpressionNode)

        names = declaration?(node) ? [node.name&.to_s].compact : [] #: Array[String]

        names + node.compact_child_nodes.flat_map { |child| declared_in(child) }
      end

      #: (untyped) -> bool
      def self.scope?(node)
        node.is_a?(Prism::BlockNode) || node.is_a?(Prism::LambdaNode)
      end

      #: (untyped) -> bool
      def self.declaration?(node)
        DECLARATIONS.any? { |type| node.is_a?(type) }
      end

      #: (String) -> Regexp
      def self.boundary(target)
        target.start_with?("@") ? /#{Regexp.escape(target)}\b/ : /\b#{Regexp.escape(target)}\b/
      end

      #: (String) -> Array[untyped]?
      def self.nodes_in(source)
        result = Prism.parse(source)

        return nil if result.failure?

        descendants(result.value)
      rescue StandardError
        nil
      end

      #: (untyped) -> Array[untyped]
      def self.descendants(node)
        found = [] #: Array[untyped]
        queue = [node] #: Array[untyped]

        while (current = queue.shift)
          found << current
          queue.concat(current.compact_child_nodes)
        end

        found
      end

      #: (untyped, String) -> bool
      def self.names?(node, target)
        return node.receiver.nil? && node.name.to_s == target if node.is_a?(Prism::CallNode)
        return false unless node.respond_to?(:name)

        node.name.to_s == target
      end
    end
  end
end
