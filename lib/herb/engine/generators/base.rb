# frozen_string_literal: true
# typed: false

module Herb
  class Engine
    module Generators
      class Base
        BlockFrame = Struct.new(:opening, :open_paren, :buffer, :result, :unescaped, keyword_init: true)

        class << self
          #: () -> String
          def escape_function
            "h"
          end

          #: () -> bool
          def context_escaping?
            true
          end

          #: () -> bool
          def static_body?
            true
          end

          #: (String, String) -> String
          def preamble(bufvar, bufval)
            "#{bufvar} = #{bufval};"
          end

          #: (String) -> String
          def postamble(bufvar)
            "#{bufvar}.to_s\n"
          end
        end

        #: (Herb::Engine, escape: untyped, escapefunc: untyped, text_end: String, chain_appends: untyped) -> void
        def initialize(engine, escape:, escapefunc:, text_end:, chain_appends:)
          @engine = engine
          @src = engine.src
          @escape = escape
          @escapefunc = escapefunc
          @text_end = text_end
          @chain_appends = chain_appends
          @buffer_on_stack = false
          @frames = [] #: Array[untyped]
        end

        #: () -> String
        def bufvar
          @engine.bufvar
        end

        def code(code)
          statement do
            if code.include?("=begin") || code.include?("=end")
              @src << "\n" << code
              @src << "\n" unless code.end_with?("\n")
            else
              @src << " " unless code.match?(/\A\n+\z/)
              @src << code

              if Helpers.comment?(code) || Helpers.heredoc?(code)
                @src << "\n" unless code[-1] == "\n"
              else
                @src << ";" unless code[-1] == "\n"
              end
            end
          end
        end

        def context_aware_expression_block(indicator, code, _escapefunc)
          @engine.send(:add_expression_block, indicator, code)
        end

        def expression_result(code)
          with_buffer {
            @src << " << (" << code << trailing_newline(code) << ").to_s"
          }
        end

        def expression_result_escaped(code)
          with_buffer {
            @src << " << " << @escapefunc << "((" << code << trailing_newline(code) << "))"
          }
        end

        def expression_block_result(code)
          open_paren

          with_buffer {
            @src << " << (" << code << trailing_newline(code)
          }
        end

        def expression_block_result_escaped(code)
          open_paren

          with_buffer {
            @src << " << " << @escapefunc << "((" << code << trailing_newline(code)
          }
        end

        def expression_block_end(code, escaped)
          frame = @frames.pop

          return @engine.send(:add_code, code) unless frame&.open_paren

          statement do
            trailing_newline = code.end_with?("\n")
            code_stripped = code.chomp

            @src.chomp! if @src.end_with?("\n") && code_stripped.start_with?(" ") && !trailing_newline

            @src << " " << code_stripped
            @src << "\n" if Helpers.comment?(code_stripped)
            @src << (escaped ? "))" : ")")
            @src << (trailing_newline ? "\n" : ";")
          end
        end

        def postamble(postamble)
          terminate_expression
          @src << postamble
        end

        #: () -> bool
        def opening_block?
          @frames.last&.opening || false
        end

        #: (**untyped) -> untyped
        def push_frame(**attributes)
          frame = BlockFrame.new(**attributes)
          @frames << frame
          frame
        end

        def trailing_newline(code)
          return "\n" if Helpers.comment?(code)
          return "\n" if Helpers.ends_on_heredoc_terminator?(code)

          ""
        end

        #: () { () -> void } -> void
        def with_buffer
          if @chain_appends
            @src << "; " << bufvar unless @buffer_on_stack
            yield
            @buffer_on_stack = true
          else
            @src << " " << bufvar
            yield
            @src << ";"
          end
        end

        def terminate_expression
          @src << "; " if @chain_appends && @buffer_on_stack
        end

        private

        #: () { () -> void } -> void
        def statement
          terminate_expression
          yield
          @buffer_on_stack = false
        end

        #: () -> void
        def open_paren
          frame = @frames.last
          frame.open_paren = true if frame
        end

        #: (String) -> bool
        def unescaped?(indicator)
          (indicator == "=") ^ @escape
        end
      end
    end
  end
end
