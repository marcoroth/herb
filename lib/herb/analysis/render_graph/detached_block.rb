# frozen_string_literal: true

module Herb
  module Analysis
    class RenderGraph
      # Recognizes blocks whose contents render somewhere other than where the
      # block is written, such as `content_for` or an assigned `capture`. The
      # markup around the block says nothing about where its contents end up.
      #
      # The calls that own the blocks a tag leaves open are read from the Prism
      # node, so the template has to be parsed with `prism_nodes`. A block that
      # mentions one of the helpers counts as detached when no such call can be
      # found.
      module DetachedBlock
        HELPERS = ["content_for", "javascript_tag", "provide"].freeze #: Array[String]
        SILENT_HELPERS = [*HELPERS, "capture"].freeze #: Array[String]

        #: (Herb::AST::ERBBlockNode, output: bool) -> bool
        def self.match?(node, output:)
          words = (node.content&.value || "").scan(/\w+/) #: Array[String]
          helpers = output ? HELPERS : SILENT_HELPERS

          return false unless helpers.intersect?(words)

          owners = open_block_owners(node)

          return true if owners.empty?

          owners.any? { |owner| owner.receiver.nil? && helpers.include?(owner.name.to_s) }
        end

        #: (Herb::AST::ERBBlockNode) -> Array[untyped]
        def self.open_block_owners(node)
          range = node.content&.range
          prism_node = node.deserialized_prism_node

          return [] unless range && prism_node

          owners = [] #: Array[untyped]
          queue = [prism_node] #: Array[untyped]

          while (current = queue.shift)
            owners << current if current.is_a?(Prism::CallNode) && left_open?(current.block, range)

            queue.concat(current.compact_child_nodes)
          end

          owners
        end

        #: (untyped, Herb::Range) -> bool
        def self.left_open?(block, range)
          return false unless block.is_a?(Prism::BlockNode)

          start = block.location.start_offset

          start >= range.from && start < range.to && block.location.end_offset > range.to
        end

        private_class_method :open_block_owners, :left_open?
      end
    end
  end
end
