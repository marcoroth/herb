# frozen_string_literal: true

module RuboCop
  module Cop
    module Herb
      # Checks for anonymous rest, keyword rest and block parameters in method definitions.
      #
      # Tapioca before v0.20.0 cannot match the types of anonymous parameters in
      # RBS-translated signatures, and generates gem RBIs that Sorbet rejects.
      #
      # @example
      #   # bad
      #   def parse(source, **)
      #   def channel(name, &)
      #
      #   # good
      #   def parse(source, **_options)
      #   def channel(name, &block)
      #
      class AnonymousParameters < Base
        MSG = "Name the `%<parameter>s` parameter. Tapioca before v0.20.0 generates invalid RBIs for anonymous parameters."

        ANONYMOUS_TYPES = [:restarg, :kwrestarg, :blockarg].freeze

        def on_def(node)
          node.arguments.each do |argument|
            next unless ANONYMOUS_TYPES.include?(argument.type)
            next if argument.name

            add_offense(argument, message: format(MSG, parameter: argument.source))
          end
        end

        alias on_defs on_def
      end
    end
  end
end
