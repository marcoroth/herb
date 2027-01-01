# frozen_string_literal: true
# typed: true

module Herb
  module AST
    class DocumentNode < Node
      #: () -> Prism::ParseResult?
      def deserialized_prism_result
        prism_node = @prism_node
        source = self.source
        return nil unless prism_node
        return nil unless source

        begin
          require "prism"
        rescue LoadError
          warn "The 'prism' gem is required to deserialize Prism nodes. Add it to your Gemfile or install it with: gem install prism"
          return nil
        end

        Herb::PrismNodes.load_result(source, prism_node)
      end
    end
  end
end
