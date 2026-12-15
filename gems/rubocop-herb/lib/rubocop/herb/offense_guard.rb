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
          @herb_rejected_correction_ranges = []
          offenses = super
          return offenses if @herb_rejected_correction_ranges.empty?

          offenses.map do |offense|
            next offense unless offense.corrected? && rejected_correction?(offense.location)

            ::RuboCop::Cop::Offense.new(
              offense.severity.name, offense.location, offense.message, offense.cop_name, :unsupported
            )
          end
        ensure
          @herb_template_source = nil
          @herb_rejected_correction_ranges = nil
        end

        private

        # Independently safe edits can form a delimiter when RuboCop combines them.
        def autocorrect(source, corrector)
          if @herb_template_source && corrector && !@herb_template_source.safe_correction?(corrector)
            corrector = safe_correction_subset(corrector)
          end

          super
        end

        def safe_correction_subset(corrector)
          source_buffer = corrector.source_buffer
          replacements = corrector.as_replacements
          candidate = corrector_for(source_buffer, replacements)

          until @herb_template_source.safe_correction?(candidate)
            conflicting = minimal_conflicting_replacements(source_buffer, replacements)
            replacements -= conflicting
            @herb_rejected_correction_ranges.concat(conflicting.map(&:first))
            candidate = corrector_for(source_buffer, replacements)
          end

          candidate
        end

        def minimal_conflicting_replacements(source_buffer, replacements)
          conflict = replacements.dup
          replacements.each do |replacement|
            without_replacement = conflict - [replacement]
            candidate = corrector_for(source_buffer, without_replacement)
            conflict = without_replacement unless @herb_template_source.safe_correction?(candidate)
          end

          conflict
        end

        def corrector_for(source_buffer, replacements)
          ::RuboCop::Cop::Corrector.new(source_buffer).tap do |corrector|
            replacements.each { |range, replacement| corrector.replace(range, replacement) }
          end
        end

        def rejected_correction?(location)
          @herb_rejected_correction_ranges.any? do |range|
            if range.empty?
              range.begin_pos.between?(location.begin_pos, location.end_pos)
            else
              location.begin_pos < range.end_pos && range.begin_pos < location.end_pos
            end
          end
        end
      end
    end
  end
end
