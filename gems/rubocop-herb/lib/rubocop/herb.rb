# frozen_string_literal: true

require "herb"
require "herb/configuration"
require "rubocop"

# Pipeline:
# 1. Plugin registers a RuboCop ruby_extractor and default template exclusions.
# 2. SourceAlignment + TemplateSource align Herb.extract_ruby bytes to character offsets and
#    lazily compute per-tag Ruby character ranges.
# 3. DirectiveSource extracts ERB rubocop: directives via Herb.lex and Prism.parse_comments.
# 4. OffenseGuard drops markup-anchored offenses and autocorrections that would touch markup.
require_relative "herb/source_alignment"
require_relative "herb/directive_source"
require_relative "herb/template_source"
require_relative "herb/offense_guard"
require_relative "herb/plugin"
