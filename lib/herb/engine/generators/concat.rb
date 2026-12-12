# frozen_string_literal: true
# typed: false

require_relative "base"

module Herb
  class Engine
    module Generators
      class Concat < Base
        def text(text)
          return if text.empty?

          with_buffer { @src << " << '" << text.gsub(/['\\]/, '\\\\\&') << @text_end }
        end

        def expression(indicator, code)
          unescaped = unescaped?(indicator)

          if opening_block?
            unescaped ? @engine.send(:add_expression_block_result, code) : @engine.send(:add_expression_block_result_escaped, code)
          else
            unescaped ? @engine.send(:add_expression_result, code) : @engine.send(:add_expression_result_escaped, code)
          end
        end

        def context_aware_expression(code, escapefunc)
          with_buffer { @src << " << #{escapefunc}((" << code << trailing_newline(code) << "))" }
        end

        def context_aware_expression_block(_indicator, code, escapefunc)
          push_frame(open_paren: true)

          with_buffer { @src << " << #{escapefunc}((" << code << trailing_newline(code) }
        end

        def expression_block(indicator, code)
          frame = push_frame(opening: true)

          @engine.send(:add_expression, indicator, code)
        ensure
          frame&.opening = false
        end
      end
    end
  end
end
