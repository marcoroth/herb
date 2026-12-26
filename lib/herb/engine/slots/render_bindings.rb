# frozen_string_literal: true
# typed: true

require "prism"

require_relative "state_kinds"

module Herb
  class Engine
    module Slots
      # Reads the `state:` entries off a render call and answers the call without them.
      #
      # The parser already took the hash apart into one declaration node per entry, with the
      # kind it would give a `herb:state` default, so a value the parser calls bare is a
      # candidate for a binding to one of the caller's states and anything else is a seed.
      # The splice works on the argument's location, turned into an index into the tag's
      # content, so the stripped call is the original source minus exactly the `state:`
      # argument, the comma that carried it and the comments next to that comma.
      #
      module RenderBindings
        BARE_IDENTIFIER = /\A[a-z_][a-zA-Z0-9_]*\z/ #: Regexp
        SPLAT = "**" #: String

        TRIVIA = [:COMMENT, :EMBDOC_BEGIN, :EMBDOC_LINE, :EMBDOC_END, :NEWLINE, :IGNORED_NEWLINE, :EOF].freeze #: Array[Symbol]

        REFUSED = {
          float: "Ruby and JavaScript disagree on how to print a float, so the server and the client would render different text.",
          array: "A list on the page is a collection of items, not one state holding many values.",
          hash: "A state holds one value the client can write and read back.",
        }.freeze #: Hash[Symbol, String]

        Entry = Data.define(
          :name,      #: String
          :source,    #: String
          :candidate, #: String?
          :kind,      #: Symbol
          :location   #: Herb::Location?
        )

        Analysis = Data.define(
          :entries,  #: Array[Entry]
          :stripped, #: String
          :problems  #: Array[[String, String, Herb::Location?]]
        )

        #: (untyped) -> Analysis?
        def self.analyze(node)
          keywords = node.keywords
          token = node.content
          span = keywords&.state_location

          return nil unless keywords && token && span

          stripped = strip(token, span)

          return nil unless stripped

          entries = [] #: Array[Entry]
          problems = [] #: Array[[String, String, Herb::Location?]]

          keywords.state.each { |state| collect(state, entries, problems) }

          Analysis.new(entries: entries, stripped: stripped, problems: problems)
        end

        #: (untyped, Array[Entry], Array[[String, String, Herb::Location?]]) -> void
        def self.collect(state, entries, problems)
          name = state.name&.value.to_s
          location = state.location

          if name.start_with?(SPLAT)
            problems << ["`state:` spells every binding out as `name: value`, and `#{name}` hides which states it binds.", "Write the states out one by one.", location]

            return
          end

          unless BARE_IDENTIFIER.match?(name)
            problems << ["`#{name}` is not a state name.", "Name each state with a symbol key, like `open: modal_open`.", location]

            return
          end

          if entries.any? { |entry| entry.name == name }
            problems << ["`state:` binds `#{name}` twice.", "Keep one entry for `#{name}`.", location]

            return
          end

          source = state.default_value&.content.to_s
          bare = state.kind == "bare" && BARE_IDENTIFIER.match?(source)
          refused = state.kind.to_s.to_sym

          entries << Entry.new(
            name: name,
            source: source,
            candidate: bare ? source : nil,
            kind: StateKinds::NODE[state.kind] || (REFUSED.key?(refused) ? refused : :seeded),
            location: location
          )
        end

        #: (untyped, Herb::Location) -> String?
        def self.strip(token, span)
          value = token.value
          from = index_in(token, span.start)
          to = index_in(token, span.end)

          return nil unless from && to && from <= to && to <= value.length

          tokens = significant_tokens(value)
          leading = tokens.select { |found| found.location.end_character_offset <= from }
          trailing = tokens.select { |found| found.location.start_character_offset >= to }

          if trailing.first&.type == :COMMA
            to = trailing[1]&.location&.start_character_offset || value.length
          elsif leading.last&.type == :COMMA
            from = leading.fetch(-2).location.end_character_offset
          end

          value[0...from].to_s + value[to..].to_s
        end

        #: (String) -> Array[untyped]
        def self.significant_tokens(source)
          tokens = Prism.lex(source).value.map(&:first)

          tokens.reject { |token| TRIVIA.include?(token.type) }.sort_by { |token| token.location.start_offset }
        end

        #: (untyped, Herb::Position) -> Integer?
        def self.index_in(token, position)
          start = token.location&.start

          return nil unless start
          return nil if position.line < start.line

          lines = token.value.lines
          skipped = position.line - start.line

          return nil if skipped > lines.length

          column = skipped.zero? ? position.column - start.column : position.column

          return nil if column.negative?

          lines.first(skipped).sum(&:length) + column
        end

        private_class_method :collect, :strip, :significant_tokens, :index_in
      end
    end
  end
end
