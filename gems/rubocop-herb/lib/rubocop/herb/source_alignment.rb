# frozen_string_literal: true

module RuboCop
  module Herb
    # Aligns `Herb.extract_ruby` byte offsets to character offsets and identifies per-tag Ruby ranges.
    module SourceAlignment
      module_function

      def normalize_newlines(text)
        return text unless text.include?("\r\n")

        text.b.gsub("\r\n", "\n").force_encoding(text.encoding)
      end

      # `Herb.extract_ruby` preserves byte positions; RuboCop addresses characters. Collapse each
      # masked multibyte character to one space and keep every newline so lines stay aligned.
      def align(template, extracted)
        return extracted unless template.valid_encoding?
        return extracted if template.ascii_only? && extracted.count("\n") == template.count("\n")

        bytes = extracted.b
        position = 0
        result = String.new(encoding: template.encoding)

        template.each_char do |char|
          result << aligned_char(char, bytes.byteslice(position, char.bytesize))
          position += char.bytesize
        end

        result
      end

      # Ruby characters are the non-whitespace template characters that survive extraction. ERB
      # delimiters never survive, so they split the template into one range per tag.
      def ruby_ranges(template, code)
        unless template.valid_encoding? && !template.ascii_only?
          template = template.b
          code = code.b
        end

        ranges = []
        range = nil
        code_chars = code.chars

        template.each_char.with_index do |char, index|
          range = update_ruby_range(ranges, range, char, code_chars[index], index)
        end

        ranges << range if range
        ranges
      end

      def update_ruby_range(ranges, range, char, code_char, index)
        return range if char.match?(/\s/)
        return (range&.begin || index)...(index + 1) if char == code_char

        ranges << range if range
        nil
      end
      private_class_method :update_ruby_range

      # Keep ASCII from Herb's extraction (including inserted tag separators); collapse masked
      # multibyte markup characters so RuboCop's character positions still match the template.
      def aligned_char(char, slice)
        return char if char == "\n" || slice == char.b

        char.ascii_only? ? slice : " "
      end
    end
  end
end
