# frozen_string_literal: true

module RuboCop
  module Herb
    # Aligns `Herb.extract_ruby` byte offsets to character offsets and identifies per-tag Ruby ranges.
    module SourceAlignment
      NEWLINE_BYTE = 10
      SPACE_BYTE = 32
      ASCII_CONTROL_WS_START = 9
      ASCII_CONTROL_WS_END = 13
      NON_ASCII = /[^\x00-\x7F]/
      NON_ASCII_OR_NEWLINE = /[^\x00-\x7F]|\n/

      module_function

      # `Herb.extract_ruby` preserves byte positions; RuboCop addresses characters. Collapse each
      # masked multibyte character to one space and keep every newline so lines stay aligned.
      def align(template, extracted)
        return extracted unless template.valid_encoding?

        ascii = template.ascii_only?
        same_lines = extracted.count("\n") == template.count("\n")
        return extracted if ascii && same_lines
        return align_non_utf8(template, extracted) unless template.encoding == Encoding::UTF_8

        pattern = alignment_pattern(ascii, same_lines)
        align_pattern(template, extracted, pattern)
      end

      # Ruby characters are the non-whitespace template characters that survive extraction. ERB
      # delimiters never survive, so they split the template into one range per tag.
      def ruby_ranges(template, code)
        if template.ascii_only? || !template.valid_encoding?
          ascii_ruby_ranges(template, code)
        else
          multibyte_ruby_ranges(template, code)
        end
      end

      def align_non_utf8(template, extracted)
        result = String.new(encoding: template.encoding)
        pos = 0
        template.each_char do |char|
          slice = extracted.byteslice(pos, char.bytesize)
          result << (char == "\n" || slice == char.b ? char : " ")
          pos += char.bytesize
        end
        result
      end

      def alignment_pattern(ascii, same_lines)
        return "\n" if ascii
        return NON_ASCII if same_lines

        NON_ASCII_OR_NEWLINE
      end

      def align_pattern(template, extracted, pattern)
        result = +""
        pos = 0

        while (match_pos = template.byteindex(pattern, pos))
          result << extracted.byteslice(pos, match_pos - pos) if match_pos > pos
          pos = append_aligned_char(result, template, extracted, match_pos)
        end

        result << extracted.byteslice(pos..) if pos < template.bytesize
        result
      end

      def append_aligned_char(result, template, extracted, pos)
        lead_byte = template.getbyte(pos)
        if lead_byte == NEWLINE_BYTE
          result << "\n"
          return pos + 1
        end

        char_bytes = utf8_char_bytesize(lead_byte)
        slice = extracted.byteslice(pos, char_bytes)
        result << (slice == template.byteslice(pos, char_bytes) ? slice : " ")
        pos + char_bytes
      end

      def utf8_char_bytesize(lead_byte)
        return 2 if lead_byte < 0xE0
        return 3 if lead_byte < 0xF0

        4
      end

      def ascii_ruby_ranges(template, code)
        ranges = []
        start = finish = nil

        template.bytesize.times do |index|
          byte = template.getbyte(index)
          next if byte == SPACE_BYTE || byte.between?(ASCII_CONTROL_WS_START, ASCII_CONTROL_WS_END)

          if byte == code.getbyte(index)
            start ||= index
            finish = index + 1
          elsif start
            ranges << (start...finish)
            start = nil
          end
        end

        ranges << (start...finish) if start
        ranges
      end

      def multibyte_ruby_ranges(template, code)
        ranges = []
        start = finish = nil
        code_chars = code.chars

        template.each_char.with_index do |char, index|
          next if char.match?(/\s/)

          if char == code_chars[index]
            start ||= index
            finish = index + 1
          elsif start
            ranges << (start...finish)
            start = nil
          end
        end

        ranges << (start...finish) if start
        ranges
      end

      private_class_method :align_non_utf8, :alignment_pattern, :align_pattern, :append_aligned_char,
                           :utf8_char_bytesize, :ascii_ruby_ranges, :multibyte_ruby_ranges
    end
  end
end
