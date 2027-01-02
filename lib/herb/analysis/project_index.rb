# frozen_string_literal: true

require "pathname"

require_relative "partial_index"
require_relative "partial_resolution"
require_relative "render_graph/builder"

module Herb
  module Analysis
    class ProjectIndex
      attr_reader :project_path #: Pathname
      attr_reader :partials #: PartialIndex?
      attr_reader :graph #: RenderGraph?

      #: (String | Pathname) -> void
      def initialize(project_path)
        @project_path = Pathname.new(project_path)
        @partials = nil
        @graph = nil
        @builder = nil
      end

      #: () -> void
      def index_all
        index_partials
        index_call_sites
      end

      #: () -> void
      def index_partials
        @partials = PartialIndex.build(@project_path)
        @builder = nil
      end

      #: () -> void
      def index_call_sites
        partials = @partials

        graph_builder = builder

        return @graph = nil unless partials && graph_builder

        @graph = graph_builder.build(partials.templates)
      end

      #: () -> Array[Pathname]?
      def view_roots
        @partials&.view_roots
      end

      #: (String, ?String?) -> bool
      def handle_change(path, source = nil)
        file = template_file_for(path)

        return false unless file

        declaration_changed = update_partial(file)
        calls_changed = update_call_sites(file, source)

        declaration_changed || calls_changed
      end

      #: (String) -> bool
      def remove(path)
        file = template_file_for(path)

        return false unless file

        stopped_calling = remove_call_sites(file)
        removed_partial = remove_partial(file)

        removed_partial || stopped_calling
      end

      private

      #: () -> RenderGraph::Builder?
      def builder
        partials = @partials

        return nil unless partials

        @builder ||= RenderGraph::Builder.new(partials)
      end

      #: (String) -> String?
      def template_file_for(path)
        return nil unless PartialResolution.template_path?(path)

        File.expand_path(path, @project_path.to_s)
      end

      #: (String) -> bool
      def update_partial(file)
        partials = @partials

        return false unless partials && PartialResolution.partial_path?(file)

        !partials.update(file).nil?
      end

      #: (String) -> bool
      def remove_partial(file)
        partials = @partials

        return false unless partials && PartialResolution.partial_path?(file)

        !partials.remove(file).nil?
      end

      #: (String, String?) -> bool
      def update_call_sites(file, source)
        graph = @graph
        graph_builder = builder

        return false unless graph && graph_builder

        contents = source || read(file)

        return false unless contents

        added = !graph.template?(file)
        sites = {} #: Hash[String, Array[RenderGraph::PartialCallSite]]
        collected = graph_builder.collect_call_sites(file, contents, sites)

        calls_changed = graph.replace_render_calls_from(file, sites, collected.unresolved)
        document_root_changed = collected.document_root ? graph.add_document_root(file) : graph.remove_document_root(file)
        roots_changed = graph.set_roots(file, collected.roots)

        yields_changed = graph.set_layout_yields(file, collected.yields.map { |site| site.call_site(file) })
        layouts_changed = added && assign_layouts(graph, graph_builder)

        calls_changed || document_root_changed || roots_changed || yields_changed || layouts_changed
      end

      #: (RenderGraph, RenderGraph::Builder) -> bool
      def assign_layouts(graph, graph_builder)
        graph.assign_layouts(graph_builder.layouts_by_file(graph.templates))
      end

      #: (String) -> bool
      def remove_call_sites(file)
        graph = @graph
        graph_builder = builder

        return false unless graph && graph_builder

        roots_removed = graph.remove_roots(file)
        stopped_calling = graph.replace_calls_from(file, {})
        calls_removed = graph.remove_calls_to(file)

        graph.set_layout_yields(file, [])

        assign_layouts(graph, graph_builder) || calls_removed || stopped_calling || roots_removed
      end

      #: (String) -> String?
      def read(path)
        File.read(path)
      rescue StandardError
        nil
      end
    end
  end
end
