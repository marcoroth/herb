# frozen_string_literal: true
# typed: false

require "erb"
require "fileutils"
require "yaml"

module Herb
  module Template
    def self.underscore(name)
      name
        .gsub(/([A-Z])(?=[A-Z][a-z])/, '\1_')
        .gsub(/([a-z\d])([A-Z])/, '\1_\2')
    end

    ALWAYS_INVISIBLE_FIELD_CLASSES = ["PrismContextField", "AnalyzedRubyField"].freeze
    CONDITIONALLY_INVISIBLE_FIELD_CLASSES = ["PrismSerializedField", "PrismNodeField"].freeze
    ALL_INVISIBLE_FIELD_CLASSES = (ALWAYS_INVISIBLE_FIELD_CLASSES + CONDITIONALLY_INVISIBLE_FIELD_CLASSES).freeze

    NON_NILABLE_RUBY_TYPES = [
      "Array[Herb::AST::Node]",
      "Array[Herb::AST::ERBWhenNode]",
      "Array[Herb::AST::ERBInNode]",
      "bool",
      "nil"
    ].freeze

    PrismConfigField = Data.define(:name, :type)

    PrismConfigNode = Data.define(:name, :type_id, :fields, :flags) do
      def entries
        flags ? [PrismConfigField.new(flags, "__flags")] + fields : fields
      end
    end

    class Field
      attr_reader :name, :options

      def initialize(name:, **options)
        @name = name
        @options = options
      end

      def nilable?
        !NON_NILABLE_RUBY_TYPES.include?(ruby_type)
      end

      def nilable_ruby_type
        nilable? ? "#{ruby_type}?" : ruby_type
      end

      def default_ruby_value
        case ruby_type
        when "bool" then "false"
        when /\AArray\[/ then "[]"
        else "nil"
        end
      end

      def writable?
        options.fetch(:writable, false)
      end

      def always_invisible?
        ALWAYS_INVISIBLE_FIELD_CLASSES.include?(self.class.name.split("::").last)
      end

      def conditionally_invisible?
        CONDITIONALLY_INVISIBLE_FIELD_CLASSES.include?(self.class.name.split("::").last)
      end

      def invisible?
        ALL_INVISIBLE_FIELD_CLASSES.include?(self.class.name.split("::").last)
      end
    end

    class FieldVisibility
      attr_reader :field, :prism_field_name

      def initialize(field:, static_last:, dynamic_last:, prism_field_name:)
        @field = field
        @static_last = static_last
        @dynamic_last = dynamic_last
        @prism_field_name = prism_field_name
      end

      def static_last?
        @static_last
      end

      def dynamic_last?
        @dynamic_last
      end

      def symbol
        @static_last ? "└── " : "├── "
      end

      def prefix
        @static_last ? "    " : "│   "
      end
    end

    class ArrayField < Field
      def initialize(kind:, **)
        @kind = kind
        super(**)
      end

      def ruby_type
        if specific_kind
          if specific_kind.end_with?("Node")
            "Array[Herb::AST::#{specific_kind}]"
          else
            "Array[#{specific_kind}]"
          end
        elsif union_kind
          "Array[(#{union_kind.map { |k| "Herb::AST::#{k}" }.join(" | ")})]"
        else
          "Array"
        end
      end

      def c_type
        "hb_array_T*"
      end

      def c_item_type
        if specific_kind
          "AST_#{Template.underscore(specific_kind).upcase}_T*"
        else
          "void*"
        end
      end

      def specific_kind
        @kind unless @kind.is_a?(Array)
      end

      def union_kind
        @kind if @kind.is_a?(Array)
      end
    end

    class NodeField < Field
      def initialize(kind:, **)
        @kind = kind
        super(**)
      end

      def c_type
        if specific_kind
          "struct AST_#{Template.underscore(specific_kind).upcase}_STRUCT*"
        else
          "AST_NODE_T*"
        end
      end

      def ruby_type
        if specific_kind
          "Herb::AST::#{specific_kind}"
        elsif union_kind
          "(#{union_kind.map { |k| "Herb::AST::#{k}" }.join(" | ")})"
        else
          "Herb::AST::Node"
        end
      end

      def specific_kind
        @kind unless @kind.is_a?(Array)
      end

      def union_kind
        @kind if @kind.is_a?(Array)
      end

      def union_type_name
        return nil unless union_kind

        union_kind.sort.join("Or")
      end

      def rust_type
        if specific_kind && specific_kind != "Node"
          "Option<Box<#{specific_kind}>>"
        elsif union_kind
          "Option<#{union_type_name}>"
        else
          "Option<Box<AnyNode>>"
        end
      end

      def java_type
        specific_kind || "Node" # Java uses base type for union_kind, could use sealed interface in future
      end
    end

    class BorrowedNodeField < NodeField
    end

    class TokenField < Field
      def ruby_type
        "Herb::Token"
      end

      def c_type
        "token_T*"
      end
    end

    class TokenTypeField < Field
      def ruby_type
        "String"
      end

      def c_type
        "token_type_T"
      end
    end

    class StringField < Field
      def ruby_type
        "String"
      end

      def c_type
        "hb_string_T"
      end
    end

    class PositionField < Field
      def ruby_type
        "Herb::Position"
      end

      def c_type
        "position_T"
      end
    end

    class LocationField < Field
      def ruby_type
        "Herb::Location"
      end

      def c_type
        "location_T*"
      end
    end

    class IntegerField < Field
      def ruby_type
        "Integer"
      end

      def c_type
        "const int"
      end
    end

    class SizeTField < Field
      def ruby_type
        "Integer"
      end

      def c_type
        "size_t"
      end
    end

    class BooleanField < Field
      def ruby_type
        "bool"
      end

      def c_type
        "bool"
      end
    end

    class PrismNodeField < Field
      def ruby_type
        "String"
      end

      def c_type
        "herb_prism_node_T"
      end

      def rust_type
        "Option<Vec<u8>>"
      end

      def java_type
        "byte[]"
      end

      def js_type
        "Uint8Array | null"
      end
    end

    class PrismContextField < Field
      def ruby_type
        "nil"
      end

      def c_type
        "herb_prism_context_T*"
      end
    end

    class VoidPointerField < Field
      def ruby_type
        "nil"
      end

      def c_type
        "void*"
      end
    end

    class AnalyzedRubyField < Field
      def ruby_type
        "nil"
      end

      def c_type
        "analyzed_ruby_T*"
      end
    end

    class PrismSerializedField < Field
      def ruby_type
        "String"
      end

      def c_type
        "prism_serialized_T"
      end

      def java_type
        "byte[]"
      end

      def rust_type
        "Option<Vec<u8>>"
      end

      def js_type
        "Uint8Array | null"
      end
    end

    class ElementSourceField < Field
      def ruby_type
        "String"
      end

      def c_type
        "hb_string_T"
      end
    end

    module ConfigType
      private

      def normalize_kind(kind, type, name, field_name)
        if kind
          kind = [kind] unless kind.is_a?(Array)

          kind = kind.first if kind.size == 1
        elsif type < NodeField
          raise "Missing kind in config.yml for field #{name}##{field_name}"
        end

        kind
      end

      def field_type_for(name)
        case name
        when "array"            then ArrayField
        when "node"             then NodeField
        when "borrowed_node"    then BorrowedNodeField
        when "token"            then TokenField
        when "token_type"       then TokenTypeField
        when "string"           then StringField
        when "position"         then PositionField
        when "location"         then LocationField
        when "size_t"           then SizeTField
        when "boolean"          then BooleanField
        when "prism_node"       then PrismNodeField
        when "prism_context"    then PrismContextField
        when "analyzed_ruby"    then AnalyzedRubyField
        when "prism_serialized" then PrismSerializedField
        when "element_source"   then ElementSourceField
        when "void*"            then VoidPointerField
        else raise("Unknown field type: #{name.inspect}")
        end
      end
    end

    class ErrorType
      include ConfigType

      attr_reader :name, :type, :struct_type, :struct_name, :human, :fields, :message_template, :message_arguments, :suggestion_template, :suggestion_arguments

      def initialize(config)
        @name = config.fetch("name")
        @message_template = config.dig("message", "template")
        @message_arguments = config.dig("message", "arguments")
        @suggestion_template = config.dig("suggestion", "template")
        @suggestion_arguments = config.dig("suggestion", "arguments") || []

        camelized = Template.underscore(@name)
        @type = camelized.upcase
        @struct_type = "#{camelized.upcase}_T"
        @struct_name = "#{camelized.upcase}_STRUCT"
        @human = camelized.downcase

        @fields = config.fetch("fields", []).map do |field|
          field_name = field.fetch("name")
          type = field_type_for(field.fetch("type"))
          kind = normalize_kind(field.fetch("kind", nil), type, @name, field_name)

          type.new(name: field_name, kind: kind)
        end
      end

      def ruby_suggestion_arguments
        suggestion_arguments.map { |argument| argument.gsub("->", ".") }
      end

      def ruby_suggestion_guards
        suggestion_arguments.map { |argument| argument.split("->").first }.uniq
      end

      def c_type
        @struct_type
      end
    end

    class WarningType
      class Field
        attr_reader :name

        def initialize(config)
          @name = config.fetch("name")
          @nullable = config.fetch("nullable", false)
          type = config.fetch("type")

          raise "Warnings only support string fields, got #{type.inspect} for #{@name}" unless type == "string"
        end

        def nullable? = @nullable
        def ruby_type = nullable? ? "String?" : "String"
        def typescript_type = nullable? ? "string | null" : "string"
        def rust_type = nullable? ? "Option<String>" : "String"

        def camel_case
          first, *rest = @name.split("_")

          [first, *rest.map(&:capitalize)].join
        end
      end

      attr_reader :name, :type, :struct_type, :human, :fields

      def initialize(config)
        @name = config.fetch("name")
        @human = Template.underscore(@name).downcase
        @type = @human.upcase
        @struct_type = "#{@type}_T"
        @only = config["only"]
        @fields = config.fetch("fields", []).map { |field| Field.new(field) }
      end

      def for?(language)
        @only.nil? || @only.include?(language.to_s)
      end
    end

    class NodeType
      include ConfigType

      ERB_TAG_FIELDS = ["tag_opening", "content", "tag_closing"].freeze

      attr_reader :name, :type, :struct_type, :struct_name, :human, :fields

      def initialize(config)
        @name = config.fetch("name")
        camelized = Template.underscore(@name)
        @type = "AST_#{camelized.upcase}"
        @struct_type = "AST_#{camelized.upcase}_T"
        @struct_name = "AST_#{camelized.upcase}_STRUCT"
        @human = camelized.downcase

        @fields = config.fetch("fields", []).map do |field|
          field_name = field.fetch("name")
          type = field_type_for(field.fetch("type"))
          kind = normalize_kind(field.fetch("kind", nil), type, @name, field_name)

          type.new(name: field_name, kind: kind, writable: field.fetch("writable", false))
        end
      end

      def child_fields
        fields.grep_v(BorrowedNodeField)
      end

      def borrowed_fields
        fields.grep(BorrowedNodeField)
      end

      def erb_tag?
        names = fields.map(&:name)

        ERB_TAG_FIELDS.all? { |field| names.include?(field) }
      end

      def html?
        name.start_with?("HTML")
      end

      def c_type
        @struct_type
      end

      def field_visibilities
        @field_visibilities ||= begin
          prism_fields = @fields.select(&:conditionally_invisible?)
          last_prism_field_name = prism_fields.last&.name

          @fields.each_with_index.map do |field, index|
            remaining = @fields[(index + 1)..] || []
            all_remaining_always_invisible = remaining.all?(&:always_invisible?)
            all_remaining_invisible = remaining.all?(&:invisible?)
            any_remaining_conditionally_invisible = remaining.any?(&:conditionally_invisible?)

            static_last = all_remaining_always_invisible
            dynamic_last = !static_last && all_remaining_invisible && any_remaining_conditionally_invisible

            FieldVisibility.new(
              field: field,
              static_last: static_last,
              dynamic_last: dynamic_last,
              prism_field_name: dynamic_last ? last_prism_field_name : nil
            )
          end
        end
      end

      def field_visibility(index)
        field_visibilities[index]
      end
    end

    def self.escape_string(string)
      string.to_s.gsub(/["\\]/) do |char|
        case char
        when "\\" then "\\\\"
        when '"'  then '\\"'
        else char
        end
      end
    end

    class HelperArgument
      attr_reader :name, :position, :type, :optional, :default, :splat, :description

      def initialize(config)
        @name = config.fetch("name")
        @position = config.fetch("position")
        @type = Array(config.fetch("type"))
        @optional = config.fetch("optional", false)
        @default = config.fetch("default", nil)
        @splat = config.fetch("splat", false)
        @description = config.fetch("description", "")
      end

      def type_display
        @type.join(" | ")
      end

      def escaped_description
        Template.escape_string(@description)
      end

      def escaped_default
        @default ? Template.escape_string(@default) : nil
      end
    end

    class HelperBlockArgument
      attr_reader :name, :position, :type, :optional, :description

      def initialize(config)
        @name = config.fetch("name")
        @position = config.fetch("position")
        @type = Array(config.fetch("type"))
        @optional = config.fetch("optional", false)
        @description = config.fetch("description", "")
      end

      def type_display
        @type.join(" | ")
      end

      def escaped_description
        Template.escape_string(@description)
      end
    end

    class HelperOption
      attr_reader :name, :type, :maps_to, :description

      def initialize(config)
        @name = config.fetch("name")
        @type = Array(config.fetch("type"))
        @maps_to = config.fetch("maps_to", nil)
        @description = config.fetch("description", "")
      end

      def type_display
        @type.join(" | ")
      end

      def escaped_description
        Template.escape_string(@description)
      end
    end

    class HelperImplicitAttribute
      attr_reader :name, :source, :source_with_block, :wrapper, :skip_wrapping_for,
                  :wrapper_quotes_arg, :splat_override

      def initialize(config)
        @name = config.fetch("name")
        @source = config.fetch("source")
        @source_with_block = config.fetch("source_with_block", nil)
        @wrapper = config.fetch("wrapper")
        @wrapper_quotes_arg = config.fetch("wrapper_quotes_arg", false)
        @skip_wrapping_for = config.fetch("skip_wrapping_for", [])
        @splat_override = config.fetch("splat_override", nil)
      end
    end

    class HelperSplat
      attr_reader :key_type, :options_transform

      def initialize(config)
        @key_type = config.fetch("key_type", nil)
        @options_transform = config.fetch("options_transform", nil)
      end
    end

    class HelperContent
      attr_reader :source, :arg_position, :skip_if_hash, :to_s_suffix_when_single,
                  :positional_arguments_with_block

      def initialize(config)
        @source = config.fetch("source")
        @arg_position = config.fetch("arg_position", nil)
        @skip_if_hash = config.fetch("skip_if_hash", false)
        @to_s_suffix_when_single = config.fetch("to_s_suffix_when_single", false)
        @positional_arguments_with_block = config.fetch("positional_arguments_with_block", nil)
      end

      def null?
        false
      end

      def first_arg?
        @source == "first_arg"
      end

      def block_or_arg?
        @source == "block_or_arg"
      end
    end

    class HelperSpecialBehavior
      attr_reader :type, :config

      def initialize(config)
        if config.is_a?(String)
          @type = config
          @config = {}
        else
          @type = config.fetch("type")
          @config = config
        end
      end

      def implied_attribute?
        @type == "implied_attribute"
      end

      def wrap_body?
        @type == "wrap_body"
      end

      def multiple_elements?
        @type == "multiple_elements"
      end

      def size_to_dimensions?
        @type == "size_to_dimensions"
      end

      def remove_non_html_options?
        @type == "remove_non_html_options"
      end

      def [](key)
        @config[key.to_s]
      end

      def to_s
        @type
      end
    end

    class HelperTagInfo
      attr_reader :name, :is_void, :preferred, :detect_style, :implicit_attribute

      def initialize(config)
        @name = config.fetch("name")
        @is_void = config.fetch("is_void", false)
        @preferred = config.fetch("preferred", false)
        @detect_style = config.fetch("detect_style", nil)

        implicit_config = config.fetch("implicit_attribute", nil)
        @implicit_attribute = implicit_config ? HelperImplicitAttribute.new(implicit_config) : nil
      end

      def preferred?
        @preferred
      end

      def implicit_attribute?
        !@implicit_attribute.nil?
      end

      def call_name_detect?
        @detect_style == "call_name"
      end

      def receiver_call_detect?
        @detect_style == "receiver_call"
      end
    end

    class StateKind
      attr_reader :name, :article, :prism_nodes

      def initialize(config)
        @name = config.fetch("name")
        @article = config.fetch("article")
        @prism_nodes = config.fetch("prism_nodes", [])
        @literal = config.fetch("literal", false)
        @value = config.fetch("value", false)
        @unknown = config.fetch("unknown", false)
        @falsy = config.fetch("falsy", false)
        @nilable = config.fetch("nilable", false)
      end

      def literal?
        @literal
      end

      def value?
        @value
      end

      def unknown?
        @unknown
      end

      def falsy?
        @falsy
      end

      def nilable?
        @nilable
      end

      def prism_constants
        prism_nodes.map { |node| "PM_#{Template.underscore(node).upcase}" }
      end
    end

    class HTMLContentModel
      CATEGORIES = [
        "metadata", "flow", "sectioning", "heading", "phrasing", "embedded", "interactive", "palpable",
        "script-supporting", "listed", "labelable", "submittable", "resettable", "form-associated"
      ].freeze

      attr_reader :categories, :elements, :forbidden_categories, :forbidden_elements, :parents, :ancestors

      def initialize(config)
        allow = config.fetch("allow")
        forbid = config.fetch("forbid", [])

        @transparent = allow.include?("transparent")
        @text = allow.intersect?(["text", "flow", "phrasing"])
        @categories, @elements = (allow - ["text", "transparent"]).partition { |term| CATEGORIES.include?(term) }
        @forbidden_categories, @forbidden_elements = forbid.partition { |term| CATEGORIES.include?(term) }
        @parents = config.fetch("parents", [])
        @ancestors = config.fetch("ancestors", [])
      end

      def text? = @text
      def transparent? = @transparent

      def element_names
        elements + forbidden_elements + parents + ancestors
      end
    end

    class HTMLOptionalEndTag
      attr_reader :before, :not_before, :at_end_of, :not_at_end_of, :invalid_before, :invalid_at_end_of

      def initialize(config)
        @before = config.fetch("before", [])
        @not_before = config.fetch("not_before", [])
        @at_end_of = config.fetch("at_end_of", [])
        @not_at_end_of = config.fetch("not_at_end_of", [])
        @invalid_before = config.fetch("invalid_before", [])
        @invalid_at_end_of = config.fetch("invalid_at_end_of", [])

        contradictions = (@before & @invalid_before) + (@at_end_of & (@invalid_at_end_of + @not_at_end_of))

        raise "An optional end tag can't be both valid and invalid for #{contradictions.inspect}" if contradictions.any?
        raise "An optional end tag needs either `before` or `not_before`" if @not_before.any? && (@before + @invalid_before).any?
      end

      def element_names
        before + not_before + at_end_of + not_at_end_of + invalid_before + invalid_at_end_of
      end
    end

    class HTMLElement
      attr_reader :name, :description, :docs, :categories, :conditional_categories, :interactive_when, :content, :content_conditions, :optional_end_tag

      def initialize(config)
        @name = config.fetch("name")
        @description = config.fetch("description")
        @docs = config["docs"]
        @void = config.fetch("void", false)
        @deprecated = config.fetch("deprecated", false)
        @whitespace_preserving = config.fetch("whitespace_preserving", false)
        @inline = config.fetch("inline", false)
        @categories = config.fetch("categories", [])
        @conditional_categories = config.fetch("conditional_categories", [])
        @interactive_when = config["interactive_when"]

        content = config.fetch("content") { @void ? { "allow" => [] } : nil }

        @content = content && HTMLContentModel.new(content)
        @content_conditions = content ? content.fetch("when", []).map { |condition| HTMLContentModel.new(condition) } : []

        @optional_end_tag = config["optional_end_tag"] && HTMLOptionalEndTag.new(config["optional_end_tag"])

        unknown = (@categories - HTMLContentModel::CATEGORIES) + (@conditional_categories - @categories)

        raise "Unknown categories #{unknown.inspect} for #{@name}" if unknown.any?
        raise "`interactive_when` of #{@name} doesn't match its conditional categories" if @conditional_categories.include?("interactive") == @interactive_when.nil?
        raise "A content condition of #{@name} needs parents or ancestors" if @content_conditions.any? { |condition| condition.parents.empty? && condition.ancestors.empty? }
      end

      def content_models
        [content, *content_conditions].compact
      end

      def void? = @void
      def deprecated? = @deprecated
      def whitespace_preserving? = @whitespace_preserving
      def inline? = @inline
    end

    class ForeignElement < HTMLElement
      INTEGRATION_POINTS = ["html", "mathml_text"].freeze

      attr_reader :integration_point, :integration_point_encodings

      def initialize(config)
        super

        @integration_point = config["integration_point"]
        @integration_point_encodings = config.fetch("integration_point_encodings", [])
        @mathml_in_text = config.fetch("mathml_in_text", false)

        raise "Unknown integration point #{@integration_point.inspect} for #{name}" unless [nil, *INTEGRATION_POINTS].include?(@integration_point)
        raise "The encodings of #{name} need the integration point \"html\"" if @integration_point_encodings.any? && @integration_point != "html"
      end

      def mathml_in_text? = @mathml_in_text
    end

    class HTMLAttribute
      TYPES = ["string", "boolean", "number", "enum"].freeze

      attr_reader :name, :description, :docs, :type, :value_type, :value_description, :values, :suggestions, :replacement

      def initialize(config, value_types)
        @name = config.fetch("name")
        @description = config.fetch("description")
        @docs = config["docs"]
        @value_type = config.fetch("type")

        definition = value_types.fetch(@value_type) { config.merge("base" => @value_type, "description" => nil) }

        @type = definition.fetch("base")
        @value_description = definition["description"]
        @values = definition.fetch("values", [])
        @suggestions = config.fetch("suggestions") { definition.fetch("suggestions", []) }
        @deprecated = config.fetch("deprecated", false)
        @replacement = config["replacement"]
        @experimental = config.fetch("experimental", false)
        @presence = config.fetch("presence", @type == "boolean")

        raise "Unknown attribute type #{@type.inspect} for #{@name}" unless TYPES.include?(@type)
        raise "Attribute #{@name} needs values exactly when its type is \"enum\"" unless (@type == "enum") == @values.any?
        raise "Attribute #{@name} has a replacement but isn't deprecated" if @replacement && !@deprecated
      end

      def deprecated? = @deprecated
      def experimental? = @experimental
      def presence? = @presence
    end

    class ForeignAttribute < HTMLAttribute
      attr_reader :elements

      def initialize(config, value_types)
        super

        @elements = config.fetch("elements", [])
      end
    end

    class ForeignVocabulary
      attr_reader :elements, :global_attributes, :element_attributes

      def initialize(config, html_value_types)
        value_types = html_value_types.merge(config.fetch("value_types")) do |name|
          raise "Value type #{name.inspect} is already defined for HTML"
        end

        @elements = config.fetch("elements").map { |element| ForeignElement.new(element) }
        @global_attributes = config.fetch("global_attributes").map { |attribute| ForeignAttribute.new(attribute, value_types) }
        @element_attributes = config.fetch("element_attributes").map { |attribute| ForeignAttribute.new(attribute, value_types) }

        validate!
      end

      def integration_points(kind)
        elements.select { |element| element.integration_point == kind && element.integration_point_encodings.empty? }.map { |element| element.name.downcase }
      end

      def encoded_integration_points
        elements.select { |element| element.integration_point_encodings.any? }
      end

      private

      def validate!
        pairs = element_attributes.flat_map { |attribute| attribute.elements.map { |element| "#{element} #{attribute.name}" } }
        unknown = element_attributes.flat_map(&:elements).uniq - elements.map(&:name)
        incomplete = element_attributes.select { |attribute| attribute.elements.empty? }.map(&:name)

        raise "Unknown elements in attributes: #{unknown.inspect}" if unknown.any?
        raise "Attributes without elements: #{incomplete.inspect}" if incomplete.any?

        [elements.map(&:name), global_attributes.map(&:name), pairs].each do |names|
          duplicates = names.map(&:downcase).tally.select { |_name, count| count > 1 }.keys

          raise "Defined more than once: #{duplicates.inspect}" if duplicates.any?
        end
      end
    end

    class ForeignContentElement
      attr_reader :name, :kind

      def initialize(config)
        @name = config.fetch("name")
        @kind = config.fetch("kind")
        @end_tag = config.fetch("end_tag", true)
        @html_only = config.fetch("html_only", false)

        raise "Unknown foreign content kind #{@kind.inspect} for #{@name}" unless ["raw_text", "rcdata"].include?(@kind)
      end

      def raw_text? = @kind == "raw_text"
      def rcdata? = @kind == "rcdata"
      def end_tag? = @end_tag
      def html_only? = @html_only
    end

    class SlotsComponentAttribute
      attr_reader :name, :type, :description

      def initialize(config)
        @name = config.fetch("name")
        @type = config.fetch("type")
        @description = config.fetch("description")
      end
    end

    class SlotsComponent
      attr_reader :name, :parents, :description, :attributes

      def initialize(config)
        @name = config.fetch("name")
        @parents = config.fetch("parents", nil)
        @description = config.fetch("description")
        @attributes = config.fetch("attributes", []).map { |attribute| SlotsComponentAttribute.new(attribute) }
        @deferred = config.fetch("deferred", false)
        @void = config.fetch("void", false)
      end

      def deferred?
        @deferred
      end

      def void?
        @void
      end
    end

    class StateOperator
      attr_reader :operator, :mirrored, :negated

      def initialize(config)
        @operator = config.fetch("operator")
        @mirrored = config.fetch("mirrored", nil)
        @negated = config.fetch("negated")
        @ordered = config.fetch("ordered", false)
      end

      def ordered?
        @ordered
      end
    end

    class StateTransform
      attr_reader :name, :operation, :kinds, :returns, :only

      def initialize(config)
        @name = config.fetch("name")
        @operation = config.fetch("operation")
        @kinds = config.fetch("kinds", nil)
        @returns = config.fetch("returns")
        @only = config.fetch("only")
      end

      def ruby_kinds
        kinds ? "[#{kinds.map { |kind| ":#{kind}" }.join(", ")}]" : "nil"
      end

      def typescript_kinds
        kinds ? "[#{kinds.map(&:inspect).join(", ")}]" : "null"
      end
    end

    class StatePredicate
      attr_reader :name, :comparand, :operator, :kinds, :only, :rewrite, :negated

      def initialize(config)
        @name = config.fetch("name")
        @comparand = config.fetch("comparand", nil)
        @operator = config.fetch("operator", nil)
        @kinds = config.fetch("kinds", nil)
        @only = config.fetch("only")
        @rewrite = config.fetch("rewrite", nil)
        @negated = config.fetch("negated", nil)
      end

      def unary?
        !operator.nil? && comparand.nil?
      end

      def ruby_kinds
        kinds ? "[#{kinds.map { |kind| ":#{kind}" }.join(", ")}]" : "nil"
      end

      def typescript_kinds
        kinds ? "[#{kinds.map(&:inspect).join(", ")}]" : "null"
      end

      def literal(value)
        value.inspect
      end
    end

    class HelperType
      attr_reader :name, :source, :gem, :output, :visibility, :receiver, :supports_block,
                  :supported, :description, :signature, :documentation_url, :tag,
                  :content, :splat, :attributes_arg, :attributes_arg_with_block,
                  :transform_style, :custom_transform,
                  :arguments, :options, :block_arguments, :special_behaviors, :aliases

      def initialize(config)
        @name = config.fetch("name")
        @source = config.fetch("source")
        @gem = config.fetch("gem")
        @output = config.fetch("output", "html")
        @visibility = config.fetch("visibility", "public")
        @receiver = config.fetch("receiver", "view")
        @supports_block = config.fetch("supports_block", false)
        @supported = config.fetch("supported", false)
        @description = config.fetch("description", "").strip
        @signature = config.fetch("signature")
        @documentation_url = config.fetch("documentation_url")

        tag_config = config.fetch("tag", nil)
        @tag = tag_config ? HelperTagInfo.new(tag_config) : nil

        content_config = config.fetch("content", nil)
        @content = content_config ? HelperContent.new(content_config) : nil

        splat_config = config.fetch("splat", nil)
        @splat = splat_config ? HelperSplat.new(splat_config) : nil

        @attributes_arg = config.fetch("attributes_arg", nil)
        @attributes_arg_with_block = config.fetch("attributes_arg_with_block", nil)
        @transform_style = config.fetch("transform_style", "generic")
        @custom_transform = config.fetch("custom_transform", nil)

        @arguments = (config.fetch("arguments", []) || []).map { |arg| HelperArgument.new(arg) }
        @options = (config.fetch("options", []) || []).map { |opt| HelperOption.new(opt) }
        @block_arguments = (config.fetch("block_arguments", []) || []).map { |arg| HelperBlockArgument.new(arg) }

        raw_behaviors = config.fetch("special_behaviors", []) || []
        @special_behaviors = raw_behaviors.map { |b| HelperSpecialBehavior.new(b) }
        @aliases = config.fetch("aliases", []) || []
      end

      def tag_name
        @tag&.name
      end

      def void?
        @tag&.is_void || false
      end

      def preferred_for_tag
        @tag&.preferred || false
      end

      def detect_style
        @tag&.detect_style
      end

      def implicit_attribute
        @tag&.implicit_attribute
      end

      # "ActionView::Helpers::UrlHelper#link_to" => "UrlHelper"
      def module_name
        source.split("#").first.split("::").last
      end

      # "ActionView::Helpers::UrlHelper#link_to" => "url_helper"
      def module_key
        module_name.gsub(/([A-Z]+)([A-Z][a-z])/, '\1_\2').gsub(/([a-z\d])([A-Z])/, '\1_\2').downcase
      end

      # "link_to" => "link_to", "current_page?" => "current_page_p", "uncacheable!" => "uncacheable_bang"
      def safe_name
        name.gsub("?", "_p").gsub("!", "_bang")
      end

      # "link_to" => "LINK_TO", "current_page?" => "CURRENT_PAGE_P", "content_for?" => "CONTENT_FOR_P"
      def constant_name
        safe_name.upcase
      end

      # "link_to" => "LinkTo", "current_page?" => "CurrentPage"
      def camel_case_name
        safe_name.split("_").map(&:capitalize).join
      end

      # "link_to" => "linkTo", "current_page?" => "currentPage"
      def lower_camel_case_name
        parts = safe_name.split("_")

        parts.first + parts[1..].map(&:capitalize).join
      end

      def escaped_description
        Template.escape_string(@description)
      end

      def escaped_signature
        Template.escape_string(@signature)
      end

      def public?
        @visibility == "public"
      end

      def internal?
        @visibility == "internal"
      end

      def view_receiver?
        @receiver == "view"
      end

      def form_builder_receiver?
        @receiver == "form_builder"
      end

      def tag?
        !@tag.nil?
      end

      def preferred_for_tag?
        @tag&.preferred || false
      end

      def supported?
        @supported
      end

      def static_tag_name?
        !tag_name.nil?
      end

      def implicit_attribute?
        !implicit_attribute.nil?
      end

      def call_name_detect?
        @tag&.call_name_detect? || false
      end

      def receiver_call_detect?
        @tag&.receiver_call_detect? || false
      end

      def html_output?
        @output == "html"
      end

      def text_output?
        @output == "text"
      end

      def url_output?
        @output == "url"
      end

      def boolean_output?
        @output == "boolean"
      end

      def void_output?
        @output == "void"
      end

      def content?
        !@content.nil?
      end

      def generic_transform?
        @transform_style == "generic"
      end

      def custom_transform?
        @transform_style == "custom"
      end
    end

    class PrintfMessageTemplate
      MAX_STRING_SIZE = 128

      # Estimated sizes for different format specifiers
      ESTIMATED_SIZES = {
        "%s" => MAX_STRING_SIZE, # Strings are truncated
        "%d" => 11,  # INT_MAX is 10 digits + sign
        "%u" => 10,  # UINT_MAX fits in 10 digits
        "%zu" => 20,  # Large enough for size_t
        "%llu" => 20, # Large enough for long long unsigned
        "%ld" => 20, # Large enough for long int
        "%f" => 32,  # Floating point with precision
        "%lf" => 32, # Long double
      }.freeze

      def self.estimate_buffer_size(template)
        base_length = template.length
        total_size = base_length

        format_specifiers = template.scan(/%(?:zu|llu|lf|ld|[sdulf])/)

        format_specifiers.each_with_index do |specifier, _i|
          estimated_size = ESTIMATED_SIZES[specifier] || 16 # Default extra buffer
          total_size += estimated_size
        end

        total_size += 1 # Null terminator
        total_size
      end
    end

    def self.heading_for(file, template_file)
      case File.extname(file)
      when ".rb", ".rbs"
        <<~HEADING
          # frozen_string_literal: true
          # typed: true

          # NOTE: This file is generated by the templates/template.rb script and should not be
          # modified manually. See #{template_file}

        HEADING
      else
        <<~HEADING
          // NOTE: This file is generated by the templates/template.rb script and should not
          // be modified manually. See #{template_file}

        HEADING
      end
    end

    def self.check_gitignore(name)
      file = Pathname.new(name)
      file = file.absolute? ? file.relative_path_from(File.expand_path("../", __dir__)).to_s : file.to_s
      return if gitignore_lines.include?(file)

      puts "[WARNING]: make sure to add `#{file}` to the `.gitignore`"
      puts
    end

    def self.render(template_file)
      template_file_display = template_file.delete_prefix("#{File.expand_path("../", __dir__)}/")

      name = Pathname.new(template_file)
      name = if name.absolute?
               template_file.gsub(
                 "#{__dir__}/",
                 __dir__.delete_suffix("templates").to_s
               )
             else
               name.to_s.delete_prefix("templates/")
             end

      name = name.delete_suffix(".erb")

      destination = if Pathname.new(name).absolute?
                      Pathname.new(name)
                    else
                      Pathname.new(
                        File.expand_path("../#{name}", __dir__)
                      )
                    end

      template_file = Pathname.new(template_file)
      template_path = if template_file.absolute?
                        template_file
                      else
                        Pathname(
                          File.expand_path("../#{template_file}", __dir__)
                        )
                      end

      rendered_template = read_template(template_path.to_s).result_with_hash(
        { nodes: nodes, errors: errors, warnings: warnings, parser_warnings: warnings.select { |warning| warning.for?(:c) }, union_kinds: union_kinds, helpers: helpers, prism_nodes: prism_nodes, prism_flags: prism_flags, state_predicates: state_predicates, state_kinds: state_kinds, state_transforms: state_transforms, state_operators: state_operators, slots_components: slots_components, foreign_content_elements: foreign_content_elements, html_elements: html_elements, global_attributes: global_attributes, aria_attributes: aria_attributes, element_attributes: element_attributes, svg: svg, mathml: mathml, boolean_attributes: boolean_attributes, event_handler_attributes: event_handler_attributes, action_view_boolean_attributes: action_view_boolean_attributes, whitespace_preserving_elements: whitespace_preserving_elements, parser_options: parser_options, inline_elements: inline_elements, metadata_elements: metadata_elements, trusted_hosts: trusted_hosts, trusted_domains: trusted_domains }
      )
      content = heading_for(name, template_file_display) + rendered_template

      check_gitignore(name)

      if File.exist?(destination)
        existing_content = File.read(destination, encoding: Encoding::UTF_8)

        if existing_content == content
          puts "[unchanged] #{destination}"
          return
        end
      end

      puts "Rendering #{template_file_display} → #{destination}"

      FileUtils.mkdir_p(File.dirname(destination))
      File.write(destination, content)
    rescue SyntaxError => e
      puts
      puts "Error while rendering #{template_file}:"
      puts e
      puts
    end

    def self.read_template(path)
      content = File.read(path, encoding: Encoding::UTF_8)

      ERB.new(content, trim_mode: "-").tap do |erb|
        erb.filename = path
      end
    end

    def self.gitignore_lines
      @gitignore_lines ||= File.readlines(".gitignore").map(&:chomp)
    rescue Errno::ENOENT
      puts "[Herb Templates] Couldn't find .gitignore"
      []
    end

    class ParserOptionField
      attr_reader :name, :type, :default, :description, :c_name, :nullable, :null_sentinel, :ruby_unit, :default_ms, :count_name,
                  :validator

      def initialize(config)
        @name = config.fetch("name")
        @type = config.fetch("type")
        @default = config["default"]
        @default_ms = config["default_ms"]
        @description = config.fetch("description", "")
        @c_name = config.fetch("c_name", @name)
        @count_name = config["count_name"]
        @const_name = config["const_name"]
        @nullable = config.fetch("nullable", false)
        @null_sentinel = config["null_sentinel"]
        @ruby_unit = config["ruby_unit"]
        @only = config["only"]
        @skip = config.fetch("skip", [])
        @lex = config.fetch("lex", false)
        @validator = config["validator"]
      end

      def for?(language)
        return @only.include?(language.to_s) if @only

        !@skip.include?(language.to_s)
      end

      def c_extractable?
        for?(:c) && !string_array?
      end

      def lex?
        @lex
      end

      def boolean?
        @type == "boolean"
      end

      def string_array?
        @type == "string_array"
      end

      def string?
        @type == "string"
      end

      def uint64?
        @type == "uint64"
      end

      def pointer?
        ["pointer_uint32", "pointer_array"].include?(@type)
      end

      def nullable?
        @nullable
      end

      def snake_case
        @name
      end

      def camel_case
        @name.split("_").map.with_index { |word, index| index.zero? ? word : word.capitalize }.join
      end

      def pascal_case
        @name.split("_").map(&:capitalize).join
      end

      def upper_snake
        (@const_name || @name).upcase
      end

      def java_getter
        prefix = boolean? ? "is" : "get"

        "#{prefix}#{pascal_case}"
      end

      def java_jni_signature
        return "()Z" if boolean?
        return "()Ljava/lang/String;" if string?
        return "()Ljava/lang/Integer;" if nullable?

        "()I"
      end

      def ruby_constant?
        !string_array? && !string?
      end

      def ruby_default
        return "[]" if string_array?
        return @default.nil? ? "nil" : @default.inspect if string?
        return "nil" if nullable? && @default.nil?

        if @ruby_unit == "seconds" && @default_ms
          seconds = @default_ms.to_f / 1000

          return seconds == seconds.to_i ? seconds.to_i : seconds
        end

        @default
      end

      def ruby_default_type
        return ruby_type unless nullable?

        ruby_type.delete_suffix("?")
      end

      def c_default
        return @null_sentinel if nullable? && @default.nil?
        return @default_ms if @default_ms

        @default
      end

      def js_default
        return "[]" if string_array?
        return @default.nil? ? "null" : @default.inspect if string?
        return "null" if nullable? && @default.nil?

        @default_ms || @default
      end

      def java_default
        return @default.nil? ? "null" : @default.inspect if string?
        return "null" if nullable? && @default.nil?

        @default_ms || @default
      end

      def rust_default
        return "None" if string_array?
        return @default.nil? ? "None" : "Some(#{@default.inspect}.to_string())" if string?
        return "None" if nullable? && @default.nil?

        value = @default_ms || @default

        nullable? ? "Some(#{value})" : value
      end

      def c_type
        return "bool" if boolean?
        return "uint64_t" if uint64?
        return "hb_array_T*" if @type == "pointer_array"
        return "uint32_t*" if pointer?
        return "const hb_string_T*" if string_array?

        "uint32_t"
      end

      def ruby_type
        return "bool" if boolean?
        return "Array[String]" if string_array?
        return "String?" if string?
        return "Numeric" if @ruby_unit == "seconds"

        nullable? ? "Integer?" : "Integer"
      end

      def typescript_type
        return "boolean" if boolean?
        return "string[]" if string_array?
        return "string | null" if string?

        nullable? ? "number | null" : "number"
      end

      def java_type
        return "boolean" if boolean?
        return "String" if string?

        nullable? ? "Integer" : "int"
      end

      def rust_type
        return "bool" if boolean?
        return "Option<Vec<String>>" if string_array?
        return "Option<String>" if string?

        nullable? ? "Option<u32>" : "u32"
      end
    end

    class ParserOptionsConfig
      attr_reader :fields, :internal_fields

      def initialize(config)
        @fields = (config.fetch("fields", []) || []).map { |f| ParserOptionField.new(f) }
        @internal_fields = (config.fetch("internal_fields", []) || []).map { |f| ParserOptionField.new(f) }
      end

      def fields_for(language)
        @fields.select { |field| field.for?(language) }
      end

      def extractable_fields_for(language)
        fields_for(language).select(&:c_extractable?)
      end

      def lex_fields_for(language)
        fields_for(language).select(&:lex?)
      end

      def parse_fields_for(language)
        fields_for(language).reject(&:lex?)
      end

      def all_c_fields
        fields_for(:c) + @internal_fields
      end
    end

    def self.parser_options
      config_data = config["parser_options"]

      return nil unless config_data

      ParserOptionsConfig.new(config_data)
    end

    def self.nodes
      (config.dig("nodes", "types") || []).map { |node| NodeType.new(node) }
    end

    def self.union_kinds
      union_kinds_set = Set.new

      nodes.each do |node|
        node.fields.each do |field|
          if field.respond_to?(:union_kind) && field.union_kind
            union_kinds_set.add(field.union_kind.sort)
          end
        end
      end

      union_kinds_set.to_a.sort
    end

    def self.errors
      (config.dig("errors", "types") || []).map { |node| ErrorType.new(node) }
    end

    def self.warnings
      (config.dig("warnings", "types") || []).map { |warning| WarningType.new(warning) }
    end

    def self.helpers
      Dir.glob("config/action_view_helpers/**/*.yml").map do |file|
        HelperType.new(YAML.load_file(file))
      end
    end

    def self.state_predicates
      config = YAML.load_file("config/state/predicates.yml")

      (config["predicates"] || []).map { |predicate| StatePredicate.new(predicate) }
    end

    def self.state_kinds
      config = YAML.load_file("config/state/kind.yml")

      (config["kinds"] || []).map { |kind| StateKind.new(kind) }
    end

    def self.state_transforms
      config = YAML.load_file("config/state/transforms.yml")

      (config["transforms"] || []).map { |transform| StateTransform.new(transform) }
    end

    def self.state_operators
      config = YAML.load_file("config/state/operators.yml")

      (config["comparisons"] || []).map { |operator| StateOperator.new(operator) }
    end

    def self.html_elements
      elements = YAML.load_file("config/html_elements.yml")["elements"].map { |element| HTMLElement.new(element) }
      references = elements.flat_map(&:content_models) + elements.filter_map(&:optional_end_tag)
      unknown = references.flat_map(&:element_names).uniq - elements.map(&:name)

      raise "Unknown names in the content or the optional end tags of HTML elements: #{unknown.inspect}" if unknown.any?

      elements
    end

    def self.boolean_attributes
      [*global_attributes, *element_attributes.values.flatten].select(&:presence?).map(&:name).uniq.sort
    end

    def self.action_view_boolean_attributes
      attributes = YAML.load_file("config/action_view_boolean_attributes.yml")["boolean_attributes"]

      attributes.reject { |attribute| attribute["since"] }.map { |attribute| attribute["name"] }
    end

    def self.html_attributes
      @html_attributes ||= YAML.load_file("config/html_attributes.yml")
    end

    def self.global_attributes
      build_html_attributes(html_attributes["global_attributes"])
    end

    def self.event_handler_attributes
      html_attributes["event_handler_attributes"]
    end

    def self.aria_attributes
      build_html_attributes(html_attributes["aria_attributes"])
    end

    def self.element_attributes
      html_attributes["element_attributes"].transform_values { |attributes| build_html_attributes(attributes) }
    end

    def self.svg
      @svg ||= ForeignVocabulary.new(YAML.load_file("config/svg.yml"), html_attributes["value_types"])
    end

    def self.mathml
      @mathml ||= ForeignVocabulary.new(YAML.load_file("config/mathml.yml"), html_attributes["value_types"])
    end

    def self.build_html_attributes(attributes)
      value_types = html_attributes["value_types"]

      attributes.map { |attribute| HTMLAttribute.new(attribute, value_types) }
    end

    def self.whitespace_preserving_elements
      raw_text = foreign_content_elements.select(&:raw_text?).map(&:name)
      flagged = html_elements.select(&:whitespace_preserving?).map(&:name)

      (raw_text + flagged).sort
    end

    def self.inline_elements
      html_elements.select(&:inline?).map(&:name).sort
    end

    def self.metadata_elements
      html_elements.select { |element| element.categories.include?("metadata") }.map(&:name).sort
    end

    def self.foreign_content_elements
      config = YAML.load_file("config/html_elements.yml")

      (config["foreign_content_elements"] || []).map { |element| ForeignContentElement.new(element) }
    end

    def self.slots_components
      config = YAML.load_file("config/slots/components.yml", aliases: true)

      (config["components"] || []).map { |component| SlotsComponent.new(component) }
    end

    def self.trusted_hosts
      YAML.load_file("config/dev/trusted_hosts.yml")["hosts"]
    end

    def self.trusted_domains
      YAML.load_file("config/dev/trusted_hosts.yml")["domains"]
    end

    def self.config
      YAML.load_file("config.yml")
    end

    def self.prism_config_path
      require_relative "../lib/herb/bootstrap"

      vendored = File.join(Herb::Bootstrap::PRISM_VENDOR_DIR, "config.yml")

      return vendored if File.exist?(vendored)

      File.join(Herb::Bootstrap.find_prism_gem_path, "config.yml")
    end

    def self.prism_config
      @prism_config ||= YAML.load_file(prism_config_path)
    end

    def self.prism_nodes
      (prism_config["nodes"] || []).each_with_index.map do |node, index|
        fields = (node["fields"] || []).map { |field| PrismConfigField.new(field["name"], field["type"]) }

        PrismConfigNode.new(node["name"], index + 1, fields, node["flags"])
      end
    end

    def self.prism_flags
      (prism_config["flags"] || []).to_h do |group|
        [group["name"], (group["values"] || []).map { |value| value["name"] }]
      end
    end
  end
end
