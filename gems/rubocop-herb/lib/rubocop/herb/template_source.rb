# frozen_string_literal: true

module RuboCop
  module Herb
    # The Ruby of a template, aligned character for character with the template, plus the
    # character ranges that hold the Ruby of each ERB tag (without surrounding whitespace).
    class TemplateSource < ::RuboCop::ProcessedSource
      EXTENSIONS = [".erb", ".herb"].freeze
      DELIMITER_TYPES = ["TOKEN_ERB_START", "TOKEN_ERB_END"].freeze

      def self.template?(path)
        path&.end_with?(*EXTENSIONS)
      end

      def self.erb_openers(path)
        directory = File.dirname(File.expand_path(path || "."))
        config_files = erb_opener_config_files(directory)
        @erb_openers ||= {}
        cached = @erb_openers[directory]
        return cached[1] if cached && cached[0] == config_files

        openers = ::Herb::Configuration.new(directory).erb_openers.freeze
        @erb_openers[directory] = [config_files, openers]
        openers
      end

      def self.erb_opener_config_files(directory)
        Pathname.new(directory).ascend.filter_map do |ancestor|
          config_path = ancestor.join(*::Herb::Configuration::CONFIG_FILENAMES)
          next unless config_path.file?

          stat = config_path.stat
          [config_path, stat.ino, stat.size, stat.mtime, stat.ctime]
        end
      end
      private_class_method :erb_opener_config_files

      def self.from(original)
        Plugin.install_hooks
        template = SourceAlignment.normalize_newlines(original.raw_source)
        extracted = ::Herb.extract_ruby(template, erb_openers: erb_openers(original.path))
        return nil unless extracted.match?(/\S/) || template.include?("rubocop:")

        build(original, template, SourceAlignment.align(template, extracted))
      end

      def self.build(original, template, code)
        new(code, original.ruby_version, original.path, parser_engine: original.parser_engine).tap do |source|
          source.config = original.config
          source.registry = original.registry
          source.original_source = original
          source.template = template
        end
      end
      private_class_method :build

      attr_accessor :original_source, :template

      def ruby_ranges
        @ruby_ranges ||= SourceAlignment.ruby_ranges(template, raw_source)
      end

      def directive_source
        return nil unless template.include?("rubocop:")

        @directive_source ||= DirectiveSource.new(self, original_source)
      end

      def comment_config
        return super unless directive_source

        @comment_config ||= ::RuboCop::CommentConfig.new(directive_source)
      end

      # Both ends of the range touch Ruby, so the offense points at code rather than at markup.
      def anchored_in_ruby?(range)
        touches_ruby?(range.begin_pos) && touches_ruby?(range.end_pos)
      end

      def safe_correction?(corrector)
        replacements = corrector.as_replacements
        return true if replacements.empty?
        return false unless replacements.all? { |range, _| within_ruby?(range) }

        # Apply the edits to the real template, not the extracted Ruby with blank delimiters.
        if corrector.source_buffer != original_source.buffer
          original = ::RuboCop::Cop::Corrector.new(original_source.buffer)
          original.import!(corrector, offset: 0)
          corrector = original
        end
        boundaries_preserved?(corrector.rewrite, replacements)
      end

      private

      def within_ruby?(range)
        ruby = ruby_range_at(range.begin_pos)
        ruby && ruby.begin <= range.begin_pos && range.end_pos <= ruby.end
      end

      def boundaries_preserved?(corrected, replacements)
        shifts = replacements.map { |range, replacement| correction_shift(range, replacement) }
        shifted_delimiters(shifts) == delimiters(corrected)
      end

      def correction_shift(range, replacement)
        positions = range.begin_pos...range.end_pos
        [template[0...range.end_pos].bytesize, replacement.bytesize - template[positions].bytesize]
      end

      def shifted_delimiters(shifts)
        original = @delimiters ||= delimiters(template)
        shift = 0
        original.map do |type, value, offset|
          shift += shifts.shift[1] while shifts.first && shifts.first[0] <= offset
          [type, value, offset + shift]
        end
      end

      def delimiters(text)
        openers = @erb_openers ||= self.class.erb_openers(path)
        ::Herb.lex(text, erb_openers: openers).value.filter_map do |token|
          [token.type, token.value, token.range.from] if DELIMITER_TYPES.include?(token.type)
        end
      end

      def touches_ruby?(position)
        ruby = ruby_range_at(position)
        ruby ? position >= ruby.begin : false
      end

      def ruby_range_at(position)
        ruby_ranges.bsearch { |candidate| candidate.end >= position }
      end
    end
  end
end
