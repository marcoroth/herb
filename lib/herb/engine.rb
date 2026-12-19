# frozen_string_literal: true
# typed: false

require "json"
require "time"
require "pathname"

require_relative "visitor/context"
require_relative "visitor/stack"
require_relative "engine/runtime/session"
require_relative "visitor/context_aware"
require_relative "visitor/diagnostics"
require_relative "engine/helpers"
require_relative "engine/compiler"
require_relative "engine/errors"
require_relative "diagnostic/formatter"

module Herb
  class Engine
    attr_reader :src #: String
    attr_reader :context #: Visitor::Context
    attr_reader :bufvar #: String
    attr_reader :visitors #: Visitor::Stack

    #: () -> Pathname?
    def filename
      @context.file_path
    end

    #: () -> Pathname
    def project_path
      @context.project_path
    end

    #: () -> String
    def relative_file_path
      @context.relative_file_path
    end

    #: (String) -> String
    def string_literal(text)
      "'#{text.gsub(/['\\]/, '\\\\\&')}#{@text_end}"
    end

    STRING_LITERAL_ESCAPES = {
      "\\" => "\\\\",
      '"' => "\\\"",
      "#" => "\\#",
      "\n" => "\\n",
      "\r" => "\\r",
    }.freeze #: Hash[String, String]

    #: (String) -> String
    def escaped_string_literal(text)
      escaped = text.gsub(/[\\"#\n\r]/, STRING_LITERAL_ESCAPES)

      "\"#{escaped}\"#{".freeze" if @freeze_template_literals}"
    end

    ESCAPE_TABLE = {
      "&" => "&amp;",
      "<" => "&lt;",
      ">" => "&gt;",
      '"' => "&quot;",
      "'" => "&#39;",
    }.freeze

    ATTRIBUTE_ESCAPE_TABLE = ESCAPE_TABLE.merge(
      "\n" => "&#10;",
      "\r" => "&#13;",
      "\t" => "&#9;"
    ).freeze

    BLOCK_CAPTURE_MODES = [:append, :implicit].freeze

    APPEND_PROTOCOLS = [:concat, :output_buffer].freeze

    def initialize(input, properties = {})
      @context = Visitor::Context.new(
        file_path: properties[:filename],
        project_path: properties[:project_path],
        options: context_options(properties),
        resolver: properties[:resolver],
        **(properties[:context] || {})
      )

      @bufvar = properties[:bufvar] || properties[:outvar] || "_buf"
      @escape = properties.fetch(:escape) { properties.fetch(:escape_html, false) }
      @block_capture = properties.fetch(:block_capture, :append)

      unless BLOCK_CAPTURE_MODES.include?(@block_capture)
        raise ArgumentError, "unknown block_capture mode: #{@block_capture.inspect} (expected one of #{BLOCK_CAPTURE_MODES.map(&:inspect).join(", ")})"
      end

      @append_protocol = properties.fetch(:append_protocol, :concat)

      unless APPEND_PROTOCOLS.include?(@append_protocol)
        raise ArgumentError, "unknown append_protocol: #{@append_protocol.inspect} (expected one of #{APPEND_PROTOCOLS.map(&:inspect).join(", ")})"
      end

      if @append_protocol == :output_buffer && @block_capture == :implicit
        raise ArgumentError, "block_capture: :implicit requires append_protocol: :concat"
      end

      @escapefunc = properties.fetch(:escapefunc) { default_escape_function(implicit_capture? ? "escape_html_safe" : "h") }
      @attrfunc = properties.fetch(:attrfunc) { default_escape_function("attr") unless output_buffer? }
      @jsfunc = properties.fetch(:jsfunc) { default_escape_function("js") unless output_buffer? }
      @cssfunc = properties.fetch(:cssfunc) { default_escape_function("css") unless output_buffer? }
      @capture_stack = [] #: Array[untyped]
      @newline_pending = 0
      @src = properties[:src] || +""
      @chain_appends = properties[:chain_appends]
      @buffer_on_stack = false
      @parser_options = properties.fetch(:parser_options, default_parser_options).transform_keys(&:to_sym)

      @visitors = Visitor::Stack.build(properties.fetch(:visitors, Visitor::Stack.new))
      @visitors.validate_order!
      @parser_options = Herb::Visitor.parser_options_for(@visitors, @parser_options)

      @freeze = properties[:freeze]
      @freeze_template_literals = properties.fetch(:freeze_template_literals, true)
      @text_end = @freeze_template_literals ? "'.freeze" : "'"

      bufval = properties[:bufval] || "::String.new"
      preamble = properties[:preamble] || (output_buffer? ? "" : "#{@bufvar} = #{bufval};")
      postamble = properties[:postamble] || (output_buffer? ? @bufvar.to_s : "#{@bufvar}.to_s\n")
      preamble = "#{preamble}; " unless preamble.empty? || preamble.end_with?(";", " ", "\n")

      @src << "# frozen_string_literal: true\n" if @freeze

      parse_result = ::Herb.parse(input, **parse_options, track_whitespace: true)
      parser_errors = parse_result.errors

      if parser_errors.any?
        handle_parser_errors(parser_errors, input, parse_result.value)
      else
        @visitors.each do |visitor|
          visitor.inherit_context(@context) if visitor.is_a?(Visitor::ContextAware)
          visitor.bufvar = @bufvar if visitor.respond_to?(:bufvar=)

          parse_result.value.accept(visitor)
        end

        @visitors.each do |visitor| # rubocop:disable Style/CombinableLoops
          visitor.finish(parse_result.value) if visitor.respond_to?(:finish)
        end

        wrapping = wrap_postamble(postamble)
        wrapped = !wrapping.equal?(postamble)
        postamble = wrapping

        compiler = compiler_class.new(self, properties.merge(source: input))

        parse_result.value.accept(compiler)

        static_body = buffer_required?(properties) || wrapped ? nil : compile_static_body(compiler)

        if static_body
          @src << static_body
        else
          write_buffer_prelude(properties, preamble)

          report(input)

          compiler.generate_output

          @src << "\n" unless @src.end_with?("\n")
          add_postamble(postamble)

          @src << "; ensure\n  #{@bufvar} = __original_outvar\nend\n" if properties[:ensure]

          insert_herb_alias!
        end
      end

      if properties.fetch(:validate_ruby, false)
        ensure_valid_ruby!(@src)
      end

      @src.freeze
      freeze
    end

    def self.h(value)
      value.to_s.gsub(/[&<>"']/, ESCAPE_TABLE)
    end

    #: (untyped) -> String
    def self.escape_html_safe(value)
      string = value.to_s

      return string if html_safe?(value) || html_safe?(string)

      h(string)
    end

    #: (untyped) -> bool
    def self.html_safe?(value)
      value.respond_to?(:html_safe?) && value.html_safe? == true
    end

    #: (untyped) -> String
    def self.raw(value)
      string = value.to_s

      string.respond_to?(:html_safe) ? string.html_safe : string
    end

    def self.attr(value)
      value.to_s.gsub(/[&<>"'\n\r\t]/, ATTRIBUTE_ESCAPE_TABLE)
    end

    def self.js(value)
      value.to_s.gsub(/[\\'"`$<>&\n\r\t\f\b]/) do |char|
        case char
        when "\n" then "\\n"
        when "\r" then "\\r"
        when "\t" then "\\t"
        when "\f" then "\\f"
        when "\b" then "\\b"
        else
          "\\x#{char.ord.to_s(16).rjust(2, "0")}"
        end
      end
    end

    def self.css(value)
      value.to_s.gsub(/[^\w-]/) do |char|
        "\\#{char.ord.to_s(16).rjust(6, "0")}"
      end
    end

    def self.nested_attribute_value(value)
      value.is_a?(::String) || value.is_a?(::Symbol) ? value.to_s : value.to_json
    end

    def self.spaced_attributes(value)
      string = value.to_s

      string.empty? ? string : raw(" #{string}")
    end

    def self.attribute_overridden?(name, splats, grouped: true, keys: nil, truthy: false)
      token = [keys == :string ? ::String : ::Symbol, name]

      splats.any? do |hash, prefix|
        hash.any? { |key, value| (!truthy || value) && splat_key_covers?(splat_key_token(key, prefix, keys), prefix, token, grouped) }
      end
    end

    def self.splat_attributes(hash, prefix, names, splats, keys: nil)
      kind = keys == :string ? ::String : ::Symbol
      later_groups = splats.filter_map { |_other, other_prefix| [kind, other_prefix] if other_prefix }

      hash.reject do |key, value|
        token = splat_key_token(key, prefix, keys)

        (prefix.nil? && later_groups.include?(token)) ||
          names.any? { |name, grouped, falsy| (!falsy || !value) && splat_key_covers?(token, prefix, [kind, name], grouped) } ||
          splats.any? { |other, other_prefix|
            other.each_key.any? { |other_key| splat_key_covers?(splat_key_token(other_key, other_prefix, keys), other_prefix, token, !prefix.nil?) }
          }
      end
    end

    def self.splat_key_token(key, prefix, keys)
      kind = if !key.is_a?(::Symbol) && !key.is_a?(::String)
               ::Object
             elsif keys == :string
               ::String
             elsif keys == :symbol
               ::Symbol
             else
               key.class
             end

      [kind, prefix ? "#{prefix}-#{key.to_s.tr("_", "-")}" : key.to_s]
    end

    def self.splat_key_covers?(token, prefix, other, grouped)
      return true if token == other
      return false unless grouped && prefix.nil? && token[0] == other[0]

      ["data", "aria"].include?(token[1]) && other[1].start_with?("#{token[1]}-")
    end

    protected

    #: () -> untyped
    def compiler_class
      Compiler
    end

    def add_text(text)
      return if text.empty?

      text = text.gsub(/['\\]/, '\\\\\&')

      if output_buffer?
        if text == "\n"
          @newline_pending += 1
        else
          with_buffer do
            @src << ".safe_append='"
            @src << ("\n" * @newline_pending) if @newline_pending.positive?
            @src << text << @text_end
          end

          @newline_pending = 0
        end
      else
        with_buffer { @src << " << '" << text << @text_end }
      end
    end

    def add_generated_text(text)
      return add_text(text) unless text.include?("\n")

      add_code("#{@bufvar} << ::Herb::Engine.raw(#{escaped_string_literal(text)})")
    end

    def add_code(code)
      flush_pending_newlines

      terminate_expression

      if code.include?("=begin") || code.include?("=end")
        @src << "\n" << code
        @src << "\n" unless code.end_with?("\n")
      else
        @src << " " unless code.match?(/\A\n+\z/)
        @src << code

        if Helpers.comment?(code) || Helpers.heredoc?(code)
          @src << "\n" unless code[-1] == "\n"
        else
          @src << ";" unless code[-1] == "\n"
        end
      end

      @buffer_on_stack = false
    end

    def expression_block?
      @_in_expression_block || false
    end

    def add_expression(indicator, code)
      return add_output_buffer_expression(indicator, code) if output_buffer?

      unescaped = (indicator == "=") ^ @escape

      if expression_block?
        unescaped ? add_expression_block_result(code) : add_expression_block_result_escaped(code)
      else
        unescaped ? add_expression_result(code) : add_expression_result_escaped(code)
      end
    end

    def add_context_aware_expression(indicator, code, context)
      escapefunc = context_escape_function(context)

      if escapefunc.nil?
        add_expression(indicator, code)
      elsif output_buffer?
        flush_pending_newlines

        with_buffer { @src << ".safe_expr_append=(#{escapefunc}((" << code << trailing_newline(code) << ")))" }
      else
        with_buffer { @src << " << #{escapefunc}((" << code << trailing_newline(code) << "))" }
      end
    end

    def add_context_aware_expression_block(indicator, code, context)
      escapefunc = context_escape_function(context)

      return add_expression_block(indicator, code) if escapefunc.nil? || output_buffer? || implicit_capture?

      @_expression_block_open_paren = true

      with_buffer { @src << " << #{escapefunc}((" << code << trailing_newline(code) }
    end

    def context_escape_function(context)
      case context
      when :attribute_value then @attrfunc
      when :script_content then @jsfunc
      when :style_content then @cssfunc
      end
    end

    def add_expression_result(code)
      with_buffer {
        @src << " << (" << code << trailing_newline(code) << ").to_s"
      }
    end

    def add_expression_result_escaped(code)
      with_buffer {
        @src << " << " << @escapefunc << "((" << code << trailing_newline(code) << "))"
      }
    end

    def add_expression_block(indicator, code)
      return add_output_buffer_expression_block(indicator, code) if output_buffer?
      return add_implicit_expression_block(indicator, code) if implicit_capture?

      @_in_expression_block = true
      @_expression_block_open_paren = false

      add_expression(indicator, code)
    ensure
      @_in_expression_block = false
    end

    def add_expression_block_result(code)
      @_expression_block_open_paren = true

      with_buffer {
        @src << " << (" << code << trailing_newline(code)
      }
    end

    def add_expression_block_result_escaped(code)
      @_expression_block_open_paren = true

      with_buffer {
        @src << " << " << @escapefunc << "((" << code << trailing_newline(code)
      }
    end

    def add_expression_block_end(code, escaped: false)
      return add_implicit_expression_block_end(code) if implicit_capture?

      if @_expression_block_open_paren
        terminate_expression

        trailing_newline = code.end_with?("\n")
        code_stripped = code.chomp

        @src.chomp! if @src.end_with?("\n") && code_stripped.start_with?(" ") && !trailing_newline

        @src << " " << code_stripped
        @src << "\n" if Helpers.comment?(code_stripped)
        @src << (escaped ? "))" : ")")
        @src << (trailing_newline ? "\n" : ";")

        @buffer_on_stack = false
      else
        add_code(code)
      end
    end

    def trailing_newline(code)
      return "\n" if Helpers.comment?(code)
      return "\n" if Helpers.ends_on_heredoc_terminator?(code)

      ""
    end

    def implicit_capture?
      @block_capture == :implicit
    end

    def output_buffer?
      @append_protocol == :output_buffer
    end

    def add_output_buffer_expression(indicator, code)
      flush_pending_newlines

      with_buffer { @src << output_buffer_append_method(indicator) << "(" << code << trailing_newline(code) << ")" }
    end

    def add_output_buffer_expression_block(indicator, code)
      flush_pending_newlines

      with_buffer { @src << output_buffer_append_method(indicator) << " " << code }
    end

    def output_buffer_append_method(indicator)
      indicator == "==" || @escape ? ".safe_expr_append=" : ".append="
    end

    def flush_pending_newlines
      return unless @newline_pending.positive?

      with_buffer { @src << ".safe_append='#{"\n" * @newline_pending}" << @text_end }

      @newline_pending = 0
    end

    def add_implicit_expression_block(indicator, code)
      unescaped = (indicator == "=") ^ @escape
      depth = @capture_stack.size + 1
      result_var = "__herb_block_result_#{depth}"
      capture_var = "__herb_capture_#{depth}"

      terminate_expression

      @src << " #{result_var} = #{code}"
      @src << trailing_newline(code)
      @src << "; #{capture_var} = +'';"

      @capture_stack << [result_var, capture_var, unescaped, @bufvar]
      @bufvar = capture_var
      @buffer_on_stack = false
    end

    def add_implicit_expression_block_end(code)
      frame = @capture_stack.pop
      return add_code(code) unless frame

      result_var, capture_var, unescaped, outer_bufvar = frame

      terminate_expression

      trailing_newline = code.end_with?("\n")
      code_stripped = code.strip

      @src << " #{capture_var}.html_safe; #{code_stripped}"
      @src << "\n" if Helpers.comment?(code_stripped)
      @src << (trailing_newline ? "\n" : ";")

      @bufvar = outer_bufvar
      @buffer_on_stack = false

      if unescaped
        with_buffer { @src << " << (" << result_var << ").to_s" }
      else
        with_buffer { @src << " << " << @escapefunc << "((" << result_var << "))" }
      end
    end

    def add_postamble(postamble)
      flush_pending_newlines

      terminate_expression
      @src << postamble
    end

    def with_buffer(&block)
      if @chain_appends
        @src << "; " << @bufvar unless @buffer_on_stack
        yield
        @buffer_on_stack = true
      else
        @src << " " << @bufvar
        yield
        @src << ";"
      end
    end

    def terminate_expression
      @src << "; " if @chain_appends && @buffer_on_stack
    end

    private

    #: (Hash[Symbol, untyped]) -> bool
    def buffer_required?(properties)
      return true if output_buffer?
      return true if properties[:ensure] || properties[:preamble] || properties[:postamble] || properties[:bufval]

      collected_diagnostics.any?
    end

    #: (String) -> String
    def wrap_postamble(postamble)
      @visitors.reduce(postamble) do |carried, visitor|
        visitor.respond_to?(:postamble) ? visitor.postamble(carried) : carried
      end
    end

    #: (untyped) -> String?
    def compile_static_body(compiler)
      @visitors.each do |visitor|
        next unless visitor.respond_to?(:compile_static_body)

        body = visitor.compile_static_body(self, compiler)

        return body if body
      end

      nil
    end

    #: () -> Array[Herb::Diagnostic]
    def collected_diagnostics
      @visitors.grep(Visitor::Diagnostics).flat_map(&:diagnostics)
    end

    #: (Hash[Symbol, untyped], String) -> void
    def write_buffer_prelude(properties, preamble)
      if properties[:ensure]
        @src << "begin; __original_outvar = #{@bufvar}"
        @src << (/\A@[^@]/.match?(@bufvar) ? "; " : " if defined?(#{@bufvar}); ")
      end

      @herb_alias_index = (@src.length if @escape && @escapefunc.to_s.start_with?("__herb."))
      @src << preamble
    end

    #: () -> void
    def insert_herb_alias!
      return unless @herb_alias_index
      return unless @src.include?("__herb.")

      @src.insert(@herb_alias_index, "__herb = ::Herb::Engine; ")
    end

    def handle_parser_errors(parser_errors, input, _ast)
      diagnostics = Diagnostic.from_errors(parser_errors, template: relative_file_path)
      formatter = Diagnostic::Formatter.new(input, diagnostics, filename: filename)

      raise ParseError.new(
        formatter.summary,
        details: formatter,
        diagnostics: diagnostics,
        source: input,
        filename: relative_file_path,
        visitors: @visitors.descriptions,
        parser_options: @parser_options
      )
    end

    #: (String) -> void
    def report(input)
      reporters = @visitors.grep(Visitor::Diagnostics)
      diagnostics = reporters.flat_map(&:diagnostics)

      return if diagnostics.empty?

      emit_compile_diagnostics(diagnostics)

      fatal = reporters.select { |reporter| reporter.respond_to?(:fatal?) && reporter.fatal? }

      raise_for(fatal.flat_map(&:errors), input)
    end

    #: (Array[Herb::Diagnostic]) -> void
    def emit_compile_diagnostics(diagnostics)
      entries = diagnostics.map { |diagnostic| diagnostic.to_ruby(relative_file_path) }.join(", ")

      @src << " ::Herb::Engine::Runtime::Session.record_compile_diagnostics(#{relative_file_path.inspect}, [#{entries}].freeze);"
    end

    #: (Array[Herb::Diagnostic], String) -> void
    def raise_for(errors, input)
      return if errors.empty?

      declared = errors.find(&:error_class)
      error_class = declared&.error_class

      if declared && error_class
        raise error_class.new(
          declared.message,
          line: declared.location&.start&.line,
          column: declared.location&.start&.column,
          filename: filename,
          suggestion: declared.suggestion
        )
      end

      formatter = Diagnostic::Formatter.new(input, errors, filename: filename)

      raise CompilationError.new(
        formatter.summary,
        details: formatter,
        diagnostics: errors,
        visitors: @visitors.descriptions,
        parser_options: @parser_options
      )
    end

    def context_options(properties)
      properties.except(:visitors, :src, :context, :resolver)
    end

    #: (String) -> String
    def default_escape_function(name)
      @escape ? "__herb.#{name}" : "::Herb::Engine.#{name}"
    end

    #: () -> Hash[Symbol, untyped]
    def parse_options
      return @parser_options if @parser_options.key?(:track_locations)

      @parser_options.merge(track_locations: false)
    end

    #: () -> Hash[Symbol, untyped]
    def default_parser_options
      fallback = {} #: Hash[Symbol, untyped]

      Herb.configuration.engine_option("parser_options", fallback)
    end

    def ensure_valid_ruby!(source)
      RubyVM::InstructionSequence.compile(source)
    rescue SyntaxError => e
      return if e.message.include?("Invalid yield")

      begin
        require "prism"
      rescue LoadError
        # Prism not available, fall through
      end

      raise InvalidRubyError.new("Compiled template produced invalid Ruby:\n  - #{e.message}", compiled_source: @src) unless defined?(Prism)

      prism_result = Prism.parse(@src)
      syntax_errors = prism_result.errors.reject { |error| error.type == :invalid_yield }

      if syntax_errors.any?
        details = syntax_errors.map { |error| "  - #{error.message} (line #{error.location.start_line})" }.join("\n")
        raise InvalidRubyError.new("Compiled template produced invalid Ruby:\n#{details}", compiled_source: @src)
      end
    end
  end
end
