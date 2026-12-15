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
          @herb_rejected_offenses = {}.compare_by_identity
          offenses = super
          return offenses if @herb_rejected_offenses.empty?

          offenses.map do |offense|
            next offense unless @herb_rejected_offenses.key?(offense)

            ::RuboCop::Cop::Offense.new(
              offense.severity.name,
              offense.location,
              offense.message,
              offense.cop_name,
              :unsupported,
              justification: offense.justification,
              correction_safe: false
            )
          end
        ensure
          @herb_rejected_offenses = nil
        end

        private

        def collate_corrections(report, offset:, original:)
          corrector = super
          source = report.processed_source
          return corrector unless @herb_rejected_offenses && source.is_a?(TemplateSource)
          return corrector if source.safe_correction?(corrector)

          offenses = applied_offenses(report, offset: offset, original: original)
          safe_correction_subset(source, corrector, offenses)
        end

        def applied_offenses(report, offset:, original:)
          combined = ::RuboCop::Cop::Corrector.new(original)
          reports = report.cop_reports.to_h { |cop_report| [cop_report.corrector, cop_report] }
          offenses = []

          each_corrector(report) do |to_merge|
            if merge_corrector!(combined, to_merge, offset: offset)
              offenses.concat(reports.fetch(to_merge).offenses.select(&:corrected?))
            end
          end
          offenses
        end

        # Independently safe edits can form a delimiter when RuboCop combines them.
        def safe_correction_subset(source, corrector, offenses)
          source_buffer = corrector.source_buffer
          replacements = corrector.as_replacements
          groups = correction_groups(replacements, offenses)

          loop do
            conflicting = minimal_conflicting_groups(source, source_buffer, replacements, groups)
            conflicting.flat_map(&:first).each { |offense| @herb_rejected_offenses[offense] = true }
            groups -= conflicting
            candidate = corrector_for_groups(source_buffer, replacements, groups)
            return candidate if source.safe_correction?(candidate)
          end
        end

        def correction_groups(replacements, offenses)
          groups = replacements.each_index.map { |index| [[], [index]] }
          offenses.each do |offense|
            indices = correction_indices(replacements, offense.corrections)
            next if indices.empty?

            connected, groups = groups.partition { |_, edits| edits.intersect?(indices) }
            groups << [[offense] + connected.flat_map(&:first), connected.flat_map(&:last)]
          end
          groups
        end

        def correction_indices(replacements, corrections)
          replacements.each_index.select do |index|
            range, replacement = replacements[index]
            corrections.any? { |edit| contributes_to?(edit, range, replacement) }
          end
        end

        def contributes_to?(edit, range, replacement)
          # Parser can coalesce insertions at the same position and overlapping deletions.
          return contains_insertion?(edit, range, replacement) if edit.begin_pos == edit.end_pos
          return covers_deletion?(edit, range) if edit.replacement.empty? && replacement.empty?

          range.begin_pos == edit.begin_pos && range.end_pos == edit.end_pos && replacement == edit.replacement
        end

        def contains_insertion?(edit, range, replacement)
          range.empty? && range.begin_pos == edit.begin_pos && replacement.include?(edit.replacement)
        end

        def covers_deletion?(edit, range)
          range.begin_pos <= edit.begin_pos && edit.end_pos <= range.end_pos
        end

        def minimal_conflicting_groups(source, source_buffer, replacements, groups)
          conflict = groups.dup
          groups.each do |group|
            without_group = conflict - [group]
            candidate = corrector_for_groups(source_buffer, replacements, without_group)
            conflict = without_group unless source.safe_correction?(candidate)
          end

          conflict
        end

        def corrector_for_groups(source_buffer, replacements, groups)
          ::RuboCop::Cop::Corrector.new(source_buffer).tap do |corrector|
            groups.flat_map(&:last).sort.each do |index|
              range, replacement = replacements[index]
              if range.empty?
                corrector.insert_after(range, replacement)
              else
                corrector.replace(range, replacement)
              end
            end
          end
        end
      end
    end
  end
end
