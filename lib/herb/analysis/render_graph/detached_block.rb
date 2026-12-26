# frozen_string_literal: true

module Herb
  module Analysis
    class RenderGraph
      # Recognizes blocks whose contents render somewhere other than where the
      # block is written, such as `content_for` or an assigned `capture`. The
      # markup around the block says nothing about where its contents end up.
      module DetachedBlock
        HELPERS = ["content_for", "javascript_tag", "provide"].freeze #: Array[String]
        CAPTURE_HELPER = "capture" #: String
        HELPER_CALL_PATTERN = /\A(?:@{0,2}[a-z_]\w*\s*(?:\|\|)?=\s*)?([a-z_]\w*)(?=[\s({]|\z)(?!\s*(?:[-+*\/|&]*=|\|\||&&|![=~]|[-+*\/%|&^<>=?]+\s))/ #: Regexp

        #: (Herb::AST::ERBBlockNode, output: bool) -> bool
        def self.match?(node, output:)
          helper = (node.content&.value || "").strip[HELPER_CALL_PATTERN, 1]

          return !output if helper == CAPTURE_HELPER

          HELPERS.include?(helper)
        end
      end
    end
  end
end
