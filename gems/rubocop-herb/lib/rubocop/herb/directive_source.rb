# frozen_string_literal: true

require "delegate"
require "prism"

module RuboCop
  module Herb
    # Keep directives separate from parsed Ruby so a comment cannot hide a later tag.
    class DirectiveSource < SimpleDelegator
      RUBY_OPENERS = ["<%", "<%=", "<%==", "<%-", "<%#"].freeze

      # A Parser comment whose text is prefixed with `#` when sourced from a multi-line `<%# ... %>`.
      class SyntheticComment < ::Parser::Source::Comment
        def initialize(range, text)
          @directive_text = text
          super(range)
        end

        def text
          @directive_text
        end
      end

      attr_reader :raw_source, :comments

      def initialize(source, original)
        super(source)
        @raw_source = original.raw_source
        @comments = directive_comments(original)
      end

      private

      def directive_comments(original)
        return [] unless raw_source.valid_encoding?

        opener = nil
        comments = []

        ::Herb.lex(raw_source, erb_openers: TemplateSource.erb_openers(original.path)).value.each do |token|
          case token.type
          when "TOKEN_ERB_START"
            opener = token.value
          when "TOKEN_ERB_CONTENT"
            next unless token.value.include?("rubocop:")

            append_comments(comments, token, opener, original.buffer)
          end
        end

        comments
      end

      def append_comments(comments, token, opener, buffer)
        return unless RUBY_OPENERS.include?(opener)

        if opener == "<%#"
          append_erb_comment_lines(comments, token, buffer)
        else
          append_ruby_comments(comments, token, buffer)
        end
      end

      def append_erb_comment_lines(comments, token, buffer)
        byte_offset = token.range.from

        token.value.each_line do |line|
          if line.include?("rubocop:")
            comments << erb_comment_for_line(buffer, line.chomp, byte_offset, byte_offset == token.range.from)
          end

          byte_offset += line.bytesize
        end
      end

      def erb_comment_for_line(buffer, line, byte_offset, first_line)
        # Include the `#` from `<%#` on the first line; strip trim `-` or leading `#` so RuboCop's
        # directive regex recognizes `<%#- ... -%>` and multi-line `<%#\n  # rubocop:... %>`.
        start_byte = first_line ? byte_offset - 1 : byte_offset
        range = range_from_bytes(buffer, start_byte, byte_offset + line.bytesize)
        normalized = first_line ? line.delete_prefix("-") : line.sub(/\A\s*#/, "")
        SyntheticComment.new(range, "##{normalized}")
      end

      def append_ruby_comments(comments, token, buffer)
        offset = token.range.from

        Prism.parse_comments(token.value).each do |comment|
          loc = comment.location
          next unless loc.slice.include?("rubocop:")

          comments << ::Parser::Source::Comment.new(range_from_bytes(buffer, offset + loc.start_offset, offset + loc.end_offset))
        end
      end

      def range_from_bytes(buffer, start_byte, end_byte)
        first, last = char_range(start_byte, end_byte)
        ::Parser::Source::Range.new(buffer, first, last)
      end

      def char_range(start_byte, end_byte)
        return [start_byte, end_byte] if raw_source.ascii_only?

        first = raw_source.byteslice(0, start_byte).length
        [first, first + raw_source.byteslice(start_byte, end_byte - start_byte).length]
      end
    end
  end
end
