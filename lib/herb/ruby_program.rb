# frozen_string_literal: true
# typed: true

require "prism"

module Herb
  # Answers what Ruby a span of a template holds, out of the one Prism program the parser built
  # for the whole document. `extract_ruby` blanks the HTML in place, so a Prism byte offset and a
  # template byte offset are the same number, which is what lets a `Herb::Location` address Ruby.
  #
  #     program = Herb::RubyProgram.for(document)
  #     program.resolve(node.content.location)&.nodes #=> [#<Prism::CallNode>]
  #
  # The document has to have been parsed with the `prism_program` parser option, and `for` answers
  # `nil` when it was not. `Herb::Locate` is the same question asked of the HTML tree, and
  # `Herb::Analysis::RubyLocalsIndex::OffsetTable` walks the other way, from a Prism offset back
  # to a `Herb::Location`.
  #
  class RubyProgram
    Resolved = Data.define(
      :nodes,  #: Array[untyped]
      :offset, #: Integer
      :source  #: String
    )

    #: (untyped) -> RubyProgram?
    def self.for(document)
      return nil unless document.respond_to?(:source) && document.respond_to?(:deserialized_prism_node)

      source = document.source
      program = document.deserialized_prism_node

      return nil unless source.is_a?(String) && program

      new(source, program)
    end

    #: (String, untyped) -> void
    def initialize(source, program)
      @source = source
      @lines = [] #: Array[String]
      @starts = [0] #: Array[Integer]

      split_lines(source)

      @nodes = flatten(program)
    end

    #: (Herb::Location?) -> Resolved?
    def resolve(location)
      return nil unless location

      from = offset_of(location.start)
      to = offset_of(location.end)

      return nil unless from && to && from < to

      Resolved.new(nodes: enclosed(from, to), offset: from, source: @source.byteslice(from, to - from).to_s)
    end

    private

    #: (String) -> void
    def split_lines(source)
      binary = source.b

      loop do
        start = @starts.fetch(-1)

        break if start >= binary.bytesize

        line_break = binary.index(/\r\n|\r|\n/, start)
        finish = binary.bytesize
        finish = line_break + (binary.byteslice(line_break, 2) == "\r\n" ? 2 : 1) if line_break

        @lines << source.byteslice(start, finish - start).to_s
        @starts << finish
      end

      @lines << ""
    end

    #: (untyped) -> Array[untyped]
    def flatten(program)
      found = [] #: Array[untyped]
      queue = [program] #: Array[untyped]

      until queue.empty?
        node = queue.shift

        found << node unless node.is_a?(Prism::StatementsNode) || node.is_a?(Prism::ProgramNode)
        queue.concat(node.compact_child_nodes)
      end

      found.sort_by { |node| [node.location.start_offset, -node.location.end_offset] }
    end

    #: (Integer, Integer) -> Array[untyped]
    def enclosed(from, to)
      found = [] #: Array[untyped]
      index = @nodes.bsearch_index { |node| node.location.start_offset >= from } || @nodes.length
      reach = from

      while (node = @nodes[index])
        location = node.location

        break if location.start_offset >= to

        if location.start_offset >= reach && location.end_offset <= to
          found << node
          reach = location.end_offset
        end

        index += 1
      end

      found
    end

    #: (untyped) -> Integer?
    def offset_of(position)
      start = @starts[position.line - 1]
      line = @lines[position.line - 1]

      return nil unless start && line

      start + column_bytesize(line, position.column)
    end

    #: (String, Integer) -> Integer
    def column_bytesize(line, column)
      index = 0

      column.times do
        break if index >= line.bytesize

        index += sequence_length(line, index)
      end

      index
    end

    #: (String, Integer) -> Integer
    def sequence_length(line, index)
      length = lead_length(line.getbyte(index).to_i)

      return 1 if index + length > line.bytesize
      return 1 unless (1...length).all? { |offset| (line.getbyte(index + offset).to_i & 0xC0) == 0x80 }

      length
    end

    #: (Integer) -> Integer
    def lead_length(lead)
      if (lead & 0xE0) == 0xC0 then 2
      elsif (lead & 0xF0) == 0xE0 then 3
      elsif (lead & 0xF8) == 0xF0 then 4
      else 1
      end
    end
  end
end
