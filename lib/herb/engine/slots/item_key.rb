# frozen_string_literal: true

require "prism"

module Herb
  class Engine
    module Slots
      # Where a keyed collection evaluates its key. Every item opens with a marker carrying the key,
      # so the key is written before anything in the item renders. A key that reads a local the loop
      # body assigns needs that assignment to run first:
      #
      #     <% items.each do |item| %>
      #       <% record = item.record %>
      #       <li id="row-<%= record.id %>">...</li>
      #     <% end %>
      #
      # Assignments that lead the body render nothing, so the item opens after them and the key reads
      # what they assigned. Whitespace before them still renders inside the item, and every line keeps
      # its number. An assignment after the item has started rendering comes too late, and a key
      # reading it is refused at compile time.
      #
      module ItemKey
        ASSIGNMENTS = [
          Prism::LocalVariableWriteNode,
          Prism::LocalVariableOperatorWriteNode,
          Prism::LocalVariableOrWriteNode,
          Prism::LocalVariableAndWriteNode
        ].freeze #: Array[Class]

        #: (String) -> Array[String]
        def self.reads(expression)
          events = [] #: Array[[Integer, Symbol, String]]

          collect_accesses(Prism.parse(expression).value, nil, events)

          first = {} #: Hash[String, Symbol]
          events.each_with_index.sort_by { |(offset, _, _), index| [offset, index] }.each { |(_, kind, name), _| first[name] ||= kind }

          first.filter_map { |name, kind| name if kind == :read }
        end

        #: (Prism::Node?, Integer?, Array[[Integer, Symbol, String]]) -> void
        def self.collect_accesses(node, finish, events)
          return unless node

          location = node.location

          case node
          when Prism::LocalVariableReadNode, Prism::LocalVariableOperatorWriteNode, Prism::LocalVariableOrWriteNode, Prism::LocalVariableAndWriteNode
            events << [location.start_offset, :read, node.name.to_s]
          when Prism::CallNode
            events << [location.start_offset, :read, node.name.to_s] if node.variable_call?
          when Prism::LocalVariableWriteNode
            events << [location.end_offset, :write, node.name.to_s]
          when Prism::LocalVariableTargetNode
            events << [finish || location.end_offset, :write, node.name.to_s]
          when Prism::MultiWriteNode
            finish = location.end_offset
          end

          node.compact_child_nodes.each { |child| collect_accesses(child, finish, events) }
        end

        #: (String) -> Array[String]
        def self.writes(code)
          names = [] #: Array[String]

          collect_writes(Prism.parse(code).value, [], names)

          names.uniq
        end

        #: (Prism::Node?, Array[String], Array[String]) -> void
        def self.collect_writes(node, shadowed, names)
          children = node&.compact_child_nodes || []

          case node
          when nil
            return
          when Prism::DefNode
            children = [node.receiver]
          when Prism::ClassNode
            children = [node.constant_path, node.superclass]
          when Prism::ModuleNode
            children = [node.constant_path]
          when Prism::SingletonClassNode
            children = [node.expression]
          when Prism::BlockNode, Prism::LambdaNode
            shadowed += parameters(node.parameters)
          when Prism::LocalVariableWriteNode, Prism::LocalVariableOperatorWriteNode, Prism::LocalVariableOrWriteNode, Prism::LocalVariableAndWriteNode, Prism::LocalVariableTargetNode
            names << node.name.to_s unless shadowed.include?(node.name.to_s)
          end

          children.each { |child| collect_writes(child, shadowed, names) }
        end

        #: (Prism::Node?) -> Array[String]
        def self.parameters(node)
          case node
          when Prism::BlockParametersNode
            parameters(node.parameters) + node.locals.map { |local| local.name.to_s }
          when Prism::ParametersNode
            [*node.requireds, *node.optionals, node.rest, *node.posts, *node.keywords, node.keyword_rest, node.block].flat_map { |parameter| parameters(parameter) }
          when Prism::MultiTargetNode
            [*node.lefts, node.rest, *node.rights].flat_map { |target| parameters(target) }
          when Prism::SplatNode
            parameters(node.expression)
          when Prism::RequiredParameterNode, Prism::OptionalParameterNode, Prism::RequiredKeywordParameterNode, Prism::OptionalKeywordParameterNode, Prism::RestParameterNode, Prism::KeywordRestParameterNode, Prism::BlockParameterNode
            [node.name&.to_s].compact
          else
            []
          end
        end

        #: (String) -> bool
        def self.assignment?(code)
          result = Prism.parse(code)
          return false unless result.success?
          return false if heredoc?(result.value)

          statements = result.value.statements.body

          !statements.empty? && statements.all? { |statement| assignment_statement?(statement) }
        end

        #: (Prism::Node) -> bool
        def self.assignment_statement?(statement)
          return true if ASSIGNMENTS.any? { |type| statement.is_a?(type) }
          return false unless statement.is_a?(Prism::MultiWriteNode)

          [*statement.lefts, statement.rest, *statement.rights].compact.all? { |target|
            target.is_a?(Prism::LocalVariableTargetNode) ||
              (target.is_a?(Prism::SplatNode) && target.expression.is_a?(Prism::LocalVariableTargetNode))
          }
        end

        #: (Prism::Node) -> bool
        def self.heredoc?(root)
          walk(root) do |node|
            case node
            when Prism::StringNode, Prism::InterpolatedStringNode, Prism::XStringNode, Prism::InterpolatedXStringNode
              return true if node.heredoc?
            end
          end

          false
        end

        #: (Prism::Node?) { (Prism::Node) -> void } -> void
        def self.walk(node, &block)
          return unless node

          yield node

          node.compact_child_nodes.each { |child| walk(child, &block) }
        end
      end
    end
  end
end
