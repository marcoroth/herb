# frozen_string_literal: true
# typed: true

require_relative "classifier"
require_relative "protocol"

module Herb
  module Dev
    # Turns one watcher event into the messages the browsers need.
    #
    # The pipeline holds what it learned about every file so far. The version a file last
    # compiled to says whether an edit changed the template's shape, the slot entries feed
    # the remap, and the error state decides when a clean compile has to say so out loud.
    # Parse errors and compile diagnostics live in the same state machine, so a template
    # that stops compiling behaves exactly like one that stops parsing.
    #
    # The compiler is looked up per event. A host that registers one after the pipeline
    # started is picked up on the next change.
    #
    class Pipeline
      STATES = [:ok, :parse_error, :diagnostics].freeze #: Array[Symbol]

      DEBUG_DISABLE_TAG = /<%#-?\s*herb:debug\s+disable\s*-?%>/ #: Regexp
      DEBUG_DISABLE_COMMENT = /(?<!<%)#[ \t]*herb:debug[ \t]+disable[ \t]*(?:-?%>|\r?$)/ #: Regexp
      DEBUG_DISABLE = Regexp.union(DEBUG_DISABLE_TAG, DEBUG_DISABLE_COMMENT) #: Regexp

      Failure = Struct.new(:mode, :manifest, :version, :slot_entries, :statics, :static_markup, :diagnostics)

      #: (server: untyped, ?configuration: Herb::Configuration?, ?compiler: ^() -> Herb::Dev::_Compiler?) -> void
      def initialize(server:, configuration: nil, compiler: -> { Herb::Dev.compiler })
        @server = server
        @parser_options = configuration&.parser_options || {} #: Hash[Symbol, untyped]
        @classifier = Classifier.new(configuration: configuration)
        @compiler = compiler
        @versions = {} #: Hash[String, String?]
        @slot_entries = {} #: Hash[String, Array[Hash[Symbol, untyped]]]
        @state_manifests = {} #: Hash[String, untyped]
        @statics = {} #: Hash[String, Hash[String, String]?]
        @file_state = {} #: Hash[String, Symbol]
        @broken = {} #: Hash[String, Hash[Symbol, untyped]]
        @on_classified = nil #: untyped
      end

      #: () { (untyped, Classifier::Classification?) -> void } -> void
      def on_classified(&block)
        @on_classified = block
      end

      # Returns the templates that don't parse.
      #
      #: (Hash[String, String]) -> Array[String]
      def remember_broken(sources)
        sources.filter_map do |file, source|
          errors = Herb.parse(source, strict: true, analyze: true, **@parser_options).errors

          next if errors.empty?

          @file_state[file] = :parse_error
          @broken[file] = Protocol.broken(file: file, source: source, errors: errors)

          file
        end
      end

      # Checks every template again with another configuration. The browsers hear about the
      # templates that are no longer covered, the ones that parse now, and the ones with other
      # parse errors than before.
      #
      #: (Herb::Configuration, Hash[String, String]) -> void
      def reconfigure(configuration, sources)
        previous = parse_errors

        @parser_options = configuration.parser_options
        @classifier = Classifier.new(configuration: configuration)

        forget_all_except(sources.keys)

        unparsable = remember_broken(sources)

        sources.slice(*(previous.keys - unparsable)).each { |file, source| recover(file, source) }
        broadcast_changed_errors(previous)
      end

      #: () -> Array[String]
      def broken_files
        @broken.keys
      end

      #: () -> Array[Hash[Symbol, untyped]]
      def broken_entries
        @broken.values
      end

      #: () -> bool
      def compiles?
        !@compiler.call.nil?
      end

      #: (Watcher::Event) -> void
      def handle_event(event)
        case event.kind
        when :removed
          handle_removed(event)
        when :added
          handle_added(event)
        when :changed
          handle_changed(event)
        when :stylesheet, :script
          broadcast(Protocol.asset(kind: event.kind, file: event.relative_path))
        end
      end

      private

      #: () -> Hash[String, Hash[Symbol, untyped]]
      def parse_errors
        @broken.select { |file, _| @file_state[file] == :parse_error }
      end

      #: (Hash[String, Hash[Symbol, untyped]]) -> void
      def broadcast_changed_errors(previous)
        parse_errors.each do |file, entry|
          broadcast({ type: "error", **entry }) unless entry == previous[file]
        end
      end

      #: (Array[String]) -> void
      def forget_all_except(files)
        ((@file_state.keys | @versions.keys) - files).each { |file| forget(file) }
      end

      # Nothing says how the template changed since it last compiled, so the slots it had then
      # are dropped and can't be mapped to the new ones.
      #
      #: (String, String) -> void
      def recover(file, source)
        @slot_entries.delete(file)

        event = Watcher::Event.new(kind: :changed, path: file, relative_path: file, previous: source, current: source)
        classification = Classifier::Classification.new(kind: :dynamic, operations: [], node_path: [], errors: [])

        handle_content_change(event, classification)
      end

      #: (String) -> void
      def forget(file)
        was_broken = @file_state[file] && @file_state[file] != :ok
        from = @versions[file]

        [@versions, @slot_entries, @state_manifests, @statics, @file_state, @broken].each { |known| known.delete(file) }

        broadcast(Protocol.schema(file: file, mode: nil, from: from, to: nil)) if was_broken
      end

      #: (Watcher::Event) -> void
      def handle_removed(event)
        forget(event.relative_path)

        notify(event, nil)
      end

      #: (Watcher::Event) -> void
      def handle_added(event)
        notify(event, nil)
      end

      #: (Watcher::Event) -> void
      def handle_changed(event)
        event.relative_path
        classification = @classifier.call(event.previous.to_s, event.current.to_s)

        case classification.kind
        when :parse_error
          handle_parse_error(event, classification)
        when :none, :whitespace
          nil
        else
          handle_content_change(event, classification)
        end

        notify(event, classification)
      end

      #: (Watcher::Event, Classifier::Classification) -> void
      def handle_parse_error(event, classification)
        file = event.relative_path
        source = event.current.to_s

        @file_state[file] = :parse_error
        @broken[file] = Protocol.broken(file: file, source: source, errors: classification.errors)

        broadcast(Protocol.error(file: file, source: source, errors: classification.errors))
      end

      #: (Watcher::Event, Classifier::Classification) -> void
      def handle_content_change(event, classification)
        compiler = @compiler.call

        return handle_without_compiler(event, classification) unless compiler

        file = event.relative_path
        compiled = compile(compiler, event)

        return handle_without_compiler(event, classification) if compiled == :unsupported

        schema = schema_for(file, event, compiled, classification)
        invalidate = invalidate_for(event, classification, compiled)

        remember(file, compiled)

        broadcast(schema)
        broadcast(invalidate)
      end

      #: (Herb::Dev::_Compiler, Watcher::Event) -> untyped
      def compile(compiler, event)
        result = compiler.call(event.current.to_s, event.relative_path)

        result || :unsupported
      rescue StandardError => e
        failure(e)
      end

      #: (StandardError) -> untyped
      def failure(error)
        diagnostic = {
          message: "#{error.class}: #{error.message}",
          severity: :error,
          origin: "Herb Dev Server",
        }

        Failure.new(nil, nil, nil, nil, nil, nil, [diagnostic])
      end

      #: (String, Watcher::Event, untyped, Classifier::Classification) -> Hash[Symbol, untyped]
      def schema_for(file, event, compiled, classification)
        diagnostics = diagnostics_of(compiled)

        Protocol.schema(
          file: file,
          mode: compiled.mode,
          from: @versions[file],
          to: compiled.version,
          manifest: compiled.manifest,
          static_markup: compiled.static_markup,
          statics: compiled.statics,
          changed_statics: changed_statics_for(file, compiled),
          remap: remap_for(file, compiled, classification),
          diagnostics: diagnostics,
          source: event.current
        )
      end

      #: (Watcher::Event, Classifier::Classification, untyped) -> Hash[Symbol, untyped]
      def invalidate_for(event, classification, compiled)
        file = event.relative_path

        Protocol.invalidate(
          file: file,
          version: compiled.version,
          node_path: classification.node_path,
          scope: scope_for(file, classification, compiled),
          debug_disabled: debug_disabled?(event)
        )
      end

      #: (Watcher::Event) -> bool
      def debug_disabled?(event)
        [event.previous, event.current].any? { |source| source.to_s.match?(DEBUG_DISABLE) }
      end

      #: (String, Classifier::Classification, untyped) -> Symbol
      def scope_for(file, classification, compiled)
        return :static if classification.kind == :static

        unchanged = compiled.version && compiled.version == @versions[file]

        return :state if unchanged && @state_manifests.key?(file) && @state_manifests[file] != states_of(compiled)

        :fetch
      end

      #: (untyped) -> untyped
      def states_of(compiled)
        manifest = compiled.manifest

        manifest.is_a?(Hash) ? manifest["states"] : nil
      end

      #: (String, untyped, Classifier::Classification) -> Hash[String, untyped]?
      def remap_for(file, compiled, classification)
        previous = @slot_entries[file]
        current = compiled.slot_entries

        return nil unless previous && current
        return { "slots" => current.to_h { |entry| [entry[:index].to_s, entry[:index]] } } if compiled.version == @versions[file]

        Protocol.remap(previous, current, classification.operations)
      end

      #: (String, untyped) -> Array[String]?
      def changed_statics_for(file, compiled)
        previous = @statics[file]
        current = compiled.statics

        return nil unless previous && current

        current.keys.reject { |key| previous[key] == current[key] }
      end

      #: (String, untyped) -> void
      def remember(file, compiled)
        @versions[file] = compiled.version
        @slot_entries[file] = compiled.slot_entries
        @state_manifests[file] = states_of(compiled)
        @statics[file] = compiled.statics

        record_diagnostics(file, diagnostics_of(compiled))
      end

      #: (String, Array[Hash[Symbol, untyped]]) -> void
      def record_diagnostics(file, diagnostics)
        if diagnostics.empty?
          @file_state[file] = :ok
          @broken.delete(file)
        else
          @file_state[file] = :diagnostics
          @broken[file] = Protocol.broken(file: file, diagnostics: diagnostics)
        end
      end

      #: (untyped) -> Array[Hash[Symbol, untyped]]
      def diagnostics_of(compiled)
        (compiled.diagnostics || []).map { |diagnostic|
          diagnostic.respond_to?(:to_h) ? diagnostic.to_h : diagnostic
        }
      end

      #: (Watcher::Event, Classifier::Classification) -> void
      def handle_without_compiler(event, classification)
        file = event.relative_path
        was_broken = @file_state[file] && @file_state[file] != :ok

        @file_state[file] = :ok
        @broken.delete(file)

        broadcast(Protocol.schema(file: file, mode: nil, from: nil, to: nil)) if was_broken

        message = Protocol.invalidate(
          file: file,
          version: nil,
          node_path: classification.node_path,
          scope: classification.kind == :static ? :static : :fetch,
          debug_disabled: debug_disabled?(event)
        )

        broadcast(message)
      end

      #: (Hash[Symbol, untyped]) -> void
      def broadcast(message)
        @server.broadcast(message, to: :browsers)
      end

      #: (Watcher::Event, Classifier::Classification?) -> void
      def notify(event, classification)
        @on_classified&.call(event, classification)
      end
    end
  end
end
