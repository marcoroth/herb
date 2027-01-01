# frozen_string_literal: true

require "fileutils"
require "reline"
require "digest"
require_relative "../bin/lib/compare_helpers"

def ask?(prompt = "")
  Readline.readline("===> #{prompt}? (y/N) ", true).squeeze(" ").strip == "y"
end

module SnapshotUtils
  include CompareHelpers

  def assert_lexed_snapshot(source, **options)
    result = Herb.lex(source, **options)
    expected = result.value.inspect

    assert_snapshot_matches(expected, source, options)

    assert_equal "TOKEN_EOF", result.value.last.type
    assert_equal source.to_s.bytesize, result.value.last.range.from
    assert_equal source.to_s.bytesize, result.value.last.range.to

    result
  end

  def assert_parsed_snapshot(source, **options)
    result = Herb.parse(source, **options)
    expected = result.value.inspect

    assert_snapshot_matches(expected, source, options)

    result
  end

  def assert_error_snapshot(source, validators: true, **engine_options)
    require_relative "../lib/herb/engine"

    options = validators ? engine_options.merge(visitors: Herb::Engine::Validators.all) : engine_options

    error = assert_raises(Herb::Engine::CompilationError) do
      Herb::Engine.new(source, options)
    end

    assert_snapshot_matches(error.detailed_message, source, engine_options.merge(validators: validators))

    error
  end

  def assert_compiled_snapshot(source, options = {}, **kwargs)
    require_relative "../lib/herb/engine"
    require "prism"

    enforce_erubi_equality = kwargs.delete(:enforce_erubi_equality) || false
    engine_options = options.merge(kwargs)

    engine = Herb::Engine.new(source, engine_options)
    expected = engine.src

    snapshot_key = stable_inspect({ source: source, options: engine_options })
    assert_snapshot_matches(expected, snapshot_key)

    assert_erb_tags_keep_their_line(source, engine.src)

    prism_result = Prism.parse(engine.src)
    syntax_errors = prism_result.errors.reject { |e| e.type == :invalid_yield }

    assert syntax_errors.empty?, <<~MESSAGE
      Compiled output is not valid Ruby:

      #{syntax_errors.map { |e| "  - #{e.message} (line #{e.location.start_line})" }.join("\n")}

      Compiled source:
      #{engine.src}
    MESSAGE

    if should_compare_with_erubi? || enforce_erubi_equality
      compare_with_erubi_compiled(source, engine.src, engine_options, enforce_equality: enforce_erubi_equality)
    end

    engine
  end

  def assert_evaluated_snapshot(source, locals = {}, options = {}, **kwargs)
    require_relative "../lib/herb/engine"
    require "prism"

    enforce_erubi_equality = kwargs.delete(:enforce_erubi_equality) || false
    enforce_actionview_erubi_equality = kwargs.key?(:enforce_actionview_erubi_equality) ? kwargs.delete(:enforce_actionview_erubi_equality) : enforce_erubi_equality
    engine_options = options.merge(kwargs)

    engine = Herb::Engine.new(source, engine_options)

    prism_result = Prism.parse(engine.src)
    syntax_errors = prism_result.errors.reject { |e| e.type == :invalid_yield }

    assert syntax_errors.empty?, <<~MESSAGE
      Compiled output is not valid Ruby:

      #{syntax_errors.map { |e| "  - #{e.message} (line #{e.location.start_line})" }.join("\n")}

      Compiled source:
      #{engine.src}
    MESSAGE

    result = evaluate_herb_source(engine.src, locals)

    if result
      snapshot_key = stable_inspect({
        source: source,
        locals: locals,
        options: engine_options,
      })

      assert_snapshot_matches(result, snapshot_key)
    end

    if should_compare_with_erubi? || enforce_erubi_equality
      compare_with_erubi_evaluated(source, result, locals, engine_options, enforce_equality: enforce_erubi_equality)
    end

    if should_compare_with_actionview_erubi? || enforce_actionview_erubi_equality
      compare_with_actionview_erubi_evaluated(source, result, locals, engine_options, enforce_equality: enforce_actionview_erubi_equality)
    end

    { engine: engine, result: result }
  end

  def assert_evaluated_actionview_snapshot(source, locals = {}, options = {}, **kwargs)
    require_relative "../lib/herb/engine"
    require "action_view"
    require "prism"

    enforce_erubi_equality = kwargs.key?(:enforce_erubi_equality) ? kwargs.delete(:enforce_erubi_equality) : true
    engine_options = options.merge(kwargs)

    engine = Herb::Engine.new(source, engine_options)

    prism_result = Prism.parse(engine.src)
    syntax_errors = prism_result.errors.reject { |e| e.type == :invalid_yield }

    assert syntax_errors.empty?, <<~MESSAGE
      Compiled output is not valid Ruby:

      #{syntax_errors.map { |e| "  - #{e.message} (line #{e.location.start_line})" }.join("\n")}

      Compiled source:
      #{engine.src}
    MESSAGE

    result = evaluate_actionview_source(source, locals)

    snapshot_key = stable_inspect({
      source: source,
      locals: locals,
      options: engine_options,
    })

    assert_snapshot_matches(result, snapshot_key)

    if should_compare_with_actionview_erubi? || enforce_erubi_equality
      compare_with_actionview_erubi_evaluated(source, result, locals, engine_options, enforce_equality: enforce_erubi_equality)
    end

    { engine: engine, result: result }
  end

  def snapshot_changed?(content, source, options = {})
    if snapshot_file(source, options).exist?
      previous_full_snapshot = snapshot_file(source, options).read
      current_full_snapshot = format_snapshot_with_metadata(content, source, options)

      if previous_full_snapshot == current_full_snapshot
        puts "\n\nSnapshot for '#{class_name} #{name}' didn't change: \n#{snapshot_file(source, options)}\n"
        false
      else
        puts "\n\nSnapshot for '#{class_name} #{name}' changed:\n"
        puts Difftastic::Differ.new(color: :always).diff_strings(previous_full_snapshot, current_full_snapshot)
        puts "==============="
        true
      end
    else
      puts "\n\nSnapshot for '#{class_name} #{name}' doesn't exist at: \n#{snapshot_file(source, options)}\n"
      true
    end
  end

  def save_failures_to_snapshot(content, source, options = {})
    return unless snapshot_changed?(content, source, options)

    puts "\n==== [ Input for '#{class_name} #{name}' ] ====="
    puts source
    puts "\n\n"

    should_update = if !ENV["FORCE_UPDATE_SNAPSHOTS"].nil?
                      true
                    elsif !$stdin.tty?
                      puts "\nCannot prompt for snapshot update in non-interactive terminal."
                      puts "Run with FORCE_UPDATE_SNAPSHOTS=true to update snapshots without prompting.\n"
                      false
                    else
                      ask?("Do you want to update (or create) the snapshot for '#{class_name} #{name}'?")
                    end

    if should_update
      puts "\nUpdating Snapshot for '#{class_name} #{name}' at: \n#{snapshot_file(source, options)}\n"

      FileUtils.mkdir_p(snapshot_file(source, options).dirname)
      snapshot_file(source, options).write(format_snapshot_with_metadata(content, source, options))

      puts "\nSnapshot for '#{class_name} #{name}' written: \n#{snapshot_file(source, options)}\n"
    else
      puts "\nNot updating snapshot for '#{class_name} #{name}' at: \n#{snapshot_file(source, options)}.\n"
    end
  end

  def assert_snapshot_matches(actual, source, options = {})
    assert snapshot_file(source, options).exist?,
           "Expected snapshot file to exist: \n#{snapshot_file(source, options).to_path}"

    expected_full_snapshot = snapshot_file(source, options).read
    actual_full_snapshot = format_snapshot_with_metadata(actual, source, options)

    assert_equal expected_full_snapshot, actual_full_snapshot
  rescue Minitest::Assertion => e
    save_failures_to_snapshot(actual, source, options) if ENV["UPDATE_SNAPSHOTS"] || ENV["FORCE_UPDATE_SNAPSHOTS"]

    raise unless snapshot_file(source, options).exist?

    expected_full_snapshot = snapshot_file(source, options).read
    actual_full_snapshot = format_snapshot_with_metadata(actual, source, options)

    if expected_full_snapshot != actual_full_snapshot
      puts

      divider = "=" * `tput cols`.strip.to_i

      flunk(<<~MESSAGE)
        \e[0m
        #{divider}
        #{Difftastic::Differ.new(color: :always).diff_strings(expected_full_snapshot, actual_full_snapshot)}
        \e[31m#{divider}

        Snapshots for "#{class_name} #{name}" didn't match.

        Run the test using UPDATE_SNAPSHOTS=true to update (or create) the snapshot file for "#{class_name} #{name}"

        UPDATE_SNAPSHOTS=true bundle exec minitest #{e.location}

        #{divider}
        \e[0m
      MESSAGE
    end
  end

  # Ruby 3.4 changed `Hash#inspect` from `{:a=>1}` to `{a: 1}`. Snapshot names and metadata use the
  # new format on every Ruby.
  #
  # TODO: Use `inspect` in place of this method once we drop Ruby 3.3.
  def stable_inspect(value)
    case value
    when Hash
      return "{}" if value.empty?

      pairs = value.map do |key, item|
        next "#{stable_inspect(key)} => #{stable_inspect(item)}" unless key.is_a?(Symbol)

        "#{key.match?(/\A[[:alpha:]_][[:alnum:]_]*[?!]?\z/) ? key.name : key.name.inspect}: #{stable_inspect(item)}"
      end

      "{#{pairs.join(", ")}}"
    when Array
      "[#{value.map { |item| stable_inspect(item) }.join(", ")}]"
    when Herb::Visitor
      RUBY_VERSION < "3.4" ? value.inspect.gsub('"=>', '" => ') : value.inspect
    else
      value.inspect
    end
  end

  def snapshot_file(source, options = {})
    test_class_name = underscore(self.class.name)

    content_hash = Digest::MD5.hexdigest(source || "#{source.class}-#{source.inspect}")

    test_name = sanitize_name_for_filesystem(name)

    if options && !options.empty?
      options_hash = Digest::MD5.hexdigest(stable_inspect(options))
      expected_snapshot_filename = "#{test_name}_#{content_hash}-#{options_hash}.txt"
    else
      expected_snapshot_filename = "#{test_name}_#{content_hash}.txt"
    end

    base_path = Pathname.new("test/snapshots/") / test_class_name
    expected_snapshot_path = base_path / expected_snapshot_filename

    return expected_snapshot_path if expected_snapshot_path.exist?

    matching_md5_files = if options && !options.empty?
                           Dir[base_path / "*_#{content_hash}-#{options_hash}.txt"]
                         else
                           Dir[base_path / "*_#{content_hash}.txt"]
                         end

    if matching_md5_files.any? && matching_md5_files.length == 1
      old_file = Pathname.new(matching_md5_files.first)

      return expected_snapshot_path if old_file.rename(expected_snapshot_path).zero?

      return old_file
    end

    expected_snapshot_path
  end

  def assert_erubi_line_parity(source, options = {})
    require_erubi_silently

    herb = Herb::Engine.new(source, options).src
    erubi = Erubi::Engine.new(source, options).src

    assert_equal erubi.lines.count, herb.lines.count, <<~MESSAGE
      Herb and Erubi compile #{source.inspect} to a different number of lines, so a
      backtrace through Template#render would name a different line in each.

      Erubi (#{erubi.lines.count} lines):
      #{erubi}
      Herb (#{herb.lines.count} lines):
      #{herb}
    MESSAGE
  end

  def should_compare_with_erubi?
    return false if class_name.include?("DebugMode") || class_name.include?("SourceAttribution")

    !ENV["COMPARE_WITH_ERUBI"].nil?
  end

  def should_compare_with_actionview_erubi?
    return false if class_name.include?("DebugMode") || class_name.include?("SourceAttribution")

    !ENV["COMPARE_WITH_ACTIONVIEW_ERUBI"].nil?
  end

  def compare_with_erubi_compiled(source, herb_src, options, enforce_equality: false)
    return if options[:block_capture] == :implicit || options[:append_protocol] == :output_buffer

    require_erubi_silently

    begin
      erubi_engine = Erubi::Engine.new(source, options)
      erubi_src = erubi_engine.src

      diff_output = diff_compiled_sources(erubi_src, herb_src)
      return unless diff_output

      message = "\n#{"=" * 80}\n"
      message += "WARNING: Herb compiled output differs from Erubi\n"
      message += "#{"=" * 80}\n"
      message += "Test: #{class_name} #{name}\n"
      message += "\nTemplate:\n#{source.inspect}\n"
      message += "\n"
      message += diff_output
      message += "\n"
      message += "#{"=" * 80}\n"

      if ENV["FAIL_ON_ERUBI_MISMATCH"] || enforce_equality
        flunk(message)
      else
        puts message
      end
    rescue StandardError
      nil
    end
  end

  def compare_with_erubi_evaluated(source, herb_result, locals, options, enforce_equality: false)
    return if options[:block_capture] == :implicit || options[:append_protocol] == :output_buffer

    require_erubi_silently

    begin
      erubi_engine = Erubi::Engine.new(source, options)
      binding_context = Object.new

      locals.each do |key, value|
        binding_context.define_singleton_method(key) { value }
      end

      erubi_result = binding_context.instance_eval(erubi_engine.src)

      diff_output = diff_rendered_outputs(erubi_result, herb_result)
      return unless diff_output

      message = "\n#{"=" * 80}\n"
      message += "WARNING: Herb evaluated output differs from Erubi\n"
      message += "#{"=" * 80}\n"
      message += "Test: #{class_name} #{name}\n"
      message += "\nTemplate:\n#{source.inspect}\n"
      message += "\nLocals: #{locals.inspect}\n"
      message += "\n"
      message += diff_output
      message += "\n"
      message += "#{"=" * 80}\n"

      if ENV["FAIL_ON_ERUBI_MISMATCH"] || enforce_equality
        flunk(message)
      else
        puts message
      end
    rescue StandardError
      nil
    end
  end

  def compare_with_actionview_erubi_evaluated(source, herb_result, locals, options, enforce_equality: false)
    return if options[:block_capture] == :implicit

    require "action_view"
    require_erubi_silently

    begin
      erubi_engine = ActionView::Template::Handlers::ERB::Erubi.new(source, bufvar: "@output_buffer", **options.slice(:trim, :literal_prefix, :literal_postfix))

      view = ActionView::Base.new(ActionView::LookupContext.new([]), {}, nil)
      view.instance_variable_set(:@output_buffer, ActionView::OutputBuffer.new)

      locals.each do |key, value|
        name = key.to_s

        if name.start_with?("@")
          view.instance_variable_set(name, value)
        else
          view.define_singleton_method(name) { value }
        end
      end

      actionview_result = view.instance_eval(erubi_engine.src).to_s

      if herb_result.nil?
        snapshot_key = {
          source: source,
          locals: locals,
          engine: "actionview_erubi",
        }.to_s

        assert_snapshot_matches(actionview_result, snapshot_key)
        return
      end

      diff_output = diff_rendered_outputs_actionview(actionview_result, herb_result)
      return unless diff_output

      message = "\n#{"=" * 80}\n"
      message += "WARNING: Herb evaluated output differs from ActionView Erubi\n"
      message += "#{"=" * 80}\n"
      message += "Test: #{class_name} #{name}\n"
      message += "\nTemplate:\n#{source.inspect}\n"
      message += "\nLocals: #{locals.inspect}\n"
      message += "\n"
      message += diff_output
      message += "\n"
      message += "#{"=" * 80}\n"

      if ENV["FAIL_ON_ACTIONVIEW_ERUBI_MISMATCH"] || enforce_equality
        flunk(message)
      else
        puts message
      end
    rescue StandardError
      nil
    end
  end

  def diff_rendered_outputs_actionview(actionview_output, herb_output)
    return nil if actionview_output == herb_output

    output = ""
    output += "String Comparison:\n"
    output += "#{"─" * 80}\n"

    string_diff = Difftastic::Differ.new(
      color: :always,
      left_label: "ActionView Erubi output",
      right_label: "Herb::Engine output"
    ).diff_strings(actionview_output, herb_output)

    output += string_diff

    if !string_diff.strip.empty? && !string_diff.include?("No changes.")
      output += "\n\n"
      output += "HTML Semantic Comparison:\n"
      output += "#{"─" * 80}\n"

      begin
        html_diff = Difftastic::Differ.new(
          color: :always,
          left_label: "ActionView Erubi output",
          right_label: "Herb::Engine output"
        ).diff_html(actionview_output, herb_output)

        output += if html_diff.strip.empty? || html_diff.include?("No changes.")
                    "✓ HTML semantics are identical (only formatting/whitespace differs)"
                  else
                    html_diff
                  end
      rescue StandardError => e
        output += "Could not parse as HTML: #{e.message}"
      end
    end

    output
  end

  def format_snapshot_with_metadata(content, source, options = {})
    metadata = build_snapshot_metadata(source, options)

    frontmatter = "---\n"
    frontmatter += "source: #{metadata["source"].inspect}\n"

    # Use YAML literal block scalar for input (preserves formatting)
    input_value = metadata["input"]
    if input_value.include?("\n")
      # Multiline: use |2- which means start content at column 0 (strip trailing newline)
      frontmatter += "input: |2-\n"
      frontmatter += input_value
      # Ensure there's a newline after the multiline block
      frontmatter += "\n" unless frontmatter.end_with?("\n")
    else
      # Single line: use regular quoted format
      frontmatter += "input: #{input_value.inspect}\n"
    end

    frontmatter += "options: #{stable_inspect(metadata["options"])}\n" if metadata["options"]

    frontmatter += "---\n"

    frontmatter + content
  end

  def build_snapshot_metadata(source, options = {})
    metadata = {
      "source" => "#{class_name}##{name}",
      "input" => source.to_s,
    }

    metadata["options"] = options unless options.empty?
    metadata
  end

  def assert_erb_tags_keep_their_line(source, compiled)
    off = erb_tags_off_their_line(source, compiled)

    assert off.empty?, <<~MESSAGE
      An ERB tag compiles to a line other than the one it was written on, so a
      backtrace from this template would name the wrong line:

      #{off.map { |line, code| "  source line #{line}: #{code[0, 60]}" }.join("\n")}

      Compiled source:
      #{compiled}
    MESSAGE
  end

  private

  def evaluate_actionview_source(source, locals)
    require "action_view"
    require_erubi_silently

    erubi_engine = ActionView::Template::Handlers::ERB::Erubi.new(source, bufvar: "@output_buffer")

    view = ActionView::Base.new(ActionView::LookupContext.new([]), {}, nil)
    view.instance_variable_set(:@output_buffer, ActionView::OutputBuffer.new)

    locals.each do |key, value|
      name = key.to_s

      if name.start_with?("@")
        view.instance_variable_set(name, value)
      else
        view.define_singleton_method(name) { value }
      end
    end

    view.instance_eval(erubi_engine.src).to_s
  end

  def evaluate_herb_source(source, locals)
    binding_context = Object.new

    locals.each do |key, value|
      name = key.to_s

      if name.start_with?("@")
        binding_context.instance_variable_set(name, value)
      else
        binding_context.define_singleton_method(name) { value }
      end
    end

    binding_context.instance_eval(source)
  end

  def sanitize_name_for_filesystem(name)
    [
      # ntfs reserved characters
      # https://learn.microsoft.com/en-us/windows/win32/fileio/naming-a-file
      ["<", "lt"],
      [">", "gt"],
      [":", ""],
      ["/", "_"],
      ["\\", ""],
      ["|", ""],
      ["?", ""],
      ["*", ""],

      [" ", "_"]
    ].inject(name) { |name, substitution| name.gsub(substitution[0], substitution[1]) }
  end

  def underscore(string)
    string.gsub("::", "/")
          .gsub(/([A-Z]+)([A-Z][a-z])/, '\1_\2')
          .gsub(/([a-z\d])([A-Z])/, '\1_\2')
          .tr("-", "_")
          .tr(" ", "_")
          .downcase
  end

  def erb_content_nodes(node, found = [])
    found << node if node.class.name&.end_with?("ERBContentNode")
    node.compact_child_nodes.each { |child| erb_content_nodes(child, found) } if node.respond_to?(:compact_child_nodes)
    found
  end

  def erb_tags_off_their_line(source, compiled)
    lines = compiled.lines
    source_lines = source.lines

    erb_content_nodes(Herb.parse(source).value).filter_map do |node|
      opening = node.tag_opening&.value.to_s

      next if opening.empty? || opening.start_with?("<%#")

      raw = node.content&.value.to_s
      code = Herb::Engine::Helpers.strip_trailing_comment(raw.strip)

      next if code.empty?

      line = node.tag_opening.location.start.line + raw[0, raw.length - raw.lstrip.length].to_s.count("\n")
      first = code.lines.first.to_s.strip

      next if lines[line - 1].to_s.include?(first)
      next if source_lines[line - 2].to_s.match?(/-%>[ \t]*\r?\n?\z/)
      next unless compiled.include?(first)

      [line, first]
    end
  end
end
