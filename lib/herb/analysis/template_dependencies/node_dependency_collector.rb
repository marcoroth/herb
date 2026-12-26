# frozen_string_literal: true

require "prism"

require_relative "../../ruby_program"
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

        def initialize(state, helper_registry, custom_helpers, conditions_only: false)
          super()

          @state = state
          @conditions_only = conditions_only
          @helper_registry = helper_registry
          @custom_helpers = custom_helpers
          @affected = [] #: Array[Hash[Symbol, untyped]]
          @aliases = Set[state] #: Set[String]
          @path = [] #: Array[Integer]
          @child_index = [] #: Array[Integer]
          @subject = nil #: String?
          @document = nil #: untyped
        end

        def visit_document_node(node)
          @document = node

          visit_children_with_paths(node.children)
        end

        def visit_html_element_node(node)
          visit(node.open_tag) if node.open_tag

          visit_children_with_paths(node.body)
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
          outer = @subject
          @subject = own_expression(node)

          check_block_for_state(node, :conditional)
        ensure
          @subject = outer
        end

        def visit_erb_in_node(node)
          check_pattern(node)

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
          all_content = @conditions_only ? Array(own_expression(node)) : collect_all_expressions(node)

          if all_content.any? { |code| references_state?(code) }
            location = node.location
            condition = node.content&.value&.strip

            @affected << {
              node_path: @path.dup,
              type: type,
              expression: condition,
              location: location ? "#{location.start.line}:#{location.start.column}" : nil
            }
          end

          visit_branching_node(node)
        end

        def visit_branching_node(node)
          outer = @aliases.dup

          @aliases.merge(bindings_for(node))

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
        ensure
          @aliases.replace(outer) if outer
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

        def bindings_for(node)
          return pattern_bindings_for(node) if node.is_a?(Herb::AST::ERBInNode)
          return [] unless references_state?(own_expression(node))

          block_parameters(node) - @aliases.to_a
        end

        def block_parameters(node)
          return [] unless node.respond_to?(:block_arguments)

          node.block_arguments.filter_map { |argument| argument.name&.value }
        end

        def pattern_bindings_for(node)
          return [] unless references_state?(@subject)

          pattern_variables(pattern_of(node)) - @aliases.to_a
        end

        def pattern_variables(pattern)
          return [] unless pattern

          RubyReference.descendants(pattern).grep(Prism::LocalVariableTargetNode).map { |target| target.name.to_s }
        end

        def pattern_of(node)
          resolved = ruby_program&.resolve(node.content&.location)&.nodes&.first

          resolved.is_a?(Prism::InNode) ? resolved.pattern : resolved
        end

        def ruby_program
          return @ruby_program if defined?(@ruby_program)

          @ruby_program = @document && ::Herb::RubyProgram.for(@document)
        end

        def guard_of(pattern)
          pattern.predicate if pattern.is_a?(Prism::IfNode) || pattern.is_a?(Prism::UnlessNode)
        end

        def check_pattern(node)
          pattern = pattern_of(node)

          return check_erb_expression(node, :expression) unless pattern

          guard = guard_of(pattern)
          bound = @aliases | pattern_bindings_for(node)

          return unless reads_any?(pattern, @aliases) || (guard && reads_any?(guard, bound))

          record_expression(node, :expression)
        end

        def reads_any?(ruby_node, names)
          names.any? { |name| RubyReference.read_in?(ruby_node, name) }
        end

        def own_expression(node)
          return nil unless node.respond_to?(:content)

          value = node.content&.value&.strip

          value unless value.nil? || value.empty?
        end

        def collect_all_expressions(node)
          expressions = [] #: Array[String]

          if node.respond_to?(:content) && node.content
            value = node.content.respond_to?(:value) ? node.content.value&.strip : nil

            expressions << value if value && !value.empty? # steep:ignore
          end

          children = node.respond_to?(:child_nodes) ? node.child_nodes.compact : [] # steep:ignore
          children.each { |child| expressions.concat(collect_all_expressions(child)) }

          expressions
        end

        def check_erb_expression(node, type)
          code = node.content&.value&.strip
          return unless code

          record_expression(node, type) if references_state?(code)
        end

        def record_expression(node, type)
          location = node.location

          @affected << {
            node_path: @path.dup,
            type: type,
            expression: own_expression(node),
            location: location ? "#{location.start.line}:#{location.start.column}" : nil
          }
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

              location = value_child.location # steep:ignore

              @affected << {
                node_path: path.dup,
                type: :attribute_value,
                attribute: attribute_name,
                expression: code,
                location: location ? "#{location.start.line}:#{location.start.column}" : nil
              }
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
