# frozen_string_literal: true

require "delegate"
require "prism"

module RuboCop
  module Herb
    # Keep directives separate from parsed Ruby so a comment cannot hide a later tag.
    class DirectiveSource < SimpleDelegator
      RUBY_OPENERS = ["<%", "<%=", "<%==", "<%-"].freeze

      # For an unindented line without `#`, the synthetic marker occupies the preceding newline.
      class BareDirectiveRange < ::Parser::Source::Range
        def line
          source_buffer.line_for_position(begin_pos + 1)
        end
      end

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
        @raw_source = source.template
        @comments = directive_comments(original)
      end

      def blank?
        comments.empty? && super
      end

      private

      def directive_comments(original)
        return [] unless raw_source.valid_encoding?

        comments = []
        ruby_tokens = []
        each_erb_content(original.path) do |opener, token|
          ruby_tokens << token if RUBY_OPENERS.include?(opener)
          append_erb_comment_lines(comments, token, original.buffer) if opener == "<%#"
        end
        append_ruby_comments(comments, ruby_tokens, original)
        comments.sort_by { |comment| comment.source_range.begin_pos }
      end

      def each_erb_content(path)
        opener = nil
        ::Herb.lex(raw_source, erb_openers: TemplateSource.erb_openers(path)).value.each do |token|
          opener = token.value if token.type == "TOKEN_ERB_START"
          yield opener, token if token.type == "TOKEN_ERB_CONTENT"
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
        end_byte = byte_offset + line.bytesize
        return synthetic_comment(buffer, "##{line.sub(/\A-/, " ")}", byte_offset - 1, end_byte) if first_line
        if (indent = line[/\A[ \t]*#/])
          return ::Parser::Source::Comment.new(range_from_bytes(buffer, byte_offset + indent.bytesize - 1, end_byte))
        end

        unmarked_erb_comment(buffer, line, byte_offset, end_byte)
      end

      def unmarked_erb_comment(buffer, line, byte_offset, end_byte)
        return synthetic_comment(buffer, "##{line[1..]}", byte_offset, end_byte) if line.match?(/\A[ \t]/)

        first, last = char_range(byte_offset - 1, end_byte)
        SyntheticComment.new(BareDirectiveRange.new(buffer, first, last), "##{line}")
      end

      def synthetic_comment(buffer, text, from, to)
        SyntheticComment.new(range_from_bytes(buffer, from, to), text)
      end

      def append_ruby_comments(comments, tokens, original)
        return unless tokens.any? { |token| token.value.include?("rubocop:") }

        code = ruby_comment_projection(tokens, original.path)
        ruby_comment_locations(code, tokens).each do |start_byte, end_byte|
          next unless raw_source.byteslice(start_byte...end_byte).include?("rubocop:")

          comments << ::Parser::Source::Comment.new(range_from_bytes(original.buffer, start_byte, end_byte))
        end
      end

      def ruby_comment_projection(tokens, path)
        code = ::Herb.extract_ruby(raw_source, erb_openers: TemplateSource.erb_openers(path)).b
        # Restore standalone Ruby comment tags that the extractor masks on shared lines.
        tokens.each { |token| code[token.range.from...token.range.to] = token.value.b }
        code
      end

      def ruby_comment_locations(code, tokens)
        loop do
          spans = Prism.parse_comments(code.dup.force_encoding(raw_source.encoding)).filter_map do |comment|
            ruby_comment_span(comment, tokens) if comment.is_a?(Prism::InlineComment)
          end
          boundaries = hidden_ruby_boundaries(code, spans)
          return spans if boundaries.empty?

          boundaries.each { |position| code.setbyte(position, 10) }
        end
      end

      # A Ruby line comment ends at its ERB boundary even if another tag follows on that line.
      def hidden_ruby_boundaries(code, spans)
        spans.filter_map do |_, tag_end, comment_end|
          tag_end if tag_end < comment_end && code.byteslice(tag_end...comment_end).match?(/[^\s;]/)
        end
      end

      def ruby_comment_span(comment, tokens)
        location = comment.location
        start_byte = location.start_offset
        token = tokens.bsearch { |candidate| candidate.range.to > start_byte }
        return unless token && token.range.from <= start_byte

        [start_byte, [location.end_offset, token.range.to].min, location.end_offset]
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
