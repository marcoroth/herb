# frozen_string_literal: true

module RuboCop
  module Herb
    # The Ruby of a template, aligned character for character with the template, plus the
    # character ranges that hold the Ruby of each ERB tag (without surrounding whitespace).
    class TemplateSource < ::RuboCop::ProcessedSource
      EXTENSIONS = [".erb", ".herb"].freeze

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

      def self.extract_ruby(original)
        ::Herb.extract_ruby(original.raw_source, erb_openers: erb_openers(original.path))
      end

      def self.from(original)
        Plugin.install_hooks
        template = original.raw_source
        extracted = extract_ruby(original)
        return nil unless extracted.match?(/\S/)

        code = SourceAlignment.align(template, extracted)

        new(code, original.ruby_version, original.path, parser_engine: original.parser_engine).tap do |source|
          source.config = original.config
          source.registry = original.registry
          source.original_source = original
        end
      end

      attr_accessor :original_source

      def ruby_ranges
        @ruby_ranges ||= SourceAlignment.ruby_ranges(original_source.raw_source, raw_source)
      end

      def directive_source
        return nil unless original_source.raw_source.include?("rubocop:")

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

      # The range lies within the Ruby of a single tag, so editing it cannot alter markup.
      def within_ruby?(range)
        ruby = ruby_range_at(range.begin_pos)
        ruby ? ruby.begin <= range.begin_pos && range.end_pos <= ruby.end : false
      end

      private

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
