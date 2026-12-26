# frozen_string_literal: true

module Herb
  # Reads the strings Ruby already knows at parse time out of Prism nodes.
  #
  # Adjacent literals like `"a" "b"` parse to an `InterpolatedStringNode` that only holds
  # `StringNode` parts, so they are as static as a single literal is.
  #
  module PrismStrings
    #: (untyped) -> String?
    def self.static_value(node)
      case node
      when Prism::StringNode
        node.unescaped
      when Prism::InterpolatedStringNode
        parts = node.parts.map { |part| static_value(part) }

        parts.join if parts.none?(&:nil?)
      end
    end
  end
end
