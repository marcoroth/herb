# frozen_string_literal: true
# typed: false

require_relative "../../visitor"
require_relative "../../visitor/experimental"
require_relative "../../visitor/context_aware"
require_relative "../../visitor/context/origin"

module Herb
  class Engine
    # Wraps every ERB tag in a call that says which tag is rendering, so that whatever happens
    # while it renders can be attributed to it rather than to the template as a whole.
    #
    # This is half of a mechanism and does nothing by itself. It supplies where, and something else
    # has to supply what. A template compiled with it and rendered with nothing watching records no
    # entries at all, and only costs a call per tag. What makes it worth having is anything that
    # calls `Herb::Engine::Runtime::Session.observe` while a tag is rendering:
    #
    #     require "herb/engine/visitors/instrumentation_visitor"
    #
    #     engine = Herb::Engine.new(source, visitors: [Herb::Engine::InstrumentationVisitor.new])
    #
    #     ActiveSupport::Notifications.subscribe("sql.active_record") do |*, payload|
    #       Herb::Engine::Runtime::Session.observe(:queries, payload[:sql]) unless payload[:cached]
    #     end
    #
    #     session = Herb::Engine::Runtime::Session.capture { render(engine.src) }
    #
    #     session.measure(:queries, origin: "Herb Engine", code: "sql-queries") do |queries|
    #       "#{queries.size} SQL queries"
    #     end
    #     #=> app/views/posts/_card.html.erb:7:8: [sql-queries] 3 SQL queries
    #
    # Nothing about that subscription is Herb's, which is the point. Because what gets watched is
    # decided at render time rather than compiled in, adding a producer never means recompiling a
    # template, and Herb never has to ship a class per thing worth watching.
    #
    # A tag that opens a block, that assigns to a local, that reads `it` or `_1`, or that uses
    # `break`, `next`, `redo` or `retry` is framed from the outside rather than wrapped, because
    # wrapping any of them would change what the template means: a block would lose its body, an
    # assignment would bind inside the wrapper instead of the template, `it` would be the parameter
    # of the wrapper, and `break` would leave the wrapper instead of the loop. What a framed tag
    # rendered is not recorded, even when `capture_output` matches it.
    #
    # A tag that another visitor generated has no position in the template, so it is left alone.
    #
    class InstrumentationVisitor < Herb::Visitor
      extend Herb::Visitor::Experimental
      include Herb::Visitor::ContextAware

      recommended_parser_option render_nodes: true
      required_parser_option track_locations: true
      experimental "Instrumentation is experimental as it instruments every ERB tag."

      SESSION = "::Herb::Engine::Runtime::Session"
      ARRAY_PROPERTIES = [:children, :body, :statements].freeze
      BRANCH_PROPERTIES = [:conditions].freeze

      NODE_PROPERTIES = [
        :open_conditional,
        :open_tag,
        :close_conditional,
        :conditional,
        :name,
        :value,
        :subsequent,
        :else_clause,
        :rescue_clause,
        :ensure_clause
      ].freeze

      ASSIGNMENT_NODES = [
        :LocalVariableWriteNode,
        :LocalVariableOperatorWriteNode,
        :LocalVariableOrWriteNode,
        :LocalVariableAndWriteNode,
        :LocalVariableTargetNode,
        :MultiWriteNode
      ].freeze

      SCOPE_NODES = [:BlockNode, :LambdaNode, :DefNode, :ClassNode, :ModuleNode, :SingletonClassNode].freeze

      LOOP_EXIT_NODES = [:BreakNode, :NextNode, :RedoNode].freeze

      EXIT_NODES = [*LOOP_EXIT_NODES, :RetryNode].freeze

      EXIT_TARGETS = {
        WhileNode: LOOP_EXIT_NODES,
        UntilNode: LOOP_EXIT_NODES,
        ForNode: LOOP_EXIT_NODES,
        RescueNode: [:RetryNode],
      }.freeze

      IMPLICIT_PARAMETERS = [:it, *(1..9).map { |number| :"_#{number}" }].freeze

      #: () -> bool
      def self.rewrites_erb_source?
        true
      end

      #: (?capture_output: (bool | ^(String) -> boolish | Regexp | Array[untyped])?) -> void
      def initialize(capture_output: nil)
        super()

        @capture_everything = capture_output == true
        @capture_output = (capture_output == true ? [] : Array(capture_output)) #: Array[untyped]
      end

      def visit_document_node(node)
        @file = context.relative_file_path

        super

        instrument(node)

        frame_render(node)
      end

      def inspect
        "#<#{self.class.name}>"
      end

      private

      def frame_render(node)
        template = render_arguments(context.relative_file_path)

        node.children.unshift(erb_node(node, "<%", "#{SESSION}.enter_render(#{template}); begin"))
        node.children.push(erb_node(node, "<%", "ensure; #{SESSION}.leave_render; end"))

        nil
      end

      def instrument(node)
        ARRAY_PROPERTIES.each do |property|
          next unless node.respond_to?(property) && node.send(property).is_a?(Array)

          rewrite(node.send(property))
        end

        BRANCH_PROPERTIES.each do |property|
          next unless node.respond_to?(property)

          node.send(property).each { |branch| instrument(branch) }
        end

        NODE_PROPERTIES.each do |property|
          next unless node.respond_to?(property) && node.send(property).is_a?(Herb::AST::Node)

          instrument(node.send(property))
        end
      end

      def rewrite(nodes)
        nodes.replace(nodes.flat_map { |node| rewrite_node(node) })
      end

      #: (Herb::AST::Node, Herb::Visitor::Context::Origin::Entry) -> Array[Herb::AST::Node]
      def rewrite_import(node, entry)
        outer = @file
        @file = entry.file

        instrument(node)

        @file = outer

        body = node.send(:body) #: Array[Herb::AST::Node]

        body.unshift(enter_render_node(entry.from, entry.file))
        body.push(leave_render_node(entry.from))

        [enter_node(entry.from), node, leave_node(entry.from)]
      end

      #: (Herb::AST::Node) -> Array[Herb::AST::Node]
      def rewrite_node(node)
        entry = origin.of(node)

        return rewrite_import(node, entry) if entry

        instrument(node)

        return [node] if literal?(node) || generated?(node)

        if framed?(node)
          [enter_node(node), node, leave_node(node)]
        elsif erb_outputs?(node)
          [replacing(node, wrapped_output(node))]
        elsif erb_statement?(node)
          [replacing(node, wrapped_statement(node))]
        else
          [node]
        end
      end

      #: (Herb::AST::Node, Herb::AST::Node) -> Herb::AST::Node
      def replacing(node, replacement)
        context.replacements.record(node, replacement)

        replacement
      end

      def literal?(node)
        return false unless node.respond_to?(:tag_opening) && node.tag_opening

        erb_escaped?(node.tag_opening.value)
      end

      #: (Herb::AST::Node) -> bool
      def generated?(node)
        location = node.location

        location.nil? || !location.start.line.positive?
      end

      def framed?(node)
        block?(node) || (erb_outputs?(node) && scoped?(node))
      end

      def scoped?(node)
        return true unless Herb::Engine::Helpers.prism_available?

        uses_scope?(::Prism.parse(code(node)).value)
      rescue StandardError
        true
      end

      def uses_scope?(parsed, exits = EXIT_NODES)
        return true if prism_node?(parsed, ASSIGNMENT_NODES) || prism_node?(parsed, exits) || implicit_parameter?(parsed)
        return false if prism_node?(parsed, SCOPE_NODES)

        inner_exits = exits - exits_ending_at(parsed)
        collection = parsed.collection if prism_node?(parsed, [:ForNode]) # evaluated before the loop starts

        parsed.compact_child_nodes.any? { |child| uses_scope?(child, child.equal?(collection) ? exits : inner_exits) }
      end

      def exits_ending_at(parsed)
        EXIT_TARGETS.find { |name, _exits| prism_node?(parsed, [name]) }&.last || []
      end

      def implicit_parameter?(parsed)
        parsed.is_a?(::Prism::CallNode) && parsed.variable_call? && IMPLICIT_PARAMETERS.include?(parsed.name)
      end

      def prism_node?(parsed, names)
        names.any? { |name| ::Prism.const_defined?(name) && parsed.is_a?(::Prism.const_get(name)) }
      end

      def block?(node)
        return false unless node.respond_to?(:end_node)

        !node.end_node.nil?
      end

      def via(node)
        return nil unless node.is_a?(Herb::AST::ERBRenderNode)
        return :layout if node.layout_name
        return :template if node.template_name
        return :collection if node.keywords&.collection
        return nil if node.keywords&.object

        :partial
      end

      def wrapped_output(node)
        body, separator = body_of(node)
        call = captured?(node) ? "output" : "at"

        rewrapped(node, "#{SESSION}.#{call}(#{position(node)}) { #{body}#{separator || " "}}")
      end

      def captured?(node)
        return false if !@capture_everything && @capture_output.empty?

        source = code(node)

        return false if source.empty?
        return true if @capture_everything

        @capture_output.any? do |matcher|
          matcher.is_a?(Regexp) ? matcher.match?(source) : matcher.call(source)
        end
      rescue StandardError
        false
      end

      def wrapped_statement(node)
        body, separator = body_of(node)

        rewrapped(node, "#{SESSION}.enter(#{position(node)}); begin; #{body}#{separator || "; "}ensure; #{SESSION}.leave; end")
      end

      def body_of(node)
        source = node.content&.value.to_s
        leading = source[/\A\s*/].to_s.count("\n")
        body = Herb::Engine::Helpers.strip_trailing_comment(code(node))
        breaks = source.count("\n") - leading - body.count("\n")
        breaks = 1 if breaks.zero? && needs_line_break?(body)

        ["#{"\n" * leading}#{body}", breaks.positive? ? "\n" * breaks : nil]
      end

      #: (String) -> bool
      def needs_line_break?(code)
        return true if code.lines.last.to_s.start_with?("=begin", "=end")

        Herb::Engine::Helpers.comment?(code) || Herb::Engine::Helpers.ends_on_heredoc_terminator?(code)
      end

      def enter_node(node)
        erb_node(node, "<%", "#{SESSION}.enter(#{position(node)}); begin")
      end

      def leave_node(node)
        erb_node(node, "<%", "ensure; #{SESSION}.leave; end")
      end

      def enter_render_node(node, file)
        erb_node(node, "<%", "#{SESSION}.enter_render(#{render_arguments(file)}); begin")
      end

      def render_arguments(file)
        digest = digest_for(file)

        digest ? "#{file.dump}, #{digest.dump}" : file.dump
      end

      def digest_for(file)
        Herb::Fingerprint.template_file(context.project_path + file)
      rescue StandardError
        nil
      end

      def leave_render_node(node)
        erb_node(node, "<%", "ensure; #{SESSION}.leave_render; end")
      end

      def position(node)
        location = node.location
        parts = [@file.dump, location.start.line, location.start.column, via(node).inspect]

        parts << "end_line: #{location.end.line}"
        parts << "end_column: #{location.end.column}"

        parts.join(", ")
      end

      def code(node)
        return "" unless node.respond_to?(:content)

        node.content&.value.to_s.strip
      end

      def rewrapped(node, code)
        tag = tag_tokens(node.tag_opening.value, code, node.tag_closing&.value || "%>")

        return Herb::AST::ERBRenderNode.build(**tag, keywords: node.keywords, location: node.location) if node.is_a?(Herb::AST::ERBRenderNode)

        Herb::AST::ERBContentNode.build(**tag, valid: true, location: node.location)
      end

      def erb_node(node, opening, code)
        Herb::AST::ERBContentNode.build(**tag_tokens(opening, code, "%>"), valid: true, location: node.location)
      end

      def tag_tokens(opening, code, closing)
        {
          tag_opening: Herb::Token.from("TOKEN_ERB_START", opening),
          content: Herb::Token.from("TOKEN_ERB_CONTENT", " #{code} "),
          tag_closing: Herb::Token.from("TOKEN_ERB_END", closing),
        }
      end
    end
  end
end
