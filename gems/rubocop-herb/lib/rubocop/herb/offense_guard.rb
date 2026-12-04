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

        # ERB comments (`<%# ... %>`) are stripped from `ruby_ranges`, so allow redundant
        # directive offenses through while still guarding their autocorrections with `within_ruby?`.
        return unless directive_cop? || source.anchored_in_ruby?(range_from_node_or_range(node_or_range))
        return super unless block

        super do |corrector|
          candidate = ::RuboCop::Cop::Corrector.new(corrector.source_buffer)
          yield(candidate)

          corrector.merge!(candidate) if candidate.as_replacements.all? { |range, _| source.within_ruby?(range) }
        end
      end

      private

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
        def on_new_investigation
          source = processed_source
          return super unless source.is_a?(TemplateSource)

          directives = source.directive_source
          return super unless directives

          @processed_source = directives
          super
        ensure
          @processed_source = source if source.is_a?(TemplateSource)
        end
      end
    end
  end
end
