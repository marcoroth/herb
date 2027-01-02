# frozen_string_literal: true

require_relative "call_frame"

module Herb
  module Analysis
    class RenderGraph
      class AncestorChain
        attr_reader :tags #: Array[String]
        attr_reader :attributes #: Array[Hash[String, String]]?
        attr_reader :frames #: Array[CallFrame]
        attr_reader :opaque_at #: Integer?

        attr_accessor :occurrences #: Integer

        #: (Array[String], Array[Hash[String, String]]?, Array[CallFrame], Integer, ?opaque_at: Integer?) -> void
        def initialize(tags, attributes, frames, occurrences, opaque_at: nil)
          @tags = tags
          @attributes = attributes
          @frames = frames
          @occurrences = occurrences
          @opaque_at = opaque_at
        end

        #: () -> Array[String]
        def known_ancestors
          tags.drop(opaque_at || 0)
        end

        EMPTY = new([], nil, [], 1).freeze #: AncestorChain
      end
    end
  end
end
