# frozen_string_literal: true

require "set"

module Herb
  module Analysis
    class TemplateDependencies
      class DependencyCollector < ::Herb::Visitor
        attr_reader :instance_variables, :constants, :locals_declared, :locals_received, :helper_calls, :unknown_calls, :render_calls

        def initialize(helper_registry, custom_helpers, prescanned_locals = Set.new)
          super()

          @helper_registry = helper_registry
          @custom_helpers = custom_helpers
          @instance_variables = Set.new
          @constants = Set.new
          @locals_declared = Set.new
          @locals_received = {} #: Hash[String, String]
          @helper_calls = Set.new
          @unknown_calls = Set.new
          @known_locals = prescanned_locals.dup
          @render_calls = [] #: Array[Hash[Symbol, untyped]]
          @blocks = [] #: Array[Hash[Symbol, untyped]]
        end

        def visit_erb_iteration_block_node(node)
          within_block(node, iterating: true) { super }
        end

        def visit_erb_block_node(node)
          within_block(node, iterating: false) { super }
        end

        def visit_erb_node(node)
          return if node.tag_opening&.value&.start_with?("<%#")

          analyze_erb_node(node)
        end

        def visit_erb_render_node(node)
          locals = {} #: Hash[String, String]

          node.keywords&.locals&.each do |local|
            name = local.name&.value
            value = local.value&.content

            next unless name && value

            value = name if value == "#{name}:"
            @locals_received[name] = value
            locals[name] = value

            analyze_ruby_expression(value)
          end

          if node.static_partial?
            @render_calls << {
              partial: node.partial_path,
              locals: locals,
              collection: node.keywords&.collection&.value,
              as_name: node.keywords&.as_name&.value&.strip&.delete_prefix(":")&.delete_prefix('"')&.delete_suffix('"'),
              within: @blocks.map(&:dup)
            }
          end

          if node.keywords&.collection
            analyze_ruby_expression(node.keywords.collection.value)
          end

          super
        end

        def visit_erb_strict_locals_node(node)
          node.locals&.each do |param|
            @locals_declared.add(param.name&.value) if param.name&.value
            @known_locals.add(param.name&.value) if param.name&.value
          end

          super
        end

        private

        def analyze_erb_node(erb_node)
          prism_node = erb_node.deserialized_prism_node if erb_node.respond_to?(:deserialized_prism_node)

          if prism_node
            walk_prism_node(prism_node)
          else
            analyze_ruby_expression(erb_node.content&.value&.strip)
          end
        rescue StandardError
          nil
        end

        #: (untyped, iterating: bool) { () -> void } -> void
        def within_block(node, iterating:)
          expression = node.content&.value&.strip

          @blocks.push({ expression: expression, parameters: block_parameters(expression), iterating: iterating })

          yield
        ensure
          @blocks.pop
        end

        def block_parameters(code)
          return [] unless code

          require "prism"

          result = Prism.parse("#{code}\nend")

          return [] if result.errors.any?

          names = [] #: Array[String]
          collect_parameters(result.value, names)

          names
        end

        def collect_parameters(node, names)
          names << node.name.to_s if node.is_a?(Prism::RequiredParameterNode) || node.is_a?(Prism::BlockParameterNode)

          node.child_nodes.compact.each { |child| collect_parameters(child, names) }
        end

        def analyze_ruby_expression(code)
          return if code.nil? || code.empty?

          require "prism"

          result = Prism.parse(code)
          return if result.errors.any?

          walk_prism_node(result.value)
        rescue StandardError
          nil
        end

        def walk_prism_node(node)
          case node
          when Prism::InstanceVariableReadNode
            @instance_variables.add(node.name.to_s)
          when Prism::LocalVariableWriteNode,
              Prism::LocalVariableOrWriteNode,
              Prism::LocalVariableAndWriteNode,
              Prism::LocalVariableOperatorWriteNode
            @known_locals.add(node.name.to_s)
          when Prism::BlockParameterNode, Prism::RequiredParameterNode
            @known_locals.add(node.name.to_s)
          when Prism::ConstantReadNode
          when Prism::CallNode
            check_call_node(node)
          when Prism::LocalVariableReadNode
            @known_locals.add(node.name.to_s)
          end

          node.child_nodes.compact.each { |child| walk_prism_node(child) }
        end

        def check_call_node(node)
          name = node.name.to_s

          if node.receiver.nil?
            if @helper_registry.include?(name)
              @helper_calls.add(name)
            elsif @custom_helpers.include?(name)
              @helper_calls.add(name)
            elsif name == "render"
            elsif !@known_locals.include?(name) && !@locals_received.key?(name) && !@locals_declared.include?(name)
              @unknown_calls.add(name)
            end
          elsif node.receiver.is_a?(Prism::ConstantReadNode)
            @constants.add("#{node.receiver.name}.#{name}")
          end
        end
      end
    end
  end
end
