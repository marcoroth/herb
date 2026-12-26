# frozen_string_literal: true

require "prism"

require_relative "../ruby_reference"

module Herb
  module Analysis
    class TemplateDependencies
      class NodeDependencyCollector < ::Herb::Visitor
        BRANCH_BODY_PROPERTIES = [:statements, :body, :children, :conditions].freeze #: Array[Symbol]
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
        end

        def visit_document_node(node)
          visit_children_with_paths(node.children)
        end

        def visit_html_element_node(node)
          visit(node.open_tag) if node.open_tag

          with_bindings(node) { visit_children_with_paths(node.body) }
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

          visit_branching_node(node)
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

          children.each_with_index do |child, index|
            @path.push(index)
            visit(child)
            @path.pop
          end
        end

        def check_block_for_state(node, type)
          record_expression(node, type) if @conditions_only ? reads_state?(node) : reads_state_within?(node)

          visit_branching_node(node)
        end

        def visit_branching_node(node)
          with_bindings(node) do
            BRANCH_BODY_PROPERTIES.each do |property|
              next unless node.respond_to?(property)

              visit_children_with_paths(node.send(property))
            end

            BRANCH_CONTINUATION_PROPERTIES.each do |property|
              next unless node.respond_to?(property)

              child = node.send(property)
              next unless child

              visit(child)
            end
          end
        end

        #: (untyped) { () -> untyped } -> untyped
        def with_bindings(node)
          outer = [@aliases.dup, @rebound, @subject_read]

          @subject_read = reads_state?(node) if node.is_a?(Herb::AST::ERBCaseMatchNode)

          bind_names(opener_of(node))

          yield
        ensure
          @aliases, @rebound, @subject_read = outer if outer
        end

        def opener_of(node)
          return node unless node.is_a?(Herb::AST::HTMLElementNode)

          node.open_tag.is_a?(Herb::AST::ERBOpenTagNode) ? node.open_tag : node
        end

        def bind_names(opener)
          names = bound_names(opener)

          return if names.empty?

          read = opener.is_a?(Herb::AST::ERBInNode) ? @subject_read : reads_state?(opener)

          @rebound = read if names.include?(@state)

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

          @subject_read && node.is_a?(Herb::AST::ERBInNode) && reads_any?(tag.guard_reads, tag.names)
        end

        def reads_any?(reads, names)
          names.any? { |name| RubyReference.any_named?(reads, name) }
        end

        def reads_state_within?(node)
          return true if reads_state?(node)
          return false unless node.respond_to?(:child_nodes)
          return true if node.is_a?(Herb::AST::HTMLElementNode) && node.open_tag && reads_state_within?(node.open_tag)

          with_bindings(node) { node.child_nodes.compact.any? { |child| reads_state_within?(child) } }
        end

        def bind_assignments(node)
          code = node.content&.value&.strip

          return unless code

          assigned_names(code).each { |name| @aliases.add(name) }
        end

        def assigned_names(code)
          result = Prism.parse(code)

          return [] if result.errors.any?

          names = [] #: Array[String]
          collect_assignments(result.value, names)

          names
        end

        def collect_assignments(node, names)
          if ASSIGNMENT_NODES.any? { |type| node.is_a?(type) }
            right = right_hand_side(node)

            names << node.name.to_s if right && references_state?(right)
          end

          node.child_nodes.compact.each { |child| collect_assignments(child, names) }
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
