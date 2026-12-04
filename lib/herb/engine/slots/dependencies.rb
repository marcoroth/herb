# frozen_string_literal: true
# typed: false

require_relative "../../../herb"
require_relative "../../engine"
require_relative "visitor"
require_relative "../../analysis/template_dependencies"
require_relative "dependencies/channel"

require "json"
require "monitor"

module Herb
  class Engine
    module Slots
      # Says which state each of a template's slots reads, and where that slot's next value can come
      # from:
      #
      #     Herb::Engine::Slots::Dependencies.new(project_path).slots_for("app/views/posts/index.html.erb")
      #     #=> { 0 => { state: ["@items"], mode: :structural },
      #           1 => { state: ["@items"], mode: :derived } }
      #
      # `Visitor` records a `node_path` for every slot and `TemplateDependencies` reports one for
      # every node a state reaches, so the two are joined on that path.
      #
      # A mode says who can produce the next value. `identity` is a slot whose expression is the
      # state itself, so a client writes it by copying what it was given. `structural` is a
      # conditional or a collection, which a client can only rebuild from markup the server parked.
      # `derived` is an expression that has to be evaluated, and evaluating it means running Ruby.
      #
      # A conditional is reported against its own condition rather than everything inside it. What
      # the branches read belongs to the slots in them, which carry their own state.
      #
      class Dependencies
        MAX_ENVELOPES = 512 #: Integer

        #: (String | Pathname, ?compile: ^(String, String) -> untyped) -> void
        def initialize(project_path, compile: nil)
          @compile = compile
          @project_path = Pathname.new(project_path).cleanpath
          @dependencies = Herb::Analysis::TemplateDependencies.new(project_path)
          @compiled = nil #: Hash[String, Hash[Symbol, untyped]]?
          @identifiers = {} #: Hash[String, String?]
          @templates = {} #: Hash[[String, Array[String]?], Hash[Symbol, untyped]]
          @across = {} #: Hash[String, Hash[String, Array[Hash[Symbol, untyped]]]]
          @envelopes = {} #: Hash[[String, Hash[String, String]], String]
          @empty_params = {} #: Hash[String, String]
          @empty_params.freeze
          @envelopes_mutex = Mutex.new #: Mutex
          @mutex = Monitor.new #: Monitor
        end

        #: (String) -> Hash[String, Array[Hash[Symbol, untyped]]]
        def across(entry_point)
          path = absolute(entry_point)

          @mutex.synchronize do
            with_ephemeral_caches { across_for(path) }
          end
        end

        #: (String, Array[String]) -> Array[Hash[Symbol, untyped]]
        def subtree_slots(entry_point, changed)
          reached = across(entry_point).filter_map { |name, slots| slots if changed.include?(name) }

          reached.flatten.select { |slot| slot[:mode] == :structural }.uniq { |slot| [slot[:file], slot[:index]] }
        end

        #: (String, ?params: Hash[String, String]) -> Hash[String, untyped]
        def payload(entry_point, params: {})
          path = absolute(entry_point)
          snapshot = snapshot_params(params)

          @mutex.synchronize do
            with_ephemeral_caches { payload_for(path, snapshot) }
          end
        end

        #: (String, ?params: Hash[String, String]) -> String
        def envelope(entry_point, params: {})
          path = absolute(entry_point)
          snapshot = snapshot_params(params)
          key = [path, snapshot].freeze

          cached = @envelopes_mutex.synchronize { @envelopes[key] }

          return cached if cached

          @mutex.synchronize do
            @envelopes_mutex.synchronize { @envelopes[key] } || begin
              built = with_ephemeral_caches do
                JSON.generate(payload_for(path, snapshot), script_safe: true).freeze
              end

              @envelopes_mutex.synchronize do
                @envelopes.shift if @envelopes.size >= MAX_ENVELOPES && !@envelopes.key?(key)
                @envelopes[key] = built
              end
            end
          end
        end

        #: (String, ?params: Hash[String, String]) -> String
        def dependencies_tag(entry_point, params: {})
          Channel.tag(envelope(entry_point, params: params))
        end

        #: (String, ?params: Hash[String, String]) -> void
        def deliver(entry_point, params: {})
          Channel.record(envelope(entry_point, params: params))

          nil
        end

        #: (String) -> Hash[Integer, Hash[Symbol, untyped]]
        def slots_for(file_path)
          path = absolute(file_path)

          @mutex.synchronize do
            with_ephemeral_caches { template(path)[:slots] }
          end
        end

        #: (String) -> String
        def version_for(file_path)
          path = absolute(file_path)

          @mutex.synchronize do
            with_ephemeral_caches { template(path)[:version] }
          end
        end

        #: () -> void
        def clear_cache!
          @mutex.synchronize do
            @dependencies.clear_cache!
            @compiled&.clear
            @identifiers.clear
            @templates.clear
            @across.clear

            @envelopes_mutex.synchronize do
              @envelopes.clear
            end
          end

          nil
        end

        #: (String | Pathname) -> void
        def invalidate(file_path)
          path = absolute(file_path)

          @mutex.synchronize do
            affected = @dependencies.invalidate(path)

            if affected.nil?
              @compiled&.delete(path)
              @identifiers.delete(path)
              @templates.delete_if { |key, _| key[0] == path }
              @across.clear

              @envelopes_mutex.synchronize do
                @envelopes.clear
              end
            else
              affected.each do |target|
                @compiled&.delete(target)
                @identifiers.delete(target)
                @across.delete(target)
              end

              @templates.delete_if { |key, _| affected.include?(key[0]) }

              @envelopes_mutex.synchronize do
                @envelopes.delete_if { |key, _| affected.include?(key[0]) }
              end
            end
          end

          nil
        end

        private

        #: [T] () { () -> T } -> T
        def with_ephemeral_caches(&)
          return yield if @compiled

          begin
            @compiled = {} #: Hash[String, Hash[Symbol, untyped]]
            @dependencies.with_parsed_ast_cache(&)
          ensure
            @compiled = nil
          end
        end

        #: (String) -> Hash[String, Array[Hash[Symbol, untyped]]]
        def across_for(path)
          @across[path] ||= begin
            index = {} #: Hash[String, Array[Hash[Symbol, untyped]]]

            state_names(@dependencies.analyze(path)).each do |name|
              flow = @dependencies.state_flow(path, name)

              next unless flow

              reached = reached_slots(flow)

              index[name] = reached.each(&:freeze).freeze if reached.any?
            end

            index.freeze
          end
        end

        #: (String, Hash[String, String]) -> Hash[String, untyped]
        def payload_for(path, params)
          reached = across_for(path)
          state = reached.transform_values { |slots|
            slots.select { |slot| slot[:mode] == :identity }.map { |slot| { "file" => identifier_for(slot[:file]), "version" => slot[:version], "index" => slot[:index] } }
          }

          {
            "state" => state,
            "params" => request_names(path, state.keys, params),
          }
        end

        #: (String) -> Hash[Symbol, untyped]
        def compile_template(path)
          return @compiled[path] if @compiled&.key?(path)

          source = File.read(path)
          visitor = visitor_for(source, path)
          document = if visitor.respond_to?(:slots)
                       visitor.document || ::Herb.parse(source, render_nodes: true, strict_locals: true, prism_nodes: true, track_whitespace: true).value
                     end

          @identifiers[path] = visitor.respond_to?(:slots) && visitor.respond_to?(:identifier) ? visitor.identifier : nil
          compiled = { visitor: visitor, document: document }
          @compiled[path] = compiled if @compiled

          compiled
        end

        #: (String, ?Array[String]?) -> Hash[Symbol, untyped]
        def template(path, names = nil)
          @templates[[path, names]] ||= build(path, names)
        end

        #: (String, Array[String]?) -> Hash[Symbol, untyped]
        def build(path, names)
          compiled = compile_template(path)
          visitor = compiled[:visitor]

          unless visitor.respond_to?(:slots)
            empty_slots = {} #: Hash[Integer, Hash[Symbol, untyped]]

            return { version: nil, identifier: nil, slots: empty_slots.freeze }.freeze
          end

          analysis = @dependencies.analyze(path)
          slots = visitor.slots
          wanted = names || state_names(analysis)
          reached = reached_paths(compiled[:document], wanted)
          settable = (analysis.instance_variables + analysis.locals_declared + (names || [])).to_set - analysis.constants.to_set
          index = {} #: Hash[Integer, Hash[Symbol, untyped]]

          slots.each do |slot|
            covered = [slot.node_path, *slot.merged_paths]
            state = reached.filter_map { |name, paths| name if covered.any? { |node_path| paths.key?(node_path) } }.sort.freeze
            expressions = reached.values.flat_map { |paths| covered.filter_map { |node_path| paths[node_path] } }.flatten.uniq

            index[slot.index] = { state: state, mode: mode_for(slot, state, expressions, settable) }.freeze
          end

          { version: visitor.version, identifier: visitor.identifier, slots: index.freeze }.freeze
        end

        #: (untyped, ?Array[Hash[Symbol, untyped]], ?per_item: bool) -> Array[Hash[Symbol, untyped]]
        def reached_slots(flow, reached = [], per_item: false)
          carried = flow.names.to_a.sort
          compiled = template(flow.file, carried)

          compiled[:slots].each do |index, info|
            next unless info[:state].intersect?(carried)

            reached << { file: flow.file, version: compiled[:version], index: index, mode: mode_within(info[:mode], per_item) }
          end

          flow.children.each { |child| reached_slots(child, reached, per_item: per_item || per_item?(flow, child)) }

          reached
        end

        #: (Symbol, bool) -> Symbol
        def mode_within(mode, per_item)
          per_item && mode == :identity ? :derived : mode
        end

        #: (untyped, untyped) -> bool
        def per_item?(parent, child)
          name = File.basename(child.file).delete_prefix("_").split(".").first

          @dependencies.analyze(parent.file).render_calls.any? { |call|
            next false unless call[:partial] && File.basename(call[:partial].to_s) == name

            blocks = call[:within] || [] #: Array[Hash[Symbol, untyped]]

            !!call[:collection] || blocks.any? { |enclosing| enclosing[:iterating] }
          }
        end

        #: (String, Array[String], Hash[String, String]) -> Hash[String, String]
        def request_names(entry_point, names, declared)
          analysis = @dependencies.analyze(absolute(entry_point))
          settable = (analysis.instance_variables + analysis.locals_declared).to_set
          counts = Hash.new(0) #: Hash[String, Integer]
          defaults = {} #: Hash[String, String]

          names.each { |name|
            counts[name.delete_prefix("@")] += 1 if settable.include?(name)
            request_name = name.delete_prefix("@")

            next unless settable.include?(name)
            next unless counts[request_name] == 1

            defaults[request_name] = name
          }

          defaults.reject { |_, name| declared.value?(name) }.merge(declared)
        end

        #: (String) -> String
        def identifier_for(path)
          full_path = absolute(path)
          compile_template(full_path) unless @identifiers.key?(full_path)

          @identifiers[full_path] || relative_to_project(path)
        end

        #: (String) -> String
        def relative_to_project(path)
          relative = Pathname.new(path).relative_path_from(@project_path).to_s

          relative.start_with?("..") ? path : relative
        rescue ArgumentError
          path
        end

        #: (Hash[String, String]) -> Hash[String, String]
        def snapshot_params(params)
          return @empty_params if params.empty?

          keys_frozen = params.transform_keys { |key| key.frozen? ? key : key.dup.freeze }

          keys_frozen.transform_values { |value| value.frozen? ? value : value.dup.freeze }.freeze
        end

        #: (String | Pathname) -> String
        def absolute(file_path)
          pathname = Pathname.new(file_path)
          path = (pathname.absolute? ? pathname : @project_path.join(pathname)).cleanpath.to_s

          path.frozen? ? path : path.dup.freeze
        end

        #: (String, String) -> untyped
        def visitor_for(source, path)
          return @compile.call(source, path) if @compile

          visitor = Herb::Engine::Slots::Visitor.new(mark: false)

          Herb::Engine.new(source, visitors: [visitor], filename: path, project_path: @project_path.to_s)

          visitor
        end

        #: (untyped, Array[String]) -> Hash[String, Hash[Array[Integer], Array[String?]]]
        def reached_paths(ast, names)
          reached = {} #: Hash[String, Hash[Array[Integer], Array[String?]]]

          names.each do |name|
            nodes = @dependencies.nodes_in(ast, name, conditions_only: true)

            next if nodes.empty?

            paths = {} #: Hash[Array[Integer], Array[String?]]

            nodes.each do |node|
              entry = paths[node[:node_path]] ||= [] #: Array[String?]
              entry << node[:expression]
            end

            reached[name] = paths
          end

          reached
        end

        #: (untyped) -> Array[String]
        def state_names(analysis)
          analysis.instance_variables + analysis.constants + analysis.locals_declared
        end

        #: (untyped, Array[String], Array[String?], Set[String]) -> Symbol
        def mode_for(slot, state, expressions, settable)
          return :structural if slot.structural?
          return :derived if slot.interpolated?
          return :derived unless slot.merged_paths.empty?
          return :derived unless state.one?
          return :derived unless settable.include?(state.first)

          written = slot.expression ? [slot.expression] : expressions

          written.map { |expression| expression.to_s.strip } == [state.first] ? :identity : :derived
        end
      end
    end
  end
end
