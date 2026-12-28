# frozen_string_literal: true

module Herb
  # Turns a Prism node the parser serialized into a node of the `prism` gem the application loaded.
  #
  # The parser links its own copy of Prism and serializes each node with it. `Prism.load` only
  # reads a serialization written by the exact same Prism release, so an application with a
  # different `prism` gem in its bundle cannot read it. For that case the native extension also
  # hands over the buffer and options it gave Prism, plus the node's id, type and byte range.
  # Parsing the same buffer with the same options again gives the same tree, and the node is
  # picked out of it. The tree is loaded against the template, so locations and slices match the
  # nodes `Prism.load` returns:
  #
  #   1. by `node_id`, when both Prisms share an AST version, since Prism promises identical
  #      node ids for identical source and options within one AST version
  #   2. by byte range and node type otherwise
  #
  # The parser removes the bodies of the conditionals it creates for postfix `if`, postfix `unless`
  # and ternaries, so their bodies are removed from the re-parsed tree as well.
  #
  # When neither finds the node, `load` raises `VersionMismatchError` and names both versions.
  #
  # `load_result` returns the whole `Prism::ParseResult` for the program of a `DocumentNode`, the
  # same as `Prism.load`, so callers can read its comments. A tag's serialization only carries
  # the comments inside that tag, which a re-parse of the whole buffer cannot reproduce, so
  # `load_result` raises `ArgumentError` for those and `load` stays the method for tag nodes.
  #
  module PrismNodes
    class VersionMismatchError < StandardError; end

    Index = Data.define(
      :by_id,   #: Hash[Integer, untyped]
      :by_range #: Hash[[Integer, Integer], Array[untyped]]
    )

    Reference = Data.define(
      :node_id,      #: Integer
      :type,         #: Symbol
      :start_offset, #: Integer
      :length,       #: Integer
      :source        #: Hash[Symbol, untyped]
    )

    #: (String, String) -> untyped
    def self.load(source, blob)
      return Prism.load(source, blob).value if serialization_compatible?

      reparsed(source, blob) || raise(VersionMismatchError, mismatch_message)
    end

    #: (String, String) -> untyped
    def self.load_result(source, blob)
      require "prism"

      reference = reference_for(blob)

      raise ArgumentError, "load_result takes the prism_node of a DocumentNode, use load for #{reference.type}" if reference && reference.type != :program_node

      return Prism.load(source, blob) if serialization_compatible?

      (reference && result_for(source, reference.source)) || raise(VersionMismatchError, mismatch_message)
    end

    #: () -> bool
    def self.serialization_compatible?
      Herb.prism_version == Prism::VERSION
    end

    #: () -> bool
    def self.ast_compatible?
      Prism.const_defined?(:AST_VERSION) && Herb.prism_ast_version == Prism::AST_VERSION
    end

    #: (String, String) -> untyped
    def self.reparsed(template, blob)
      reference = reference_for(blob)
      return nil unless reference

      index = index_for(template, reference.source)
      return nil unless index

      found_by_id(index, reference) || index.by_range.fetch([reference.start_offset, reference.length], []).find { |node| node.type == reference.type }
    end

    #: (Index, Reference) -> untyped
    def self.found_by_id(index, reference)
      return nil unless ast_compatible?

      node = index.by_id[reference.node_id]

      node if node && node.type == reference.type && node.location.start_offset == reference.start_offset
    end

    #: (String) -> Reference?
    def self.reference_for(blob)
      source = blob.instance_variable_get(:@prism_source)
      return nil unless source

      Reference.new(
        node_id: blob.instance_variable_get(:@prism_node_id),
        type: blob.instance_variable_get(:@prism_node_type).delete_prefix("PM_").downcase.to_sym,
        start_offset: blob.instance_variable_get(:@prism_start_offset),
        length: blob.instance_variable_get(:@prism_length),
        source: source
      )
    end

    #: (String, Hash[Symbol, untyped]) -> Index?
    def self.index_for(template, source)
      source.fetch(:index) { source[:index] = build_index(template, source) }
    end

    #: (String, Hash[Symbol, untyped]) -> untyped
    def self.result_for(template, source)
      source.fetch(:result) do
        serialized = dump(source)
        next source[:result] = nil unless serialized

        result = Prism.load(template, serialized)
        result.source.replace_offsets(source[:line_offsets]) if result.source.respond_to?(:replace_offsets)

        source[:result] = result
      end
    end

    #: (String, Hash[Symbol, untyped]) -> Index?
    def self.build_index(template, source)
      result = result_for(template, source)
      return nil unless result

      index_nodes(result.value).tap do |index|
        remove_conditional_bodies(index, source.fetch(:conditionals_without_bodies, []))
      end
    end

    #: (Index, Array[[Integer, Integer]]) -> void
    def self.remove_conditional_bodies(index, ranges)
      conditional_types = [:if_node, :unless_node]

      ranges.each do |range|
        conditional = index.by_range.fetch(range, []).find { |node| conditional_types.include?(node.type) } #: untyped
        next unless conditional

        conditional.instance_variable_set(:@statements, nil)
        next unless conditional.type == :if_node

        else_clause = conditional.subsequent #: untyped
        else_clause.instance_variable_set(:@statements, nil) if else_clause&.type == :else_node
      end
    end

    #: (untyped) -> Index
    def self.index_nodes(root)
      by_id = {} #: Hash[Integer, untyped]
      by_range = Hash.new { |hash, key| hash[key] = [] } #: Hash[[Integer, Integer], Array[untyped]]
      queue = [root] #: Array[untyped]

      until queue.empty?
        node = queue.shift
        location = node.location

        by_id[node.node_id] = node
        by_range[[location.start_offset, location.length]] << node
        queue.concat(node.compact_child_nodes)
      end

      Index.new(by_id: by_id, by_range: by_range)
    end

    #: (Hash[Symbol, untyped]) -> String?
    def self.dump(source)
      options = { line: source[:start_line], partial_script: source[:partial_script] } #: Hash[Symbol, untyped]
      options[:version] = source[:version] if source[:version]
      options[:scopes] = [source[:locals]] if source[:locals]&.any?

      begin
        Prism.dump(source[:buffer], **options)
      rescue ArgumentError
        options.delete(:version)

        begin
          Prism.dump(source[:buffer], **options)
        rescue ArgumentError
          nil
        end
      end
    end

    #: () -> String
    def self.mismatch_message
      ast_version = Prism.const_defined?(:AST_VERSION) ? Prism::AST_VERSION : "unknown"

      "Herb serialized this Prism node with libprism #{Herb.prism_version} (AST version #{Herb.prism_ast_version}), " \
        "but the loaded prism gem is #{Prism::VERSION} (AST version #{ast_version}) and the node could not be found " \
        "by re-parsing its source. Use prism #{Herb.prism_version}, or another release with AST version #{Herb.prism_ast_version}."
    end

    private_class_method :reparsed, :found_by_id, :reference_for, :index_for, :result_for, :build_index, :remove_conditional_bodies, :index_nodes, :dump, :mismatch_message
  end
end
