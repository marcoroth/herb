# frozen_string_literal: true
# typed: true

require "prism"

module Herb
  class Engine
    module Slots
      # Cuts an argument out of a render call, along with its comma and the comments next to it.
      #
      # The comma comes from the tokens Prism reads, so one inside a comment or a string does not
      # count. The body of a heredoc that starts ahead of the argument stays on the lines below
      # its opener.
      #
      module RenderSplice
        TRIVIA = [:COMMENT, :EMBDOC_BEGIN, :EMBDOC_LINE, :EMBDOC_END, :NEWLINE, :IGNORED_NEWLINE, :EOF].freeze #: Array[Symbol]

        #: (String, Integer, Integer) -> String
        def self.without(source, from, to)
          tokens, bodies = scan(source)
          leading = tokens.select { |found| found.location.end_character_offset <= from }
          trailing = tokens.select { |found| found.location.start_character_offset >= to }

          if trailing.first&.type == :COMMA
            following = trailing[1]&.location&.start_character_offset || source.length

            return source[0...from].to_s + heredoc_text(source, bodies, to, following) + source[following..].to_s
          end

          return source[0...from].to_s + source[to..].to_s unless leading.last&.type == :COMMA

          previous = leading.fetch(-2).location.end_character_offset
          heredocs = heredoc_text(source, bodies, previous, from)
          after = source[to..].to_s

          return source[0...previous].to_s + after if heredocs.empty?

          line, _, rest = after.sub(/\A\s*\n/, "").partition("\n")

          source[0...previous].to_s + line.rstrip + heredocs + rest
        end

        #: (String) -> [Array[untyped], Array[::Range[Integer]]]
        def self.scan(source)
          tokens = [] #: Array[untyped]
          bodies = [] #: Array[::Range[Integer]]
          depth = 0
          start = -1

          Prism.lex(source).value.map(&:first).each do |token|
            location = token.location

            if depth.positive?
              start = location.start_character_offset if start.negative?
            elsif !TRIVIA.include?(token.type)
              tokens << token
            end

            depth += 1 if token.type == :HEREDOC_START

            next unless token.type == :HEREDOC_END

            depth -= 1

            next unless depth.zero?

            bodies << (start...location.end_character_offset)
            start = -1
          end

          [tokens.sort_by { |token| token.location.start_offset }, bodies]
        end

        #: (String, Array[::Range[Integer]], Integer, Integer) -> String
        def self.heredoc_text(source, bodies, from, to)
          texts = bodies.select { |body| body.begin >= from && body.end <= to }.map { |body| source[body].to_s }

          texts.empty? ? "" : "\n#{texts.join}"
        end

        private_class_method :scan, :heredoc_text
      end
    end
  end
end
