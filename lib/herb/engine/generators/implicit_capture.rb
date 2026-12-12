# frozen_string_literal: true
# typed: false

require_relative "concat"

module Herb
  class Engine
    module Generators
      class ImplicitCapture < Concat
        #: () -> String
        def self.escape_function
          "escape_html_safe"
        end

        #: () -> String
        def bufvar
          @frames.last&.buffer || super
        end

        def context_aware_expression_block(indicator, code, _escapefunc)
          @engine.send(:add_expression_block, indicator, code)
        end

        def expression_block(indicator, code)
          depth = @frames.size + 1
          frame = push_frame(buffer: "__herb_capture_#{depth}", result: "__herb_block_result_#{depth}", unescaped: unescaped?(indicator))

          statement do
            @src << " #{frame.result} = #{code}"
            @src << trailing_newline(code)
            @src << "; #{frame.buffer} = +'';"
          end
        end

        def expression_block_end(code, _escaped)
          frame = @frames.pop

          return @engine.send(:add_code, code) unless frame&.buffer

          statement do
            trailing_newline = code.end_with?("\n")
            code_stripped = code.strip

            @src << " #{frame.buffer}.html_safe; #{code_stripped}"
            @src << "\n" if Helpers.comment?(code_stripped)
            @src << (trailing_newline ? "\n" : ";")
          end

          if frame.unescaped
            with_buffer { @src << " << (" << frame.result << ").to_s" }
          else
            with_buffer { @src << " << " << @escapefunc << "((" << frame.result << "))" }
          end
        end
      end
    end
  end
end
