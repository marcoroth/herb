# frozen_string_literal: true

module Herb
  module Analysis
    class RenderGraph
      # Where in its template a call site sits. `opaque_at` is the index into
      # `ancestors` of the innermost wrapper whose markup isn't known, and
      # `detached` marks a call site in a block that renders somewhere else.
      Placement = Data.define(:ancestors, :ancestor_attributes, :opaque_at, :detached)
    end
  end
end
