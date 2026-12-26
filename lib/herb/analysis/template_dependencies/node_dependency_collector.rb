# frozen_string_literal: true

require "prism"

require_relative "../ruby_reference"

module Herb
  module Analysis
    class TemplateDependencies
      class NodeDependencyCollector < ::Herb::Visitor
        Flow = Data.define(
          :aliases, #: Set[String]
          :rebound  #: bool
        )

        BRANCH_BODY_PROPERTIES = [:statements, :body].freeze #: Array[Symbol]
        EXCLUSIVE_BRANCH_NODES = [
          Herb::AST::ERBIfNode,
          Herb::AST::ERBUnlessNode,
          Herb::AST::ERBCaseNode,
          Herb::AST::ERBCaseMatchNode
        ].freeze #: Array[untyped]
        BRANCH_CONTINUATION_PROPERTIES = [:subsequent, :else_clause, :rescue_clause, :ensure_clause].freeze #: Array[Symbol]
        ASSIGNMENT_NODES = [
          Prism::LocalVariableWriteNode,
          Prism::LocalVariableOrWriteNode,
          Prism::LocalVariableAndWriteNode,
          Prism::LocalVariableOperatorWriteNode,
        ].freeze #: Array[untyped]

        attr_reader :affected

        def initialize(state, helper_registry, custom_helpers, conditions_only: false, tag_bindings: nil)
          super()

          @state = state
          @conditions_only = conditions_only
          @helper_registry = helper_registry
          @custom_helpers = custom_helpers
          @affected = [] #: Array[Hash[Symbol, untyped]]
          @aliases = Set[state] #: Set[String]
          @path = [] #: Array[Integer]
          @child_index = [] #: Array[Integer]
          @tag_bindings = tag_bindings
          @subject_read = false #: bool
          @rebound = false #: bool
          @locals = Set.new #: Set[String]
        end

        def visit_document_node(node)
          visit_children_with_paths(node.children)
        end

        def visit_html_element_node(node)
          visit(node.open_tag) if node.open_tag

          return visit_children_with_paths(node.body) unless node.open_tag.is_a?(Herb::AST::ERBOpenTagNode)

          within_block(node.open_tag) { visit_children_with_paths(node.body) }
        end

        def visit_html_open_tag_node(node)
          node.child_nodes.each do |child|
            check_attribute(child, @path.dup) if child.is_a?(Herb::AST::HTMLAttributeNode)
          end
        end

        def visit_erb_content_node(node)
          check_erb_expression(node, :text_content)

          bind_assignments(node)
        end

        def visit_erb_if_node(node)
          check_block_for_state(node, :conditional)
        end

        def visit_erb_unless_node(node)
          check_block_for_state(node, :conditional)
        end

        def visit_erb_case_node(node)
          check_block_for_state(node, :conditional)
        end

        def visit_erb_case_match_node(node)
          check_block_for_state(node, :conditional)
        end

        def visit_erb_in_node(node)
          check_erb_expression(node, :expression)

          bind_names(node)
          visit_children_with_paths(node.statements)
        end

        def visit_erb_strict_locals_node(node)
          node.locals.each { |local| @locals << local.name.value if local.name }

          super
        end

        def visit_erb_node(node)
          check_erb_expression(node, :expression)
        end

        def visit_erb_render_node(node)
          check_erb_expression(node, :render)

          visit_branching_node(node)
        end

        def visit_erb_block_node(node)
          check_erb_expression(node, :expression)

          visit_branching_node(node)
        end

        def visit_erb_iteration_block_node(node)
          check_erb_expression(node, :iteration)

          visit_branching_node(node)
        end

        def visit_erb_while_node(node)
          check_erb_expression(node, :expression)

          visit_branching_node(node)
        end

        def visit_erb_until_node(node)
          check_erb_expression(node, :expression)

          visit_branching_node(node)
        end

        def visit_erb_for_node(node)
          check_erb_expression(node, :expression)

          visit_branching_node(node)
        end

        private

        def visit_children_with_paths(children)
          return unless children.is_a?(Array)

          children.each_with_index { |child, index| visit_child_with_path(child, index) }
        end

        def visit_child_with_path(child, index)
          @path.push(index)
          visit(child)
          @path.pop
        end

        def check_block_for_state(node, type)
          record_expression(node, type) if @conditions_only ? reads_state?(node) : reads_state_within?(node)

          visit_branching_node(node)
        end

        def visit_branching_node(node)
          return within_block(node) { visit_branches(node) } if node.respond_to?(:block_arguments)

          outer_subject = @subject_read
          @subject_read = reads_state?(node) if node.is_a?(Herb::AST::ERBCaseMatchNode)

          visit_branches(node)
        ensure
          @subject_read = outer_subject unless outer_subject.nil?
        end

        def visit_branches(node)
          before = flow

          bind_names(node) if node.is_a?(Herb::AST::ERBForNode)
          visit_children_with_paths(node.children) if node.respond_to?(:children)

          entered = flow
          starts = condition_starts(node, entered)
          outcomes = body_outcomes(node, entered) + condition_outcomes(node, starts)
          resumed = exclusive_branches?(node) ? starts.last : join([entered, *outcomes])

          continuations = continuations_of(node)
          outcomes += continuations.map { |child| outcome_of(resumed) { visit(child) } }
          outcomes << before unless always_enters_a_branch?(node, continuations)

          resume(join(outcomes))
        end

        def body_outcomes(node, entered)
          BRANCH_BODY_PROPERTIES.filter_map do |property|
            next unless node.respond_to?(property)

            outcome_of(entered) { visit_children_with_paths(node.send(property)) }
          end
        end

        def condition_starts(node, entered)
          conditions_of(node).reduce([entered]) do |starts, condition|
            unmatched = outcome_of(starts.last) { bind_names(condition) }

            starts + [join([starts.last, unmatched])]
          end
        end

        def condition_outcomes(node, starts)
          conditions_of(node).each_with_index.map do |condition, index|
            outcome_of(starts[index]) { visit_child_with_path(condition, index) }
          end
        end

        def conditions_of(node)
          node.respond_to?(:conditions) ? node.conditions : []
        end

        def continuations_of(node)
          BRANCH_CONTINUATION_PROPERTIES.filter_map { |property| node.send(property) if node.respond_to?(property) }
        end

        def exclusive_branches?(node)
          EXCLUSIVE_BRANCH_NODES.any? { |type| node.is_a?(type) }
        end

        def always_enters_a_branch?(node, continuations)
          return true if node.is_a?(Herb::AST::ERBCaseMatchNode)

          exclusive_branches?(node) && continuations.any?
        end

        #: () -> Flow
        def flow
          Flow.new(aliases: @aliases.dup, rebound: @rebound)
        end

        #: (Flow) -> void
        def resume(flow)
          @aliases = flow.aliases.dup
          @rebound = flow.rebound
        end

        #: (Array[Flow]) -> Flow
        def join(flows)
          Flow.new(aliases: flows.map(&:aliases).reduce(Set.new, :|), rebound: flows.any?(&:rebound))
        end

        #: (Flow) { () -> untyped } -> Flow
        def outcome_of(start)
          resume(start)
          yield

          flow
        end

        #: (untyped) { () -> untyped } -> void
        def within_block(opener)
          before = flow
          outer_locals = @locals.dup
          names = bound_names(opener)

          bind_names(opener)
          yield

          @aliases = before.aliases | (@aliases & (outer_locals - names))
          @rebound = before.rebound || (@rebound && !names.include?(@state))
          @locals = outer_locals
        end

        def bind_names(opener)
          names = bound_names(opener)

          return if names.empty?

          @locals.merge(names)

          read = opener.is_a?(Herb::AST::ERBInNode) ? @subject_read : reads_state?(opener)

          @rebound = true if names.include?(@state)

          read ? @aliases.merge(names) : @aliases.subtract(names)
        end

        def bound_names(node)
          tag = @tag_bindings&.for(node)

          return tag.names if tag

          node.respond_to?(:block_arguments) ? node.block_arguments.filter_map { |argument| argument.name&.value } : []
        end

        def reads_state?(node)
          tag = @tag_bindings&.for(node)

          return references_state?(own_expression(node)) unless tag

          return true if reads_any?(tag.reads, @aliases)

          tag.guard_reads.any? && reads_any?(tag.guard_reads, guard_aliases(tag))
        end

        def guard_aliases(tag)
          @subject_read ? @aliases | tag.names : @aliases - tag.names
        end

        def reads_any?(reads, names)
          names.any? { |name| RubyReference.any_named?(reads, name) }
        end

        def opener_of(node)
          return node unless node.is_a?(Herb::AST::HTMLElementNode)

          node.open_tag.is_a?(Herb::AST::ERBOpenTagNode) ? node.open_tag : node
        end

        def reads_state_within?(node)
          return true if reads_state?(node)
          return false unless node.respond_to?(:child_nodes)
          return true if node.is_a?(Herb::AST::HTMLElementNode) && node.open_tag && reads_state_within?(node.open_tag)

          before = flow
          outer_subject = @subject_read
          @subject_read = reads_state?(node) if node.is_a?(Herb::AST::ERBCaseMatchNode)

          bind_names(opener_of(node))

          node.child_nodes.compact.any? { |child| reads_state_within?(child) }
        ensure
          resume(before) if before
          @subject_read = outer_subject unless outer_subject.nil?
        end

        def bind_assignments(node)
          code = own_expression(node)

          return unless code

          assignments_in(code).each do |assignment|
            name = assignment.name.to_s
            right = right_hand_side(assignment)

            @locals << name
            @aliases << name if right && references_state?(right)
          end
        end

        def assignments_in(code)
          result = Prism.parse(code)

          return [] if result.errors.any?

          RubyReference.descendants(result.value).select { |node| ASSIGNMENT_NODES.any? { |type| node.is_a?(type) } }
        end

        def right_hand_side(node)
          return nil unless node.respond_to?(:value)

          value = node.value #: untyped

          value&.slice
        end

        def own_expression(node)
          return nil unless node.respond_to?(:content)

          content = node.content
          value = content.value&.strip if content.respond_to?(:value)

          value unless value.nil? || value.empty?
        end

        def check_erb_expression(node, type)
          record_expression(node, type) if reads_state?(node)
        end

        def record_expression(node, type)
          record(node, @path, type: type, expression: own_expression(node))
        end

        def record(node, path, **details)
          location = node.location

          entry = {
            node_path: path.dup,
            **details,
            location: location ? "#{location.start.line}:#{location.start.column}" : nil
          } #: Hash[Symbol, untyped]

          entry[:rebound] = true if @rebound

          @affected << entry
        end

        def check_attribute(attribute_node, path)
          attribute_name = nil

          attribute_node.child_nodes.each do |child|
            if child.is_a?(Herb::AST::HTMLAttributeNameNode)
              first = child.child_nodes&.first

              attribute_name = if first.respond_to?(:content)
                                 content = first.content # steep:ignore
                                 content.respond_to?(:value) ? content.value : content.to_s
                               end
            end

            next unless child.is_a?(Herb::AST::HTMLAttributeValueNode)

            child.child_nodes&.each do |value_child|
              next unless value_child.respond_to?(:content) && value_child.content # steep:ignore

              content = value_child.content # steep:ignore
              code = (content.respond_to?(:value) ? content.value : content.to_s).strip
              next unless code && !code.empty? && references_state?(code)

              record(value_child, path, type: :attribute_value, attribute: attribute_name, expression: code)
            end
          end
        end

        def references_state?(code)
          return false unless code

          @aliases.any? { |name| references_name?(code, name) }
        end

        def references_name?(code, name)
          RubyReference.references?(code, name)
        end
      end
    end
  end
end
