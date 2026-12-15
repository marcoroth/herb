# frozen_string_literal: true

module RuboCop
  module Herb
    # Drops offenses that point at markup and autocorrections that would edit it.
    module OffenseGuard
      DIRECTIVE_COPS = [
        ::RuboCop::Cop::Lint::RedundantCopDisableDirective,
        ::RuboCop::Cop::Lint::RedundantCopEnableDirective
      ].freeze

      def add_offense(node_or_range, **kwargs, &block)
        source = template_source
        return super unless source && !is_a?(::RuboCop::Cop::Lint::Syntax)

        # ERB comments are stripped from `ruby_ranges`, but redundant directives still need reporting.
        if directive_cop?
          node_or_range = directive_offense_range(node_or_range)
        else
          return unless source.anchored_in_ruby?(range_from_node_or_range(node_or_range))
        end
        return super unless block

        super do |corrector|
          candidate = ::RuboCop::Cop::Corrector.new(corrector.source_buffer)
          yield(candidate)

          corrector.merge!(candidate) if source.safe_correction?(candidate)
        end
      end

      private

      def directive_offense_range(node_or_range)
        range = range_from_node_or_range(node_or_range)
        # A bare ERB directive uses the preceding newline for its synthetic `#`.
        range.source.start_with?("\n") ? range.adjust(begin_pos: 1) : range
      end

      def template_source
        source = processed_source
        source = source.__getobj__ if source.is_a?(DirectiveSource)
        source if source.is_a?(TemplateSource)
      end

      def directive_cop?
        DIRECTIVE_COPS.any? { |cop| is_a?(cop) }
      end

      # Extracted Ruby can contain `do ; end` blocks without parameters, whose empty `args` node has
      # no source range. `Layout/BlockEndNewline` assumes the block's last child has one.
      module BlockEndNewlineGuard
        private

        def offense_range(node)
          last = node.children.compact.last
          return super unless template_source && last.respond_to?(:source_range) && last.source_range.nil?

          node.loc.begin.end.join(node.loc.end)
        end
      end

      # Lets `Lint/RedundantCopEnableDirective` see ERB comment directives (`enable`/`pop`)
      # that were masked out of `TemplateSource#raw_source` and `#comments`.
      module EnableDirectiveGuard
        def processed_source
          source = super
          source.is_a?(TemplateSource) ? source.directive_source || source : source
        end
      end

      module TeamGuard
        def investigate_fragments(fragments, original:)
          source = fragments.first&.fetch(:processed_source)
          @herb_template_source = source if source.is_a?(TemplateSource)
          offenses = super
          return offenses unless @herb_rejected_correction

          offenses.map do |offense|
            next offense unless offense.corrected?

            ::RuboCop::Cop::Offense.new(
              offense.severity.name, offense.location, offense.message, offense.cop_name, :unsupported
            )
          end
        ensure
          @herb_template_source = nil
          @herb_rejected_correction = nil
        end

        private

        # Independently safe edits can form a delimiter when RuboCop combines them.
        def autocorrect(source, corrector)
          if @herb_template_source && corrector && !@herb_template_source.safe_correction?(corrector)
            @herb_rejected_correction = true
            corrector = nil
          end

          super
        end
      end
    end
  end
end
