# frozen_string_literal: false

require_relative "../html/util"

module Herb
  class Engine
    class Compiler < ::Herb::Visitor
      PADDING_NEWLINES = Array.new(17) { |count| ("\n" * count).freeze }.freeze #: Array[String]
      EXPRESSION_TOKEN_TYPES = [:expr, :expr_escaped, :expr_block, :expr_block_escaped].freeze #: Array[Symbol]
      HORIZONTAL_SPACE = [" ", "\t"].freeze #: Array[String]
      RAW_TEXT_ELEMENTS = ["script", "style"].freeze #: Array[String]
      OMITTABLE_ATTRIBUTE_VALUE = "__herb_attribute".freeze #: String

      attr_reader :tokens

      def initialize(engine, options = {})
        super()

        @engine = engine
        @source_lines = options[:source]&.lines
        @escape = options.fetch(:escape) { options.fetch(:escape_html, false) }
        @trim = options[:trim] != false
        @literal_prefix = options[:literal_prefix] || "<%"
        @literal_postfix = options[:literal_postfix] || "%>"
        @tokens = [] #: Array[untyped]
        @empty_text_skip = nil #: Hash[Integer, Integer]?
        @padding_before = nil #: Hash[Integer, Integer]?
        @body_starts = [] #: Array[Integer]
        @element_stack = [] #: Array[String]
        @context_stack = [:html_content]
        @trim_next_whitespace = false
        @last_trim_consumed_newline = false
        @pending_trim_newline_index = nil #: Integer?
        @pending_trim_owns_next_whitespace = false
        @pending_span_extra_index = nil #: Integer?
        @pending_close_tag_padding_index = nil #: Integer?
        @close_tag_padding_indexes = nil #: Array[Integer]?
        @pending_leading_whitespace = nil
        @pending_leading_whitespace_insert_index = 0
        @current_element_source = nil
        attribute_values = {} #: Hash[untyped, String]
        @attribute_values = attribute_values.compare_by_identity
      end

      def optimized_tokens
        @optimized_tokens ||= optimize_tokens(@tokens)
      end

      def static_template_text
        return unless optimized_tokens.all? { |token| token[0] == :text }

        optimized_tokens.map { |token| token[1] }.join
      end

      def generate_output
        optimized_tokens.each do |type, value, context, escaped|
          case type
          when :text
            if escaped == :generated
              @engine.send(:add_generated_text, value)
            else
              @engine.send(:add_text, value)
            end
          when :code
            @engine.send(:add_code, value)
          when :expr, :expr_escaped
            indicator = indicator_for(type)

            if context_aware_context?(context)
              @engine.send(:add_context_aware_expression, indicator, value, context)
            else
              @engine.send(:add_expression, indicator, value)
            end
          when :expr_block, :expr_block_escaped
            if context_aware_context?(context)
              @engine.send(:add_context_aware_expression_block, indicator_for(type), value, context)
            else
              @engine.send(:add_expression_block, indicator_for(type), value)
            end
          when :expr_block_end
            escaped = true if context_escaped?(context)

            @engine.send(:add_expression_block_end, value, escaped: escaped)
          when :chain
            @engine.send(:add_expression_result, value)
          end
        end
      end

      def visit_document_node(node)
        visit_all(node.children)

        restore_pending_leading_whitespace! if @trim_next_whitespace

        settle_pending_trim_newline!(false)
      end

      def visit_html_element_node(node)
        with_element_context(node) do |tag_name|
          visit(node.open_tag)
          visit_all(node.body)

          if node.open_tag.is_a?(Herb::AST::ERBOpenTagNode) && tag_name && node.close_tag
            if node.close_tag.is_a?(Herb::AST::ERBEndNode)
              remove_trailing_whitespace_from_last_token! if @trim && left_trim?(node.close_tag)
              add_text("</#{tag_name}>")

              if @trim
                @trim_next_whitespace = true
                pad_trimmed_close_tag_newline!
              end
            else
              add_text("</#{tag_name}>")
            end
          else
            visit(node.close_tag)
          end
        end
      end

      def visit_html_conditional_element_node(node)
        with_element_context(node) do
          visit(node.open_conditional)
          visit_all(node.body)
          visit(node.close_conditional)
        end
      end

      def visit_html_open_tag_node(node)
        add_text(node.tag_opening&.value || "<")
        add_text(node.tag_name.value) if node.tag_name

        visit_all(node.children)

        add_text(node.tag_closing&.value || ">")
      end

      def visit_html_attribute_node(node)
        add_text(" ") unless preceded_by_whitespace?

        visit(node.name)

        return unless node.value

        equals = node.equals.value
        add_text(equals&.strip == "=" ? equals : "=")

        visit(node.value)
      end

      def visit_html_attribute_name_node(node)
        visit_all(node.children)
      end

      def visit_html_attribute_value_node(node)
        push_context(:attribute_value)

        if node.quoted
          add_text(node.open_quote&.value || '"')
          visit_all(node.children)
          add_text(node.close_quote&.value || '"')
        elsif attribute_escaping? && contains_erb_output?(node)
          add_text('"')
          visit_all(node.children)
          add_text('"')
        else
          visit_all(node.children)
        end

        pop_context
      end

      def attribute_escaping?
        escapefunc = @engine.send(:context_escape_function, :attribute_value)

        !escapefunc.nil? && !escapefunc.empty?
      end

      def contains_erb_output?(node)
        node.compact_child_nodes.any? { |child| erb_output_node?(child) || contains_erb_output?(child) }
      end

      #: (untyped) -> bool
      def erb_output_node?(node)
        return false unless node.respond_to?(:tag_opening)

        node.tag_opening&.value&.start_with?("<%=") || false
      end

      def visit_erb_open_tag_node(node)
        tag_name = node.tag_name&.value

        if tag_name
          is_void = Herb::HTML::Util.void_element?(tag_name)
          uses_self_closing = is_void && @current_element_source != "ActionView::Helpers::TagHelper#tag"

          add_text("<")
          add_text(tag_name)

          visit_erb_open_tag_children(node.children, node.content&.value.to_s)

          add_text(uses_self_closing ? " />" : ">")
        else
          process_erb_tag(node)
        end
      end

      #: (untyped) -> void
      def visit_erb_open_tag_child(node)
        return if Helpers.nil_attribute?(node)

        literal = Helpers.attribute_literal(node)

        if literal
          visit_omittable_attribute(node, literal)
        else
          visit(node)
        end
      end

      #: (Herb::AST::HTMLAttributeNode, Herb::AST::RubyLiteralNode) -> void
      def visit_omittable_attribute(node, literal)
        expression, nested = Helpers.attribute_expression(literal.content.to_s)
        value = nested ? "#{Helpers::NESTED_ATTRIBUTE_VALUE_PREFIX}#{OMITTABLE_ATTRIBUTE_VALUE})" : OMITTABLE_ATTRIBUTE_VALUE

        add_code("unless (#{OMITTABLE_ATTRIBUTE_VALUE} = (#{expression})).nil?")

        @attribute_values[literal] = value
        visit(node)
        @attribute_values.delete(literal)

        omit_attribute(node)
        add_code("end")
      end

      #: (Herb::AST::HTMLAttributeNode) -> void
      def omit_attribute(node); end

      def visit_html_virtual_close_tag_node(node)
        tag_name = node.tag_name&.value

        return unless tag_name

        add_text("</")
        add_text(tag_name)
        add_text(">")
      end

      def visit_ruby_literal_node(node)
        add_expression(@attribute_values.fetch(node) { node.content })
      end

      def visit_ruby_html_attributes_splat_node(node)
        add_attributes_splat(node.content)
      end

      def visit_erb_open_tag_children(children, call_source = "")
        splats = children.each_index.filter_map { |index|
          splat = attribute_splat(children[index])
          [index, splat] if splat
        }.to_h

        return children.each { |child| visit_erb_open_tag_child(child) } if splats.empty?

        helper = splat_helper
        keys = helper&.splat&.key_type
        transform = helper&.splat&.options_transform
        implicit = helper&.implicit_attribute
        override = implicit&.splat_override
        fallbacks = override && implicit ? [implicit.name] : [] #: Array[String]
        defaulted = override == :truthy
        flat_keys, false_keys = attribute_keywords(call_source)
        top_level_splats = splats.keys.select { |splat_index| splats[splat_index][0].nil? }
        guards = {} #: Hash[String, String]

        locals = splats.transform_values { |(prefix, hash)|
          local = attribute_splat_local
          hash = format(transform, options: hash) if prefix.nil? && transform
          add_code("#{local} = #{hash}")
          [local, prefix]
        }

        children.each_with_index do |child, index|
          later_splats = locals.select { |splat_index, _| splat_index > index }.values
          name = static_attribute_name(child)

          if name == "data-herb-slot" && guards.any? && (anchors = static_attribute_value(child))
            add_slot_anchors(anchors, guards)
          elsif locals.key?(index)
            local, prefix = locals[index]
            later_names = children[(index + 1)..].filter_map { |sibling|
              sibling_name = static_attribute_name(sibling)
              [sibling_name, grouped_attribute?(sibling_name, flat_keys)] if sibling_name && !fallbacks.include?(sibling_name)
            }
            later_names.concat(fallbacks.map { |fallback| [fallback, false, true] }) if defaulted && prefix.nil?
            later_names.concat(false_keys[top_level_splats.index(index) || -1].to_a.map { |key| [key, false] }) if prefix.nil? && false_keys.length == top_level_splats.length
            filtered = "::Herb::Engine.splat_attributes(#{local}, #{prefix.inspect}, #{later_names.inspect}, #{splat_pairs(later_splats)}, keys: #{keys.inspect})"

            add_attributes_splat(prefix ? "tag.attributes(#{prefix}: #{filtered})" : "tag.attributes(#{filtered})")
          elsif name && (overriders = name_overriders(index, name, locals, fallbacks)).any?
            truthy = defaulted && fallbacks.include?(name)
            guards[name] = "::Herb::Engine.attribute_overridden?(#{name.inspect}, #{splat_pairs(overriders)}, grouped: #{grouped_attribute?(name, flat_keys)}, keys: #{keys.inspect}, truthy: #{truthy})"
            add_code("unless #{guards[name]}")
            visit_erb_open_tag_child(child)
            add_code("end")
          else
            visit_erb_open_tag_child(child)
          end
        end
      end

      def splat_helper
        return unless @current_element_source

        require_relative "../action_view/helper_registry"

        Herb::ActionView::HelperRegistry.find_by_source(@current_element_source)
      end

      def name_overriders(index, name, locals, fallbacks)
        return locals.values if fallbacks.include?(name)

        locals.select { |splat_index, _| splat_index > index }.values
      end

      def grouped_attribute?(name, flat_keys)
        return false unless name.start_with?("data-", "aria-")

        !flat_keys.include?(name) && !flat_keys.include?(name.tr("-", "_"))
      end

      def attribute_keywords(call_source)
        require "prism"

        flat_keys = [] #: Array[String]
        false_keys = nil #: Array[Array[String]]?
        queue = [Prism.parse(call_source).value] #: Array[Prism::Node]

        while (node = queue.shift)
          if node.is_a?(Prism::CallNode)
            groups = [] #: Array[Array[String]]

            node.arguments&.arguments&.each do |argument|
              next unless argument.is_a?(Prism::KeywordHashNode) || argument.is_a?(Prism::HashNode)

              argument.elements.each do |element|
                if element.is_a?(Prism::AssocSplatNode)
                  groups << []
                elsif element.is_a?(Prism::AssocNode) && (key = literal_key(element.key))
                  flat_keys << key
                  groups.each { |group| group << key } if element.value.is_a?(Prism::FalseNode)
                end
              end
            end

            false_keys ||= groups if groups.any?
          end

          queue.concat(node.compact_child_nodes)
        end

        [flat_keys, false_keys || []]
      end

      def literal_key(node)
        node.unescaped if node.is_a?(Prism::SymbolNode) || node.is_a?(Prism::StringNode)
      end

      def add_slot_anchors(anchors, guards)
        parts = anchors.split.map { |anchor|
          guard = guards[anchor.split(":", 3)[2].to_s]
          guard ? "(#{anchor.inspect} unless #{guard})" : anchor.inspect
        }

        space = preceded_by_whitespace? ? "" : " "

        push_context(nil)
        add_expression("[#{parts.join(", ")}].compact.then { |anchors| anchors.empty? ? \"\" : %(#{space}data-herb-slot=\"\#{anchors.join(\" \")}\") }")
        pop_context
      end

      def static_attribute_value(node)
        parts = node.value&.children || []
        return unless node.value&.quoted && parts.any? && parts.all?(Herb::AST::LiteralNode)

        parts.map(&:content).join
      end

      def add_attributes_splat(content)
        push_context(nil)
        add_expression(preceded_by_whitespace? ? content : "::Herb::Engine.spaced_attributes(#{content})")
        pop_context
      end

      def attribute_splat(node)
        return unless node.is_a?(Herb::AST::RubyHTMLAttributesSplatNode)

        content = node.content.to_s

        if (match = content.match(/\Atag\.attributes\(\{\*\*(.+)\}\)\z/m))
          [nil, "{**(#{match[1]} || {})}"]
        elsif (match = content.match(/\Atag\.attributes\((data|aria): (.+)\)\z/m))
          [match[1], "{**#{match[2]}}"]
        end
      end

      def static_attribute_name(node)
        if node.is_a?(Herb::AST::ERBIfNode) && node.subsequent.nil?
          statements = node.statements.grep_v(Herb::AST::WhitespaceNode)
          return static_attribute_name(statements.first) if statements.one?
        end

        return unless node.is_a?(Herb::AST::HTMLAttributeNode)

        parts = node.name&.children || []
        return unless parts.any? && parts.all?(Herb::AST::LiteralNode)

        parts.map(&:content).join
      end

      def splat_pairs(splats)
        "[#{splats.map { |local, prefix| "[#{local}, #{prefix.inspect}]" }.join(", ")}]"
      end

      def attribute_splat_local
        source = @source_lines&.join || ""
        @attribute_splat_count = (@attribute_splat_count || 0) + 1
        @attribute_splat_count += 1 while source.include?("_herb_attributes_#{@attribute_splat_count}")

        "_herb_attributes_#{@attribute_splat_count}"
      end

      def visit_html_close_tag_node(node)
        add_text(node.tag_opening&.value)
        add_text(node.tag_name&.value)
        add_text(node.tag_closing&.value)
      end

      def visit_html_omitted_close_tag_node(node)
        # no-op
      end

      def visit_html_text_node(node)
        add_text(node.content)
      end

      def visit_literal_node(node)
        add_text(node.content)
      end

      def visit_whitespace_node(node)
        add_text(node.value.value)
      end

      def visit_html_comment_node(node)
        add_text(node.comment_start.value)
        visit_all(node.children)
        add_text(node.comment_end.value)
      end

      def visit_html_doctype_node(node)
        add_text(node.tag_opening.value)
        visit_all(node.children)
        add_text(node.tag_closing.value)
      end

      def visit_xml_declaration_node(node)
        add_text(node.tag_opening.value)
        visit_all(node.children)
        add_text(node.tag_closing.value)
      end

      def visit_xml_processing_instruction_node(node)
        add_text(node.tag_opening.value)
        add_text(node.target.value)
        visit_all(node.children)
        add_text(node.tag_closing.value)
      end

      def visit_cdata_node(node)
        generated = !@current_element_source.nil?

        add_text(node.tag_opening.value, generated: generated)
        visit_all(node.children)
        add_text(node.tag_closing.value, generated: generated)
      end

      def visit_erb_content_node(node)
        process_erb_tag(node)

        defer_body_text! if opens_item?(node)
      end

      #: (untyped) -> bool
      def opens_item?(node)
        @item_openers ||= @engine.visitors.select { |visitor| visitor.respond_to?(:opens_item?) }
        @item_openers.any? { |visitor| visitor.opens_item?(node) }
      end

      #: () -> void
      def defer_body_text!
        start = @body_starts.last
        index = @tokens.rindex { |token| token[0] == :code }
        return unless start && index && index >= start

        deferred = +""

        (start...index).each do |position|
          type, text, context = @tokens[position]
          next unless type == :text && !text.empty?

          deferred << text
          newlines = text.count("\n")

          if newlines.positive?
            @padding_before ||= Hash.new(0)
            @padding_before[position] += newlines
          end

          @tokens[position] = [:text, +"", context]
        end

        return if deferred.empty?

        code = @tokens[index][1]
        statement = code.rstrip
        literal = @engine.send(:escaped_string_literal, deferred)

        @tokens[index][1] = "#{statement}; #{@engine.bufvar} << ::Herb::Engine.raw(#{literal})#{code[statement.length..]}"
      end

      def visit_erb_comment_node(node)
        process_erb_tag(node)
      end

      def visit_herb_directive_node(node)
        process_erb_tag(node)
      end

      def visit_erb_strict_locals_node(node)
        process_erb_tag(node)
      end

      def visit_erb_control_node(node, &block)
        if node.content
          if node.tag_opening && erb_escaped?(node.tag_opening.value)
            add_escaped_erb_tag(node)
          elsif continues_into_next_node?(node)
            @continued_head = node
          else
            head = @continued_head
            @continued_head = nil

            code_index = @tokens.length
            raw = head ? head.content.value + node.content.value : node.content.value

            apply_trim(head || node, raw.strip)
            keep_line_count(node, at: code_index, raw: raw)
          end
        end

        return unless block_given?

        @body_starts.push(@tokens.length)
        yield
        @body_starts.pop
      end

      def visit_erb_if_node(node)
        visit_erb_control_node(node) do
          visit_all(node.statements)
          visit(node.subsequent)
          visit(node.end_node)
        end
      end

      def visit_erb_else_node(node)
        visit_erb_control_node(node) do
          visit_all(node.statements)
        end
      end

      def visit_erb_unless_node(node)
        visit_erb_control_node(node) do
          visit_all(node.statements)
          visit(node.else_clause)
          visit(node.end_node)
        end
      end

      def visit_erb_case_node(node)
        visit_erb_case_parts(node)
      end

      def visit_erb_when_node(node)
        visit_erb_control_with_parts(node, :statements)
      end

      def visit_erb_for_node(node)
        visit_erb_control_with_parts(node, :statements, :end_node)
      end

      def visit_erb_while_node(node)
        visit_erb_control_with_parts(node, :statements, :end_node)
      end

      def visit_erb_until_node(node)
        visit_erb_control_with_parts(node, :statements, :end_node)
      end

      def visit_erb_begin_node(node)
        visit_erb_control_with_parts(node, :statements, :rescue_clause, :else_clause, :ensure_clause, :end_node)
      end

      def visit_erb_rescue_node(node)
        visit_erb_control_with_parts(node, :statements, :subsequent)
      end

      def visit_erb_ensure_node(node)
        visit_erb_control_with_parts(node, :statements)
      end

      def visit_erb_end_node(node)
        visit_erb_control_node(node)
      end

      def visit_erb_case_match_node(node)
        visit_erb_case_parts(node)
      end

      def visit_erb_in_node(node)
        visit_erb_control_with_parts(node, :statements)
      end

      def visit_erb_yield_node(node)
        process_erb_tag(node, skip_comment_check: true)
      end

      def visit_erb_block_node(node)
        opening = node.tag_opening.value

        return add_escaped_erb_block(node) if erb_escaped?(opening)

        if opening.include?("=")
          restore_pending_comment_trim!
          settle_pending_span_extra!(false)

          should_escape = should_escape_output?(opening)
          code = ::Herb::Engine::Helpers.strip_trailing_comment(node.content.value.strip)
          code_index = @tokens.length

          @tokens << if should_escape
                       [:expr_block_escaped, code, current_context]
                     else
                       [:expr_block, code, current_context]
                     end

          keep_line_count(node, at: code_index)

          @last_trim_consumed_newline = false
          @trim_next_whitespace = true if right_trim?(node)

          @body_starts.push(@tokens.length)
          visit_all(node.body)
          @body_starts.pop
          visit_erb_block_end_node(node.end_node, escaped: should_escape)
        else
          visit_erb_control_node(node) do
            visit_all(node.body)
            visit(node.rescue_clause)
            visit(node.else_clause)
            visit(node.ensure_clause)
            visit(node.end_node)
          end
        end
      end

      def visit_erb_iteration_block_node(node)
        visit_erb_block_node(node)
      end

      def visit_erb_render_node(node)
        return process_erb_tag(node) unless node.end_node

        visit_erb_block_node(node)
      end

      def visit_erb_block_end_node(node, escaped: false)
        remove_trailing_whitespace_from_last_token! if @trim && left_trim?(node)

        code = ::Herb::Engine::Helpers.strip_trailing_comment(node.content.value.strip)

        if @trim && at_line_start?
          leading_space = extract_and_remove_leading_space!
          right_space = " \n"

          @tokens << [:expr_block_end, "#{leading_space}#{code}#{right_space}", current_context, escaped]
          @trim_next_whitespace = true
          @pending_trim_newline_index = @tokens.length - 1
          @pending_trim_owns_next_whitespace = true
        else
          @tokens << [:expr_block_end, code, current_context, escaped]
        end
      end

      def visit_erb_case_parts(node)
        parts = [:conditions, :else_clause, :end_node]

        return visit_erb_control_with_parts(node, :children, *parts) if erb_escaped?(node.tag_opening.value)

        visit_erb_control_with_parts(node, *parts) { skip_case_children(node.children) }
      end

      def visit_erb_control_with_parts(node, *parts, &block)
        visit_erb_control_node(node) do
          yield if block_given?

          parts.each do |part|
            value = node.send(part)
            case value
            when Array
              visit_all(value)
            when nil
              # Skip nil values
            else
              visit(value)
            end
          end
        end
      end

      private

      def add_escaped_erb_tag(node)
        opening = node.tag_opening.value.sub("<%%") { @literal_prefix }
        closing = (node.tag_closing&.value || "").sub(/%>\z/) { @literal_postfix }

        add_text("#{opening}#{node.content.value}#{closing}")
      end

      def add_escaped_erb_block(node)
        add_escaped_erb_tag(node)
        visit_all(node.body)

        end_node = node.end_node
        return unless end_node

        if erb_escaped?(end_node.tag_opening.value)
          add_escaped_erb_tag(end_node)
        else
          visit(end_node)
        end
      end

      def current_context
        @context_stack.last
      end

      def push_context(context)
        @context_stack.push(context)
      end

      def pop_context
        @context_stack.pop
      end

      #: (untyped node) { (String?) -> untyped } -> untyped
      def with_element_context(node)
        tag_name = node.tag_name&.value&.downcase
        previous_element_source = @current_element_source
        @current_element_source = node.element_source

        @element_stack.push(tag_name) if tag_name

        if tag_name == "script"
          push_context(:script_content)
        elsif tag_name == "style"
          push_context(:style_content)
        end

        yield(tag_name)

        pop_context if RAW_TEXT_ELEMENTS.include?(tag_name)

        @element_stack.pop if tag_name
        @current_element_source = previous_element_source
      end

      def process_erb_tag(node, skip_comment_check: false)
        opening = node.tag_opening.value

        return add_escaped_erb_tag(node) if erb_escaped?(opening)

        if !skip_comment_check && (erb_omitted?(opening) || inline_ruby_comment?(node))
          unless @trim
            keep_span_line_count(node)

            return
          end

          follows_statement = follows_trimmed_statement_tag?(node)
          follows_newline = leading_space_follows_newline?
          remove_trailing_whitespace_from_last_token! if left_trim?(node)
          swallows_newline = !follows_statement && at_line_start?

          settle_pending_span_extra!(false)

          if swallows_newline
            leading_space = extract_and_remove_leading_space!
            @trim_next_whitespace = true
            save_pending_leading_whitespace!(leading_space) if !leading_space.empty? && follows_newline
          end

          keep_span_line_count(node, extra: swallows_newline ? 1 : 0)
          @pending_span_extra_index = @tokens.length if swallows_newline

          return
        end

        code = ::Herb::Engine::Helpers.strip_trailing_comment(node.content.value.strip)

        code_index = @tokens.length

        if erb_output?(opening)
          process_erb_output(node, opening, code)
        else
          apply_trim(node, code)
        end

        absorbed = erb_output?(opening) && ::Herb::Engine::Helpers.ends_on_heredoc_terminator?(code) ? 1 : 0

        keep_line_count(node, at: code_index, absorbed: absorbed)
      end

      #: () -> void
      def pad_trimmed_close_tag_newline!
        index = @tokens.length

        @padding_before ||= Hash.new(0)
        @padding_before[index] += 1
        @pending_close_tag_padding_index = index
      end

      #: (bool) -> void
      def settle_close_tag_padding!(keep)
        index = @pending_close_tag_padding_index

        return unless index

        @pending_close_tag_padding_index = nil

        if keep
          indexes = @close_tag_padding_indexes ||= [] #: Array[Integer]
          indexes << index
        else
          @padding_before[index] -= 1
        end
      end

      #: (Integer) -> void
      def drop_unused_close_tag_padding!(length)
        settle_close_tag_padding!(false)

        @close_tag_padding_indexes&.each do |index|
          @padding_before[index] -= 1 if index >= length
        end

        @close_tag_padding_indexes = nil
      end

      #: (untyped, ?extra: Integer) -> void
      def keep_span_line_count(node, extra: 0)
        lines = node.content.value.count("\n") + extra

        return unless lines.positive?

        @padding_before ||= Hash.new(0)
        @padding_before[@tokens.length] += lines
      end

      def keep_line_count(node, extra: 0, at: nil, absorbed: 0, raw: nil)
        raw ||= node.content.value

        leading = raw[0, raw.length - raw.lstrip.length].to_s.count("\n")
        trailing = raw.count("\n") - raw.strip.count("\n") - leading + extra - absorbed

        block_comment = raw.include?("=begin") || raw.include?("=end")

        @padding_before ||= Hash.new(0)
        @padding_before[at] += leading if at && leading.positive? && !block_comment
        @padding_before[@tokens.length] += trailing if trailing.positive?
      end

      def add_text(text, generated: false)
        return if text.empty?

        if @trim_next_whitespace
          @last_trim_consumed_newline = text.match?(/\A[ \t]*\r?\n/)
          text = text.sub(/\A[ \t]*\r?\n/, "")
          @trim_next_whitespace = false

          settle_pending_trim_newline!(@last_trim_consumed_newline)
          settle_pending_span_extra!(@last_trim_consumed_newline)
          settle_close_tag_padding!(@last_trim_consumed_newline)
          restore_pending_leading_whitespace! unless @last_trim_consumed_newline
        else
          @last_trim_consumed_newline = false

          settle_pending_trim_newline!(false)
          settle_pending_span_extra!(false)
          settle_close_tag_padding!(false)
        end

        @pending_leading_whitespace = nil

        return if text.empty?

        token = [:text, text, current_context]
        token << :generated if generated

        @tokens << token
      end

      def add_code(code)
        @tokens << [:code, code, current_context]
      end

      def add_expression(code)
        @tokens << [:expr, code, current_context]
        @last_trim_consumed_newline = false
      end

      def add_expression_escaped(code)
        @tokens << [:expr_escaped, code, current_context]
        @last_trim_consumed_newline = false
      end

      def optimize_tokens(tokens)
        drop_unused_close_tag_padding!(tokens.length) if tokens.equal?(@tokens)

        return tokens if tokens.empty?
        return optimize_tokens_with_padding(tokens) if @padding_before

        optimized = [] #: Array[untyped]
        current_text = nil #: String?
        current_context = nil

        tokens.each do |token|
          type = token[0]

          if type == :text && token[3] != :generated
            value = token[1]

            if current_text
              current_text << value
              current_context ||= token[2]
            else
              current_text = value.dup
              current_context = token[2]
            end
          else
            if current_text
              optimized << [:text, current_text, current_context]

              current_text = nil
              current_context = nil
            end

            optimized << [type, token[1], token[2], token[3]]
          end
        end

        optimized << [:text, current_text, current_context] if current_text

        optimized
      end

      def padding_newlines(count)
        PADDING_NEWLINES[count] || ("\n" * count)
      end

      def optimize_tokens_with_padding(tokens)
        optimized = [] #: Array[untyped]
        current_text = nil #: String?
        current_context = nil
        pending_padding = 0

        tokens.each_with_index do |token, index|
          pending_padding += @padding_before[index]

          if token[0] == :text && token[3] != :generated
            if pending_padding.positive?
              if current_text
                optimized << [:text, current_text, current_context]
                current_text = nil
                current_context = nil
              end

              optimized << [:code, padding_newlines(pending_padding), nil]
              pending_padding = 0
            end

            if current_text
              current_text << token[1]
              current_context ||= token[2]
            else
              current_text = token[1].dup
              current_context = token[2]
            end

            next
          end

          if current_text
            optimized << [:text, current_text, current_context]
            current_text = nil
            current_context = nil
          end

          if pending_padding.positive?
            optimized << [:code, padding_newlines(pending_padding), nil]
            pending_padding = 0
          end

          optimized << [token[0], token[1], token[2], token[3]]
        end

        optimized << [:text, current_text, current_context] if current_text

        pending_padding += @padding_before[tokens.length]
        optimized << [:code, padding_newlines(pending_padding), nil] if pending_padding.positive?

        optimized
      end

      def process_erb_output(node, opening, code)
        restore_pending_comment_trim!

        settle_pending_trim_newline!(false)
        settle_pending_span_extra!(false)
        settle_close_tag_padding!(false)

        should_escape = should_escape_output?(opening)
        add_expression_with_escaping(code, should_escape)
        @trim_next_whitespace = true if right_trim?(node)
      end

      #: () -> void
      def restore_pending_comment_trim!
        return unless @trim_next_whitespace

        if @pending_leading_whitespace
          restore_pending_leading_whitespace!
          @pending_leading_whitespace = nil
        end

        @trim_next_whitespace = false
        @last_trim_consumed_newline = false
      end

      def indicator_for(type)
        escaped = [:expr_escaped, :expr_block_escaped].include?(type)

        escaped ^ @escape ? "==" : "="
      end

      def context_aware_context?(context)
        [:attribute_value, :script_content, :style_content].include?(context)
      end

      def context_escaped?(context)
        context_aware_context?(context) && !@engine.send(:context_escape_function, context).nil?
      end

      def should_escape_output?(opening)
        is_double_equals = opening == "<%=="
        is_double_equals ? !@escape : @escape
      end

      def add_expression_with_escaping(code, should_escape)
        if should_escape
          add_expression_escaped(code)
        else
          add_expression(code)
        end
      end

      #: (String) -> Integer
      def trailing_space_length(text)
        count = 0
        count += 1 while count < text.length && HORIZONTAL_SPACE.include?(text[text.length - 1 - count])

        count
      end

      #: (String) -> String
      def trailing_spaces(text)
        text[text.length - trailing_space_length(text), text.length].to_s
      end

      #: (String) -> void
      def remove_trailing_spaces!(text)
        text.replace(text[0, text.length - trailing_space_length(text)].to_s)
      end

      #: (String) -> bool
      def whitespace_only?(text)
        !text.empty? && trailing_space_length(text) == text.length
      end

      #: (String) -> bool
      def trailing_indentation?(text)
        spaces = trailing_space_length(text)

        spaces.positive? && text[text.length - spaces - 1] == "\n"
      end

      def at_line_start?
        return true if @tokens.empty?

        last_type = @tokens.last[0]
        last_value = @tokens.last[1]

        if last_type == :text
          last_value.empty? || last_value.end_with?("\n") || (whitespace_only?(last_value) && preceding_token_ends_with_newline?) || trailing_indentation?(last_value)
        elsif EXPRESSION_TOKEN_TYPES.include?(last_type)
          @last_trim_consumed_newline
        else
          last_value.end_with?("\n")
        end
      end

      def preceding_token_ends_with_newline?
        index = preceding_emitting_index
        return true if index.negative?

        preceding = @tokens[index]
        return @last_trim_consumed_newline if EXPRESSION_TOKEN_TYPES.include?(preceding[0])
        return preceding[1].end_with?("\n") if preceding[0] == :expr_block_end
        return true unless preceding[0] == :text

        preceding[1].end_with?("\n")
      end

      def left_trim?(node)
        node.tag_opening&.value == "<%-"
      end

      def right_trim?(node)
        node.tag_closing&.value == "-%>"
      end

      def preceded_by_whitespace?
        index = @tokens.length - 1
        index -= 1 while index >= 0 && emits_nothing?(@tokens[index])

        return false if index.negative?

        token = @tokens[index]

        return false unless token[0] == :text

        token[1].match?(/\s\z/)
      end

      def emits_nothing?(token)
        token[0] == :code || empty_text?(token)
      end

      #: (Array[untyped]) -> bool
      def empty_text?(token)
        token[0] == :text && token[1].empty?
      end

      #: () -> Integer
      def preceding_emitting_index
        index = @tokens.length - 2

        return index unless index >= 0 && empty_text?(@tokens[index])

        skip = @empty_text_skip ||= {} #: Hash[Integer, Integer]
        visited = [] #: Array[Integer]

        while index >= 0 && empty_text?(@tokens[index])
          visited << index
          cached = skip[index]
          index = cached && cached < index ? cached : index - 1
        end

        visited.each { |visited_index| skip[visited_index] = index }

        index
      end

      def last_text_token
        return unless @tokens.last && @tokens.last[0] == :text

        @tokens.last
      end

      def extract_leading_space
        token = last_text_token
        return "" unless token

        text = token[1]

        return trailing_spaces(text) if trailing_indentation?(text) || whitespace_only?(text)

        ""
      end

      def leading_space_follows_newline?
        token = last_text_token
        return false unless token

        text = token[1]

        return true if trailing_indentation?(text)

        whitespace_only?(text) && (preceding_token_value_ends_with_newline? || @last_trim_consumed_newline)
      end

      def preceding_token_value_ends_with_newline?
        index = preceding_emitting_index
        return true if index.negative?

        preceding = @tokens[index]

        return @last_trim_consumed_newline if EXPRESSION_TOKEN_TYPES.include?(preceding[0])

        preceding[1].end_with?("\n")
      end

      def extract_and_remove_leading_space!
        leading_space = extract_leading_space
        return leading_space if leading_space.empty?

        text = @tokens.last[1]

        if trailing_indentation?(text)
          remove_trailing_spaces!(text)
        elsif whitespace_only?(text)
          text.replace("")
        end

        @tokens.last[1] = text

        leading_space
      end

      def apply_trim(node, code)
        return add_code(code) unless @trim

        follows_newline = leading_space_follows_newline?
        removed_whitespace = left_trim?(node) ? remove_trailing_whitespace_from_last_token! : ""
        line_start = at_line_start?

        settle_pending_span_extra!(false)
        drop_pending_trim_newline! if follows_trimmed_statement_tag?(node)

        if line_start
          leading_space = extract_and_remove_leading_space!
          effective_leading_space = leading_space.empty? ? removed_whitespace : leading_space
          right_space = if Herb::Engine::Helpers.heredoc?(code)
                          "\n"
                        elsif without_source?(node)
                          " "
                        else
                          " \n"
                        end

          save_pending_leading_whitespace!(effective_leading_space) if !effective_leading_space.empty? && follows_newline
          @tokens << [:code, "#{effective_leading_space}#{code}#{right_space}", current_context]
          @trim_next_whitespace = true

          @pending_trim_newline_index = @tokens.length - 1 if right_space.end_with?(" \n")
          @pending_trim_owns_next_whitespace = true if right_space.end_with?(" \n") || without_source?(node)
        else
          @tokens << [:code, code, current_context]
        end
      end

      def continues_into_next_node?(node)
        node.tag_closing.nil? && !node.content.nil?
      end

      #: (untyped) -> bool
      def without_source?(node)
        position = node.tag_closing&.location&.end || node.location&.end

        !position.nil? && !position.line.positive?
      end

      #: (bool) -> void
      def settle_pending_span_extra!(keep)
        index = @pending_span_extra_index

        return unless index

        @pending_span_extra_index = nil

        return if keep

        @padding_before[index] -= 1 if @padding_before&.key?(index)
      end

      #: (bool) -> void
      def settle_pending_trim_newline!(keep)
        index = @pending_trim_newline_index
        owned = @pending_trim_owns_next_whitespace

        return unless index || owned

        @pending_trim_newline_index = nil
        @pending_trim_owns_next_whitespace = false

        return if keep

        @tokens[index][1] = @tokens[index][1].chomp if index
        @trim_next_whitespace = false if owned
      end

      #: (Array[untyped]) -> void
      def skip_case_children(children)
        text = children.grep(Herb::AST::HTMLTextNode).map(&:content).join

        settle_pending_trim_newline!(true) if text.match?(/\A[ \t]*\r?\n/)
      end

      #: (untyped) -> bool
      def follows_trimmed_statement_tag?(node)
        return false if without_source?(node)

        !@pending_trim_newline_index.nil? && @pending_trim_newline_index == @tokens.length - 1
      end

      #: () -> void
      def drop_pending_trim_newline!
        index = @pending_trim_newline_index
        return unless index

        @tokens[index][1] = @tokens[index][1].chomp
        @pending_trim_newline_index = nil
        @pending_trim_owns_next_whitespace = false
      end

      def save_pending_leading_whitespace!(whitespace)
        @pending_leading_whitespace = whitespace
        @pending_leading_whitespace_insert_index = @tokens.length
      end

      def restore_pending_leading_whitespace!
        return unless @pending_leading_whitespace

        @tokens.insert(@pending_leading_whitespace_insert_index, [:text, @pending_leading_whitespace, current_context])
        @empty_text_skip = nil

        return unless @pending_trim_newline_index
        return if @pending_trim_newline_index < @pending_leading_whitespace_insert_index

        @pending_trim_newline_index += 1
      end

      def remove_trailing_whitespace_from_last_token!
        token = last_text_token
        return "" unless token

        text = token[1]
        removed = trailing_spaces(text)

        if trailing_indentation?(text)
          remove_trailing_spaces!(text)
          token[1] = text
        elsif whitespace_only?(text)
          text.replace("")
          token[1] = text
        end

        removed
      end
    end
  end
end
