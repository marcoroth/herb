# frozen_string_literal: true
# typed: false

require_relative "base"

module Herb
  class Engine
    module Generators
      class OutputBuffer < Base
        class << self
          #: () -> bool
          def context_escaping?
            false
          end

          #: () -> bool
          def static_body?
            false
          end

          #: (String, String) -> String
          def preamble(_bufvar, _bufval)
            ""
          end

          #: (String) -> String
          def postamble(bufvar)
            bufvar.to_s
          end
        end

        def initialize(...)
          super

          @newline_pending = 0
        end

        def text(text)
          return if text.empty?

          text = text.gsub(/['\\]/, '\\\\\&')

          if text == "\n"
            @newline_pending += 1
          else
            with_buffer do
              @src << ".safe_append='"
              @src << ("\n" * @newline_pending) if @newline_pending.positive?
              @src << text << @text_end
            end

            @newline_pending = 0
          end
        end

        def code(code)
          flush_pending_newlines

          super
        end

        def expression(indicator, code)
          flush_pending_newlines

          with_buffer { @src << append_method(indicator) << "(" << code << trailing_newline(code) << ")" }
        end

        def context_aware_expression(code, escapefunc)
          flush_pending_newlines

          with_buffer { @src << ".safe_expr_append=(#{escapefunc}((" << code << trailing_newline(code) << ")))" }
        end

        def expression_block(indicator, code)
          flush_pending_newlines

          push_frame

          with_buffer { @src << append_method(indicator) << " " << code }
        end

        def postamble(postamble)
          flush_pending_newlines

          super
        end

        private

        #: (String) -> String
        def append_method(indicator)
          indicator == "==" || @escape ? ".safe_expr_append=" : ".append="
        end

        #: () -> void
        def flush_pending_newlines
          return unless @newline_pending.positive?

          with_buffer { @src << ".safe_append='#{"\n" * @newline_pending}" << @text_end }

          @newline_pending = 0
        end
      end
    end
  end
end
