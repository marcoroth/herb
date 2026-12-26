# frozen_string_literal: true

require "prism"

require_relative "../../ruby_program"
require_relative "../ruby_reference"

module Herb
  module Analysis
    class TemplateDependencies
      # Says which names the opening tag of a body reads and which it binds for that body:
      #
      #     <% posts.each do |post| %>        reads `posts`, binds `post`
      #     <% in {tags:} if tags.any? %>     binds `tags`, and its guard reads `tags`
      #
      # Every state of a template asks about the same tags, so an answer is kept per node.
      #
      class TagBindings
        Tag = Data.define(
          :reads,       #: Array[untyped]
          :guard_reads, #: Array[untyped]
          :names        #: Array[String]
        )

        BINDING_NODES = [
          Herb::AST::ERBInNode,
          Herb::AST::ERBForNode,
          Herb::AST::ERBCaseMatchNode,
          Herb::AST::ERBOpenTagNode
        ].freeze #: Array[untyped]

        #: (untyped, String?) -> void
        def initialize(document, source)
          @document = document
          @source = source
          @tags = {} #: Hash[untyped, Tag?]
          @tags.compare_by_identity
        end

        #: (untyped) -> Tag?
        def for(node)
          return nil unless binding?(node)

          @tags.fetch(node) { @tags[node] = build(node) }
        end

        private

        #: (untyped) -> bool
        def binding?(node)
          node.respond_to?(:block_arguments) || BINDING_NODES.any? { |type| node.is_a?(type) }
        end

        #: (untyped) -> Tag?
        def build(node)
          ruby_nodes = ruby_in(node)

          return nil if ruby_nodes.empty?

          guards = node.is_a?(Herb::AST::ERBInNode) ? guards_of(ruby_nodes) : [] #: Array[untyped]
          unguarded = guards.any? ? without_guards(ruby_nodes) : ruby_nodes

          Tag.new(
            reads: unguarded.flat_map { |ruby_node| RubyReference.reads_in(ruby_node) },
            guard_reads: guards.flat_map { |guard| RubyReference.reads_in(guard) },
            names: names_bound_by(node, unguarded)
          )
        end

        #: (untyped) -> Array[untyped]
        def ruby_in(node)
          nodes = ruby_program&.resolve(node.content&.location)&.nodes || [] #: Array[untyped]

          nodes.map { |ruby_node| ruby_node.is_a?(Prism::InNode) ? ruby_node.pattern : ruby_node }
        end

        #: () -> RubyProgram?
        def ruby_program
          return @ruby_program if defined?(@ruby_program)

          @ruby_program = ::Herb::RubyProgram.for(@document) || program_from_source
        end

        #: () -> RubyProgram?
        def program_from_source
          source = @source

          ::Herb::RubyProgram.for(::Herb.parse(source, prism_program: true).value) if source
        end

        #: (Array[untyped]) -> Array[untyped]
        def guards_of(patterns)
          patterns.filter_map { |pattern| pattern.predicate if guarded?(pattern) }
        end

        #: (Array[untyped]) -> Array[untyped]
        def without_guards(patterns)
          patterns.flat_map { |pattern| guarded?(pattern) ? pattern.statements.body : [pattern] }
        end

        #: (untyped) -> bool
        def guarded?(pattern)
          pattern.is_a?(Prism::IfNode) || pattern.is_a?(Prism::UnlessNode)
        end

        #: (untyped, Array[untyped]) -> Array[String]
        def names_bound_by(node, ruby_nodes)
          binding_nodes = case node
                          when Herb::AST::ERBInNode then ruby_nodes
                          when Herb::AST::ERBForNode then ruby_nodes.take(1)
                          else ruby_nodes.grep(Prism::BlockParametersNode)
                          end

          binding_nodes.flat_map { |binding_node| RubyReference.declared_in(binding_node) }
        end
      end
    end
  end
end
