# frozen_string_literal: true

require_relative "../partial_resolution"
require_relative "../render_graph"
require_relative "detached_block"

module Herb
  module Analysis
    class RenderGraph
      class Builder
        RENDER_MARKER = "render" #: String
        YIELD_MARKER = "yield" #: String
        DOCUMENT_ROOT_TAG = "html" #: String
        OUTPUT_TAGS = ["<%=", "<%=="].freeze #: Array[String]
        ANCESTOR_CONTEXT_ATTRIBUTES = ["class", "encoding"].freeze #: Array[String]

        PARSER_OPTIONS = { render_nodes: true, prism_nodes: true, action_view_helpers: true }.freeze #: Hash[Symbol, bool]

        ScannedTemplate = Data.define(:sites, :yields, :document_root, :roots)
        YieldSite = Data.define(:placement, :location)
        RenderSite = Data.define(:node, :placement)
        CollectedCallSites = Data.define(:unresolved, :yields, :document_root, :roots)
        StackEntry = Data.define(:tag_name, :attributes)

        class YieldSite
          #: (String) -> PartialCallSite
          def call_site(layout)
            PartialCallSite.new(
              caller: layout,
              locals: [],
              ancestors: placement.ancestors,
              ancestor_attributes: placement.ancestor_attributes,
              opaque_at: placement.opaque_at,
              detached: placement.detached,
              via: "layout",
              location: location
            )
          end
        end

        class ScanState
          attr_reader :sites #: Array[RenderSite]
          attr_reader :yields #: Array[YieldSite]
          attr_reader :tags #: Array[String]
          attr_reader :conditional_tags #: Array[String]
          attr_reader :renders #: Array[String]

          attr_accessor :stack #: Array[StackEntry]
          attr_accessor :opaque_at #: Integer?
          attr_accessor :detached #: bool
          attr_accessor :document_root #: bool
          attr_accessor :conditional_depth #: Integer
          attr_accessor :roots_resolved #: bool

          #: () -> void
          def initialize
            @sites = [] #: Array[RenderSite]
            @yields = [] #: Array[YieldSite]
            @stack = [] #: Array[StackEntry]
            @tags = [] #: Array[String]
            @conditional_tags = [] #: Array[String]
            @renders = [] #: Array[String]
            @document_root = false
            @conditional_depth = 0
            @roots_resolved = true
            @opaque_at = nil
            @detached = false
          end

          #: () -> bool
          def at_root?
            stack.empty? && !detached
          end

          #: () -> void
          def mark_opaque
            @roots_resolved = false if at_root?
            @opaque_at = stack.size
          end

          #: () -> Placement
          def placement
            attributes = stack.map(&:attributes)

            Placement.new(
              ancestors: stack.map(&:tag_name),
              ancestor_attributes: attributes.any? { |attribute| attribute.any? } ? attributes : nil,
              opaque_at: opaque_at,
              detached: detached
            )
          end
        end

        NOTHING_COLLECTED = CollectedCallSites.new(
          unresolved: 0,
          yields: [],
          document_root: false,
          roots: NO_ROOTS
        ) #: CollectedCallSites

        #: (PartialIndex, ?resolve_layouts: bool) -> void
        def initialize(partials, resolve_layouts: true)
          @partials = partials
          @resolve_layouts = resolve_layouts
        end

        #: (String, String, Hash[String, Array[PartialCallSite]]) -> CollectedCallSites
        def collect_call_sites(file, source, call_sites)
          renders_nothing = !source.include?(RENDER_MARKER) && !source.include?(YIELD_MARKER)

          return NOTHING_COLLECTED if renders_nothing && !PartialResolution.partial_path?(file)

          scanned = scan_template(parse(source))
          unresolved = 0

          scanned.sites.each do |site|
            name = partial_name_rendered_by(site.node)

            if name.nil?
              unresolved += 1
              next
            end

            declaration = @partials.lookup(name, file)

            if declaration.nil?
              unresolved += 1
              next
            end

            call_sites[declaration.file] ||= []
            call_sites[declaration.file] << PartialCallSite.new(
              caller: file,
              locals: locals_passed_by(site.node),
              ancestors: site.placement.ancestors,
              ancestor_attributes: site.placement.ancestor_attributes,
              opaque_at: site.placement.opaque_at,
              detached: site.placement.detached,
              via: "render",
              location: call_site_location(site.node)
            )
          end

          root_renders = [] #: Array[String]
          roots_resolved = scanned.roots.resolved

          scanned.roots.renders.each do |name|
            target = @partials.lookup(name, file)

            if target
              root_renders << target.file
            else
              roots_resolved = false
            end
          end

          CollectedCallSites.new(
            unresolved: unresolved,
            yields: scanned.yields,
            document_root: scanned.document_root,
            roots: TemplateRoots.new(
              tags: scanned.roots.tags,
              conditional_tags: scanned.roots.conditional_tags,
              renders: root_renders,
              resolved: roots_resolved
            )
          )
        end

        #: (Array[String]) -> RenderGraph
        def build(templates)
          call_sites = {} #: Hash[String, Array[PartialCallSite]]
          roots = {} #: Hash[String, TemplateRoots]
          document_roots = Set.new #: Set[String]
          unresolved_renders = {} #: Hash[String, Integer]
          skipped = Set.new #: Set[String]
          layout_yields = {} #: Hash[String, Array[YieldSite]]
          scanned = [] #: Array[String]

          templates.each do |file|
            source = read(file)

            if source.nil?
              skipped.add(file)
              next
            end

            collected = collect_call_sites(file, source, call_sites)

            unresolved_renders[file] = collected.unresolved if collected.unresolved.positive?
            document_roots.add(file) if collected.document_root
            layout_yields[file] = collected.yields if collected.yields.any?
            roots[file] = collected.roots
            scanned << file
          end

          add_layout_call_sites(scanned, layout_yields, call_sites) if @resolve_layouts

          RenderGraph.new(call_sites, roots, document_roots, unresolved_renders, skipped)
        end

        #: (String, Array[String]) -> Array[String]
        def files_using_layout(layout, files)
          return [] unless @resolve_layouts && layout_file?(layout)

          layouts_by_file(files).select { |_, assigned| assigned == layout }.keys
        end

        private

        #: (Array[String], Hash[String, Array[YieldSite]], Hash[String, Array[PartialCallSite]]) -> void
        def add_layout_call_sites(files, layout_yields, call_sites)
          layouts_by_file(files).each do |file, layout|
            (layout_yields[layout] || []).each do |site|
              (call_sites[file] ||= []) << site.call_site(layout)
            end
          end
        end

        #: (Array[String]) -> Hash[String, String]
        def layouts_by_file(files)
          layouts = files.select { |file| layout_file?(file) }.group_by { |file| template_name(file) }
          assigned = {} #: Hash[String, String]

          files.each do |file|
            layout = layout_for(file, layouts)
            assigned[file] = layout if layout
          end

          assigned
        end

        #: (String, Hash[String?, Array[String]]) -> String?
        def layout_for(file, layouts)
          view_roots = @partials.view_roots

          PartialResolution.layout_candidates_for_roots(file, view_roots).each do |candidate|
            compatible = (layouts[candidate] || []).select { |layout| PartialResolution.format_compatible?(layout, file) }
            layout = compatible.min_by { |candidate_layout| [PartialResolution.candidate_rank(candidate_layout, file, view_roots), candidate_layout] }

            return layout if layout && layout != file
          end

          nil
        end

        #: (String) -> bool
        def layout_file?(file)
          template_name(file)&.start_with?("#{PartialResolution::LAYOUTS_DIRECTORY}/") || false
        end

        #: (String) -> String?
        def template_name(file)
          PartialResolution.template_name_for_roots(file, @partials.view_roots)
        end

        #: (String) -> Herb::AST::DocumentNode
        def parse(source)
          ::Herb.parse(source, **PARSER_OPTIONS).value
        end

        #: (String) -> String?
        def read(path)
          File.read(path)
        rescue StandardError
          nil
        end

        #: (Herb::AST::Node) -> ScannedTemplate
        def scan_template(root)
          state = ScanState.new

          walk(root, state)

          ScannedTemplate.new(
            sites: state.sites,
            yields: state.yields,
            document_root: state.document_root,
            roots: TemplateRoots.new(
              tags: state.tags,
              conditional_tags: state.conditional_tags,
              renders: state.renders,
              resolved: state.roots_resolved
            )
          )
        end

        #: (Herb::AST::Node, ScanState) -> void
        def walk(current, state)
          if current.is_a?(AST::ERBBlockNode) && DetachedBlock.match?(current, output: output_node?(current))
            within_detached_block(state) { walk_children(current, state) }
          elsif current.is_a?(AST::ERBRenderNode) && !output_node?(current)
            within_detached_block(state) { walk_node(current, state) }
          else
            walk_node(current, state)
          end
        end

        #: (Herb::AST::Node, ScanState) -> void
        def walk_node(current, state)
          element = current.is_a?(AST::HTMLElementNode) ? current : nil
          tag_name = element&.tag_name&.value
          conditional = conditional_node?(current)

          state.conditional_depth += 1 if conditional

          collect_root(current, tag_name, state) if state.at_root? && state.opaque_at.nil?

          state.document_root = true if tag_name == DOCUMENT_ROOT_TAG && !state.detached

          state.sites << RenderSite.new(node: current, placement: state.placement) if current.is_a?(AST::ERBRenderNode)
          state.yields << YieldSite.new(placement: state.placement, location: call_site_location(current)) if bare_yield?(current)

          outer_opaque_at = state.opaque_at
          unknown = unknown_wrapper?(current)

          state.mark_opaque if unknown
          state.stack << StackEntry.new(tag_name: tag_name, attributes: static_ancestor_attributes(element)) if tag_name

          walk_children(current, state)

          state.stack.pop if tag_name
          state.opaque_at = outer_opaque_at if unknown || element || current.is_a?(AST::HTMLConditionalOpenTagNode)
          state.conditional_depth -= 1 if conditional
        end

        #: (Herb::AST::Node, ScanState) -> void
        def walk_children(current, state)
          children = current.child_nodes
          own_open_tag = current.is_a?(AST::HTMLElementNode) ? current.open_tag : nil

          children.each_with_index do |child, index|
            next unless child

            stray_open_tag = child.is_a?(AST::HTMLOpenTagNode) && !child.equal?(own_open_tag)

            state.mark_opaque if stray_open_tag || opens_dynamic_tag?(child, children[index + 1])

            walk(child, state)
          end
        end

        #: (ScanState) { () -> void } -> void
        def within_detached_block(state)
          outer = [state.stack, state.opaque_at, state.detached]

          state.stack = []
          state.opaque_at = nil
          state.detached = true

          yield

          state.stack, state.opaque_at, state.detached = outer
        end

        #: (Herb::AST::Node) -> bool
        def unknown_wrapper?(node)
          case node
          when AST::HTMLConditionalElementNode then true
          when AST::HTMLElementNode then node.tag_name.nil?
          when AST::ERBRenderNode then block_contents?(node)
          when AST::ERBBlockNode then output_node?(node)
          else false
          end
        end

        #: (Herb::AST::ERBRenderNode) -> bool
        def block_contents?(node)
          node.body.any? || !node.rescue_clause.nil? || !node.else_clause.nil? || !node.ensure_clause.nil?
        end

        #: (Herb::AST::Node, Herb::AST::Node?) -> bool
        def opens_dynamic_tag?(node, following)
          node.is_a?(AST::HTMLTextNode) && node.content.to_s.end_with?("<") && output_node?(following)
        end

        #: (untyped) -> bool
        def output_node?(node)
          node.respond_to?(:tag_opening) && OUTPUT_TAGS.include?(node.tag_opening&.value)
        end

        #: (Herb::AST::Node, String?, ScanState) -> void
        def collect_root(current, tag_name, state)
          if tag_name
            bucket = state.conditional_depth.positive? ? state.conditional_tags : state.tags
            bucket << tag_name
          elsif current.is_a?(AST::ERBRenderNode)
            rendered = partial_name_rendered_by(current)

            if rendered
              state.renders << rendered
            else
              state.roots_resolved = false
            end
          end
        end

        #: (Herb::AST::Node) -> bool
        def bare_yield?(node)
          node.is_a?(AST::ERBYieldNode) && node.content&.value&.strip == YIELD_MARKER
        end

        #: (Herb::AST::Node) -> bool
        def conditional_node?(node)
          node.is_a?(AST::ERBIfNode) || node.is_a?(AST::ERBUnlessNode) || node.is_a?(AST::ERBCaseNode)
        end

        #: (Herb::AST::HTMLElementNode?) -> Hash[String, String]
        def static_ancestor_attributes(element)
          return {} unless element

          open_tag = element.open_tag

          return {} unless open_tag.is_a?(AST::HTMLOpenTagNode)

          attributes = {} #: Hash[String, String]

          open_tag.children.each do |child|
            next unless child.is_a?(AST::HTMLAttributeNode)

            name = attribute_name(child)

            next unless name && ANCESTOR_CONTEXT_ATTRIBUTES.include?(name)

            attributes[name] = static_attribute_value(child)
          end

          attributes
        end

        #: (Herb::AST::HTMLAttributeNode) -> String?
        def attribute_name(attribute)
          children = attribute.name&.children

          return nil unless children

          literal_content(children)
        end

        #: (Herb::AST::HTMLAttributeNode) -> String
        def static_attribute_value(attribute)
          value = attribute.value

          return "" unless value

          literal_content(value.children) || ""
        end

        #: (Array[Herb::AST::Node]) -> String?
        def literal_content(children)
          parts = [] #: Array[String]

          children.each do |child|
            return nil unless child.is_a?(AST::LiteralNode)

            parts << (child.content || "")
          end

          parts.join
        end

        #: (Herb::AST::ERBRenderNode) -> String?
        def partial_name_rendered_by(node)
          return nil unless node.static_partial? && literal?(node.keywords&.partial)

          node.partial_path
        end

        #: (Herb::Token?) -> bool
        def literal?(token)
          return false unless token

          start = token.location.start
          stop = token.location.end

          return !token.value.include?("\n") unless start.line == stop.line

          stop.column - start.column > token.value.length
        end

        #: (Herb::AST::ERBRenderNode) -> Array[String]
        def locals_passed_by(node)
          node.local_names.compact
        end

        #: (Herb::AST::Node) -> CallSiteLocation?
        def call_site_location(node)
          start = node.location&.start

          return nil unless start

          CallSiteLocation.new(line: start.line, column: start.column)
        end
      end
    end
  end
end
