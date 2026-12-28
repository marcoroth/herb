# frozen_string_literal: true
# typed: ignore

# rbs_inline: disabled

require "optparse"

require_relative "../herb"
require_relative "project"
require_relative "configuration"
require_relative "dependencies"
require_relative "engine/slots/visitor"

class Herb::CLI
  include Herb::Colors

  attr_accessor :json, :silent, :log_file, :no_timing, :local, :escape, :no_escape, :freeze, :debug, :tool, :strict, :analyze, :track_whitespace, :track_locations, :verbose, :isolate, :arena_stats, :leak_check, :action_view_helpers, :no_trim, :optimize, :slots, :scoped_styles, :inline_css, :file_timeout, :host, :port

  def initialize(args)
    @args = args
    @command = args[0]
  end

  def call
    options
    @file = @args[1] unless @command == "dev"

    if silent
      if result.failed?
        puts "Failed"
      else
        puts "Success"
      end
    elsif json
      puts result.value.to_json
    else
      puts result.value.inspect

      print_error_summary(result.errors) if @command == "parse" && result.respond_to?(:errors) && result.errors.any?
    end
  end

  def directory
    unless @file
      puts "No directory provided."
      puts
      puts "Usage:"
      puts "  bundle exec herb #{@command} [directory] [options]"
      puts
      puts "Tip: Use `.` for the current directory"
      puts "  bundle exec herb #{@command} . [options]"

      exit(1)
    end

    unless File.exist?(@file)
      puts "Not a file: '#{@file}'."
      puts
    end

    unless File.directory?(@file)
      puts "Not a directory: '#{@file}'."
      puts
    end

    @file
  end

  def file_content
    if @file && @file != "-" && File.exist?(@file)
      File.read(@file)
    elsif @file && @file != "-"
      puts "File doesn't exist: #{@file}"
      exit(1)
    elsif @file == "-" || !$stdin.tty?
      $stdin.read
    else
      puts "No file provided."
      puts
      puts "Usage:"
      puts "  bundle exec herb #{@command} [file] [options]"
      puts
      puts "You can also pipe content via stdin:"
      puts "  echo \"<div>Hello</div>\" | bundle exec herb #{@command}"
      puts "  cat file.html.erb | bundle exec herb #{@command}"
      puts "  bundle exec herb #{@command} -"
      exit(1)
    end
  end

  def help(exit_code = 0)
    message = <<~HELP
      Herb 🌿 A modern templating language for the HTML+ERB you already have.

      Usage:
        bundle exec herb [command] [options]

      Commands:
        bundle exec herb lex [file]                 Lex a file.
        bundle exec herb parse [file]               Parse a file.
        bundle exec herb compile [file]             Compile ERB template to Ruby code.
        bundle exec herb render [file]              Compile and render ERB template to final output.
        bundle exec herb slots [path]               Show the branch markup `herb:slots client` sends to every visitor.
        bundle exec herb analyze [path]             Analyze a project by passing a directory to the root of the project.
        bundle exec herb report [file]              Generate a Markdown bug report for a file.
        bundle exec herb config [path]              Show configuration and file patterns for a project.
        bundle exec herb upgrade [path]             Update `.herb.yml` for the installed Herb version and check new linter rules.
        bundle exec herb config sync [path]         Update `.herb.yml` to match the project, like its Ruby version.
        bundle exec herb config check [path]        Check if `.herb.yml` matches the project, without changing it.
        bundle exec herb ruby [file]                Extract Ruby from a file.
        bundle exec herb html [file]                Extract HTML from a file.
        bundle exec herb diff [old] [new]           Diff two files and show the minimal set of AST differences.
        bundle exec herb playground [file]          Open the content of the source file in the playground.
        bundle exec herb dev                        Start the dev server and watch for file changes.
        bundle exec herb version                    Prints the versions of the Herb gem and the libherb library.

        bundle exec herb actionview check [path]    Check if render calls resolve to valid partial files.
        bundle exec herb actionview graph [path]    Show render dependency graph for a project or file.
        bundle exec herb actionview render [file]   Render ERB template using ActionView helpers.
        bundle exec herb actionview context [file]  Show what a partial is rendered inside of.

        bundle exec herb lint [patterns]            Lint templates (delegates to @herb-tools/linter)
        bundle exec herb format [patterns]          Format templates (delegates to @herb-tools/formatter)
        bundle exec herb highlight [file]           Syntax highlight templates (delegates to @herb-tools/highlighter)
        bundle exec herb print [file]               Print AST (delegates to @herb-tools/printer)
        bundle exec herb lsp                        Start the language server (delegates to @herb-tools/language-server)

      stdin:
        Commands that accept [file] also accept input via stdin:
          echo "<div>Hello</div>" | bundle exec herb lex
          cat file.html.erb | bundle exec herb parse

        Use `-` to explicitly read from stdin:
          bundle exec herb compile -

      Options:
        #{option_parser.to_s.strip.gsub(/^    /, "  ")}

    HELP

    puts message

    exit(exit_code)
  end

  def result
    @result ||= case @command
                when "analyze"
                  path = @file || "."

                  if path != "-" && File.file?(path)
                    project = Herb::Project.new(File.dirname(path))
                    project.file_paths = [File.expand_path(path)]
                  else
                    unless File.directory?(path)
                      puts "Not a file or directory: '#{path}'."
                      exit(1)
                    end

                    project = Herb::Project.new(path)
                  end

                  project.no_log_file = log_file ? false : true
                  project.no_timing = no_timing
                  project.silent = silent
                  project.verbose = verbose || ci?
                  project.isolate = isolate
                  project.file_timeout = file_timeout if file_timeout
                  project.validate_ruby = true
                  project.arena_stats = arena_stats
                  project.leak_check = leak_check
                  has_issues = project.analyze!
                  exit(has_issues ? 1 : 0)
                when "report"
                  generate_report
                  exit(0)
                when "config"
                  case @args[1]
                  when "sync" then sync_config
                  when "check" then check_config
                  else show_config
                  end

                  exit(0)
                when "upgrade"
                  upgrade_project
                when "parse"
                  Herb.parse(file_content, strict: strict.nil? || strict, analyze: analyze.nil? || analyze, track_whitespace: track_whitespace || false, track_locations: track_locations.nil? || track_locations, arena_stats: arena_stats, action_view_helpers: action_view_helpers || false)
                when "compile"
                  compile_template
                when "render"
                  render_template
                when "slots"
                  show_parked_branches
                when "lex"
                  Herb.lex(file_content, arena_stats: arena_stats)
                when "ruby"
                  puts Herb.extract_ruby(file_content)
                  exit(0)
                when "html"
                  puts Herb.extract_html(file_content)
                  exit(0)
                when "playground"
                  Herb::Dependencies.ensure_installed("lz_string")

                  hash = LZString::UriSafe.compress(file_content)
                  local_url = "http://localhost:5173"
                  url = "https://herb-tools.dev/playground"

                  if local
                    if Dir.pwd.include?("/herb")
                      system(%(npx concurrently "nx dev playground" "sleep 1 && open #{local_url}##{hash}"))
                      exit(0)
                    else
                      puts "This command can currently only be run within the herb repo itself"
                      exit(1)
                    end
                  else
                    system(%(open "#{url}##{hash}"))
                    exit(0)
                  end
                when "dev"
                  case @args[1]
                  when "stop" then dev_stop
                  when "restart" then dev_restart
                  when "status" then dev_status
                  else
                    @file = @args[1]
                    run_dev_server
                  end
                when "actionview"
                  run_actionview_command
                when "diff"
                  diff_files
                when "lint"
                  run_node_tool("herb-lint", "@herb-tools/linter")
                when "format"
                  run_node_tool("herb-format", "@herb-tools/formatter")
                when "print"
                  run_node_tool("herb-print", "@herb-tools/printer")
                when "highlight"
                  run_node_tool("herb-highlight", "@herb-tools/highlighter")
                when "lsp"
                  run_node_tool("herb-language-server", "@herb-tools/language-server")
                when "help"
                  help
                when "version"
                  print_version
                when String
                  puts "Unknown command: '#{@command}'"
                  puts

                  help(1)
                else
                  help(1)
                end
  end

  def option_parser
    @option_parser ||= OptionParser.new do |parser|
      parser.banner = ""

      parser.on_tail("-v", "--version", "Show the version") do
        print_version
      end

      parser.on_tail("-h", "--help", "Show this message") do
        help
        exit(0)
      end

      parser.on("-j", "--json", "Return result in the JSON format") do
        self.json = true
      end

      parser.on("-s", "--silent", "Log no result to stdout") do
        self.silent = true
      end

      parser.on("--verbose", "Show detailed per-file progress (default in CI)") do
        self.verbose = true
      end

      parser.on("--isolate", "Fork each file into its own process for crash isolation (slower)") do
        self.isolate = true
      end

      parser.on("--timeout SECONDS", Float, "Per-file timeout for parse + compile (for analyze command) (default: #{Herb::Project::DEFAULT_FILE_TIMEOUT})") do |seconds|
        self.file_timeout = seconds
      end

      parser.on("--log-file", "Enable log file generation") do
        self.log_file = true
      end

      parser.on("--no-timing", "Disable timing output") do
        self.no_timing = true
      end

      parser.on("--host HOST", "Address the dev server listens on (for dev command) (default: HERB_DEV_HOST or 127.0.0.1)") do |host|
        self.host = host
      end

      parser.on("--port PORT", Integer, "Port for the dev server (for dev command)") do |port|
        self.port = port
      end

      parser.on("--local", "Use localhost for playground command instead of herb-tools.dev") do
        self.local = true
      end

      parser.on("--escape", "Enable HTML escaping by default (for compile command)") do
        self.escape = true
      end

      parser.on("--no-escape", "Disable HTML escaping by default (for compile command)") do
        self.no_escape = true
      end

      parser.on("--freeze", "Add frozen string literal pragma (for compile command)") do
        self.freeze = true
      end

      parser.on("--debug", "Enable debug mode with ERB expression wrapping (for compile command)") do
        self.debug = true
      end

      parser.on("--strict", "Enable strict mode - report errors for omitted closing tags (for parse/compile/render commands) (default: true)") do
        self.strict = true
      end

      parser.on("--no-strict", "Disable strict mode (for parse/compile/render commands)") do
        self.strict = false
      end

      parser.on("--analyze", "Enable analyze mode (for parse command) (default: true)") do
        self.analyze = true
      end

      parser.on("--no-analyze", "Disable analyze mode (for parse command)") do
        self.analyze = false
      end

      parser.on("--track-whitespace", "Enable whitespace tracking (for parse command) (default: false)") do
        self.track_whitespace = true
      end

      parser.on("--track-locations", "Enable source location tracking (for parse command) (default: true)") do
        self.track_locations = true
      end

      parser.on("--no-track-locations", "Disable source location tracking (for parse command)") do
        self.track_locations = false
      end

      parser.on("--action-view-helpers", "Enable Action View helper detection (for parse command) (default: false)") do
        self.action_view_helpers = true
      end

      parser.on("--no-trim", "Disable whitespace trimming around standalone ERB tags (for compile/render commands)") do
        self.no_trim = true
      end

      parser.on("--optimize", "Enable compile-time optimizations for helpers and static output (for compile/render commands) (default: false)") do
        self.optimize = true
      end

      parser.on("--scoped-styles", "Scope each `<style scoped>` block to its file with Lightning CSS (for compile/render commands) (default: false)") do
        self.scoped_styles = true
      end

      parser.on("--inline-css [STYLESHEET]", "Write every stylesheet the template renders into `style` attributes, reading one from a file first if given (for compile/render commands) (default: false)") do |stylesheet|
        self.inline_css = Array(inline_css) + Array(stylesheet)
      end

      parser.on("--slots [MODE]", "Emit slot markers for reactive rendering, server (default) or client (for compile/render/slots commands)") do |mode|
        self.slots = (mode || "server").to_sym

        unless Herb::Engine::Slots::Visitor::MODES.include?(slots)
          puts "Unknown --slots mode: #{mode}"
          puts "Expected one of: #{Herb::Engine::Slots::Visitor::MODES.join(", ")}"

          exit(1)
        end
      end

      parser.on("--tool TOOL", "Show config for specific tool: linter, formatter (for config command)") do |t|
        self.tool = t.to_sym
      end

      parser.on("--arena-stats", "Print arena memory statistics (for lex/parse/analyze commands)") do
        self.arena_stats = true
      end

      parser.on("--leak-check", "Check for memory leaks in lex/parse/extract operations (for analyze command)") do
        self.leak_check = true
      end
    end
  end

  def options
    return if ["lint", "format", "print", "highlight", "lsp"].include?(@command)

    option_parser.parse!(@args)
  end

  private

  def ci?
    ENV["CI"] == "true" || ENV.key?("GITHUB_ACTIONS") || ENV.key?("BUILDKITE") || ENV.key?("JENKINS_URL") || ENV.key?("CIRCLECI") || ENV.key?("TRAVIS")
  end

  def find_node_binary(name)
    local_bin = File.join(Dir.pwd, "node_modules", ".bin", name)
    return local_bin if File.executable?(local_bin)

    path_result = `which #{name} 2>/dev/null`.strip
    return path_result unless path_result.empty?

    nil
  end

  def run_actionview_command
    subcommand = @args[1]
    @file = @args[2]

    target_path = @file ? File.expand_path(@file) : Dir.pwd
    target_directory = File.directory?(target_path) ? target_path : File.dirname(target_path)
    config = Herb::Configuration.new(target_directory)

    if !(subcommand == "help" || subcommand.nil?) && (config.framework != "actionview")
      project = config.project_root || target_directory
      abort <<~MESSAGE
        Herb also works outside of ActionView, but the `herb actionview` commands require the project to be explicitly configured for ActionView.

        The project at '#{project}' is not configured to use ActionView (current framework: '#{config.framework}').

        To enable ActionView support, add the following to your `.herb.yml`:

          framework: actionview
      MESSAGE
    end

    case subcommand
    when "check"
      require_relative "analysis/render_analyzer"

      path = File.expand_path(@file || ".")

      unless File.directory?(path)
        puts "Not a directory: '#{path}'."
        exit(1)
      end

      analyzer = Herb::Analysis::RenderAnalyzer.new(path)
      has_issues = analyzer.check!

      exit(has_issues ? 1 : 0)
    when "graph"
      require_relative "analysis/render_analyzer"

      path = @file || "."

      unless File.directory?(path) || File.file?(path)
        puts "Not a file or directory: '#{path}'."
        exit(1)
      end

      path = File.expand_path(path)
      project_root = File.directory?(path) ? path : config.project_root&.to_s || File.dirname(path)
      analyzer = Herb::Analysis::RenderAnalyzer.new(project_root)

      if File.file?(path)
        analyzer.graph_file!(path)
      else
        analyzer.graph!
      end

      exit(0)
    when "dependencies"
      require_relative "analysis/template_dependencies"

      path = @file || "."
      path = File.expand_path(path)

      if File.file?(path)
        project_root = config.project_root&.to_s || File.dirname(path)
        dep_analyzer = Herb::Analysis::TemplateDependencies.new(project_root)
        dep_analyzer.scan_helpers!
        result = dep_analyzer.analyze(path)
        relative = Pathname.new(path).relative_path_from(project_root).to_s
        is_entry_point = !File.basename(path).start_with?("_")

        puts ""
        puts " #{bold("Herb")} \u{1f33f} #{dimmed("v#{Herb::VERSION}")}"
        puts ""
        puts " #{cyan(relative)} #{dimmed(is_entry_point ? "(entry point)" : "(partial)")}"
        puts ""

        print_dependency_result(result)

        if is_entry_point && result.instance_variables.any?
          puts " #{bold("State flow")} #{dimmed("(which templates are affected by each state change)")}"
          puts ""

          result.instance_variables.each do |ivar|
            affected = dep_analyzer.affected_templates(path, ivar)
            short = affected.map { |f| Pathname.new(f).relative_path_from(project_root).to_s }

            puts "   #{yellow(ivar)} #{dimmed("(#{short.size} #{short.size == 1 ? "template" : "templates"})")}"
            short.each { |f| puts "     #{dimmed(f)}" }
            puts ""
          end

          index = dep_analyzer.dependency_index(path)

          if index.any?
            puts " #{bold("Node index")} #{dimmed("(which DOM nodes are affected by each state change)")}"
            puts ""

            index.each do |state, nodes|
              puts "   #{yellow(state)} #{dimmed("(#{nodes.size} #{nodes.size == 1 ? "node" : "nodes"})")}"

              nodes.each_with_index do |n, i|
                connector = i == nodes.size - 1 ? "\u2514\u2500\u2500" : "\u251c\u2500\u2500"
                attr = n[:attribute] ? " #{dimmed("attr=#{n[:attribute]}")}" : ""
                puts "     #{connector} #{dimmed("[#{n[:node_path].join(",")}]")} #{n[:type]}#{attr} #{dimmed(one_line(n[:expression], 60))}"
              end

              puts ""
            end
          end
        end
      elsif File.directory?(path)
        require_relative "analysis/render_analyzer"

        dep_analyzer = Herb::Analysis::TemplateDependencies.new(path)
        dep_analyzer.scan_helpers!

        render_analyzer = Herb::Analysis::RenderAnalyzer.new(path)
        erb_files = render_analyzer.send(:find_erb_files)

        puts ""
        puts " #{bold("Herb")} \u{1f33f} #{dimmed("v#{Herb::VERSION}")}"
        puts ""
        puts dimmed(" Analyzing dependencies in #{erb_files.size} files...")
        puts ""

        erb_files.each do |file|
          result = dep_analyzer.analyze(file)
          relative = Pathname.new(file).relative_path_from(path).to_s

          next if result.instance_variables.empty? && result.constants.empty? && result.unknown_calls.empty?

          puts " #{cyan(relative)}"
          puts "   #{dimmed("state:")} #{result.instance_variables.join(", ")}" if result.instance_variables.any?
          puts "   #{dimmed("constants:")} #{result.constants.join(", ")}" if result.constants.any?
          puts "   #{dimmed("locals declared:")} #{result.locals_declared.join(", ")}" if result.locals_declared.any?
          puts "   #{dimmed("locals received:")} #{result.locals_received.keys.join(", ")}" if result.locals_received.any?
          puts "   #{dimmed("unknown:")} #{result.unknown_calls.join(", ")}" if result.unknown_calls.any?
          puts ""
        end
      else
        puts "Not a file or directory: '#{path}'."
        exit(1)
      end

      exit(0)
    when "flow"
      actionview_flow(config)
      exit(0)
    when "context"
      actionview_context(config)
      exit(0)
    when "signature"
      actionview_signature(config)
      exit(0)
    when "render"
      @file = @args[2]
      actionview_render
    when nil, "help"
      puts <<~HELP
        Herb ActionView Commands

        Usage:
          bundle exec herb actionview [subcommand] [options]

        Subcommands:
          check [path]          Check render calls and flag dependency warnings
          graph [path]          Show render dependency graph for a project or file
          dependencies [path]   Show template dependency manifest (state, locals, helpers)
          flow <file> <state>   Trace one piece of state through every partial it reaches
          context <partial>     Show what a partial is always, sometimes, or never rendered inside
          signature <partial>   Show the strict locals a partial receives across every call site
          render [file]         Render ERB template using ActionView helpers

        Examples:
          bundle exec herb actionview check
          bundle exec herb actionview graph
          bundle exec herb actionview graph app/views/posts/show.html.erb
          bundle exec herb actionview dependencies app/views/posts/show.html.erb
          bundle exec herb actionview dependencies
          bundle exec herb actionview flow app/views/posts/show.html.erb @post
          bundle exec herb actionview context app/views/posts/_card.html.erb
          bundle exec herb actionview signature app/views/posts/_card.html.erb
          bundle exec herb actionview render app/views/posts/show.html.erb

      HELP
      exit(0)
    else
      puts "Unknown actionview subcommand: '#{subcommand}'"
      puts "Run 'herb actionview help' for available subcommands."
      exit(1)
    end
  end

  def print_dependency_result(result)
    if result.instance_variables.any?
      puts " #{bold("Instance variables")} #{dimmed("(state)")}"
      result.instance_variables.each { |v| puts "   #{v}" }
      puts ""
    end

    if result.constants.any?
      puts " #{bold("Constants")}"
      result.constants.each { |c| puts "   #{c}" }
      puts ""
    end

    if result.locals_declared.any?
      puts " #{bold("Locals declared")} #{dimmed("(strict locals)")}"
      result.locals_declared.each { |l| puts "   #{l}" }
      puts ""
    end

    if result.locals_received.any?
      puts " #{bold("Locals received")} #{dimmed("(from render calls)")}"
      result.locals_received.each { |name, value| puts "   #{name} #{dimmed("\u2190")} #{value}" }
      puts ""
    end

    if result.helper_calls.any?
      puts " #{bold("Helper calls")} #{dimmed("(known)")}"
      result.helper_calls.each { |h| puts "   #{dimmed(h)}" }
      puts ""
    end

    return unless result.unknown_calls.any?

    puts " #{bold("Unknown calls")}"
    result.unknown_calls.each { |u| puts "   #{yellow(u)}" }
    puts ""
  end

  def actionview_project_index(config)
    require_relative "analysis/project_index"

    unless @file
      puts "Please provide a partial path."
      exit(1)
    end

    path = File.expand_path(@file)

    unless File.file?(path)
      puts "Not a file: '#{path}'."
      exit(1)
    end

    project_root = config.project_root&.to_s || File.dirname(path)
    project = Herb::Analysis::ProjectIndex.new(project_root)
    project.index_all

    [project, path, project_root]
  end

  def actionview_header(path, project_root)
    relative = Pathname.new(path).relative_path_from(Pathname.new(project_root)).to_s

    puts ""
    puts " #{bold("Herb")} \u{1f33f} #{dimmed("v#{Herb::VERSION}")}"
    puts ""
    puts " #{cyan(relative)}"
    puts ""
  end

  def verdict_marker(verdict)
    case verdict
    when :always then green("\u2713")
    when :never  then dimmed("\u2717")
    when :mixed  then yellow("~")
    else dimmed("?")
    end
  end

  def actionview_flow(config)
    require_relative "analysis/template_dependencies"

    @file = @args[2]
    state = @args[3]

    unless @file
      puts "Please provide a template path."
      puts "Example: herb actionview flow app/views/posts/show.html.erb @post"
      exit(1)
    end

    path = File.expand_path(@file)

    unless File.file?(path)
      puts "Not a file: '#{path}'."
      exit(1)
    end

    project_root = config.project_root&.to_s || File.dirname(path)
    dependencies = Herb::Analysis::TemplateDependencies.new(project_root)
    dependencies.scan_helpers!

    result = dependencies.analyze(path)
    available = (result.instance_variables + result.constants).sort

    unless state
      actionview_header(path, project_root)
      print_available_state(dependencies, path, available, project_root)
      exit(0)
    end

    flow = dependencies.state_flow(path, state)

    actionview_header(path, project_root)

    unless flow
      puts " #{dimmed("'#{state}' is not read by this template.")}"
      puts ""

      print_available_state(dependencies, path, available, project_root)

      exit(1)
    end

    puts " #{bold("State flow")} #{dimmed("for #{yellow(state)}")}"
    puts ""

    print_flow_node(flow, project_root, "", true, true)

    puts ""
  end

  def print_available_state(dependencies, path, available, project_root)
    if available.empty?
      puts " #{dimmed("This template does not read any instance variables or constants.")}"
      puts ""

      return
    end

    relative = Pathname.new(path).relative_path_from(Pathname.new(project_root)).to_s

    puts " #{bold("Available state")} #{dimmed("(#{available.size} in this template)")}"
    puts ""

    available.each do |name|
      affected = dependencies.affected_templates(path, name)
      reach = affected.size <= 1 ? dimmed("this template only") : dimmed("#{affected.size} templates")

      puts "   #{yellow(name)} #{reach}"
    end

    puts ""
    puts " #{dimmed("Trace one with:")}"
    puts "   #{dimmed("herb actionview flow #{relative} #{available.first}")}"
    puts ""
  end

  def nesting_depths(nodes)
    stack = [] #: Array[Array[Integer]]

    nodes.map do |node|
      path = node[:node_path] || []

      stack.pop while stack.any? && !path_contains?(stack.last, path)

      depth = stack.size
      stack.push(path)

      depth
    end
  end

  def path_contains?(outer, inner)
    outer.length < inner.length && inner[0, outer.length] == outer
  end

  def one_line(expression, limit = 72)
    text = expression.to_s.gsub(/\s+/, " ").strip

    text.length > limit ? "#{text[0, limit - 1]}\u2026" : text
  end

  def print_flow_node(node, project_root, prefix, last, root)
    puts " #{prefix}\u2502" unless root

    relative = Pathname.new(node.file).relative_path_from(Pathname.new(project_root)).to_s
    connector = if root
                  ""
                else
                  last ? "\u2514\u2500\u2500 " : "\u251c\u2500\u2500 "
                end
    carried = node.names.map { |name| yellow(name) }.join(", ")

    via = if node.via&.any?
            dimmed(" \u2190 #{node.via.map { |name, expression| "#{name}: #{expression}" }.join(", ")}")
          else
            ""
          end

    puts " #{prefix}#{connector}#{cyan(relative)} #{dimmed("[")}#{carried}#{dimmed("]")}#{via}"

    child_prefix = if root
                     prefix
                   else
                     prefix + (last ? "    " : "\u2502   ")
                   end

    depths = nesting_depths(node.nodes)

    node.nodes.each_with_index do |affected, index|
      nesting = "  " * depths[index]

      puts " #{child_prefix}#{nesting}#{dimmed("\u00b7")} #{affected[:type]} #{dimmed(one_line(affected[:expression]))} #{dimmed("(#{affected[:location]})")}"
    end

    node.children.each_with_index do |child, index|
      print_flow_node(child, project_root, child_prefix, index == node.children.size - 1, false)
    end
  end

  def actionview_context(config)
    @file = @args[2]
    project, path, project_root = actionview_project_index(config)

    actionview_header(path, project_root)

    context = project.graph.context_of(path)
    callers = project.graph.callers_of(path)

    if callers.empty?
      puts " #{dimmed("Not rendered by any template.")}"
      puts ""
      exit(0)
    end

    puts " #{bold("Rendered inside")} #{dimmed("(#{context.chains.size} #{context.chains.size == 1 ? "path" : "paths"})")}"
    puts ""

    context.chains.each_with_index do |chain, index|
      connector = index == context.chains.size - 1 ? "\u2514\u2500\u2500" : "\u251c\u2500\u2500"
      trail = chain.tags.any? ? chain.tags.join(dimmed(" \u203a ")) : dimmed("(top level)")
      times = chain.occurrences > 1 ? dimmed(" \u00d7#{chain.occurrences}") : ""

      puts "   #{connector} #{trail}#{times}"
    end

    puts ""

    unless context.resolved
      puts " #{yellow("Some call sites could not be resolved, so 'never' is reported as unknown.")}"
      puts ""
    end

    tags = context.chains.flat_map(&:tags).uniq.sort

    return if tags.empty?

    puts " #{bold("Verdicts")}"
    puts ""

    tags.each do |tag|
      verdict = context.ancestor_verdict([], tag)

      puts "   #{verdict_marker(verdict)} #{tag} #{dimmed(verdict.to_s)}"
    end

    puts ""
  end

  def actionview_signature(config)
    @file = @args[2]
    project, path, project_root = actionview_project_index(config)

    actionview_header(path, project_root)

    signature = project.graph.infer_signature(path)
    declaration = project.partials.declaration_for_file(path)

    if signature.call_site_count.zero?
      puts " #{dimmed("Not rendered by any template, so there is nothing to infer.")}"
      puts ""
      exit(0)
    end

    puts " #{bold("Inferred")} #{dimmed("(from #{signature.call_site_count} #{signature.call_site_count == 1 ? "call site" : "call sites"})")}"
    puts ""
    puts "   #{signature.strict_locals_declaration}"
    puts ""

    if declaration&.has_declaration
      puts " #{bold("Declared")}"
      puts ""
      puts "   #{dimmed("required")} #{declaration.required_locals.join(", ")}" if declaration.required_locals.any?
      puts "   #{dimmed("optional")} #{declaration.optional_locals.join(", ")}" if declaration.optional_locals.any?
      puts "   #{dimmed("keyword rest")} #{declaration.has_keyword_rest}"
      puts ""

      declared = declaration.required_locals + declaration.optional_locals
      passed = signature.locals.map(&:name)

      undeclared = passed - declared
      unused = declared - passed

      if undeclared.any? && !declaration.has_keyword_rest
        puts " #{yellow("Passed but not declared:")} #{undeclared.join(", ")}"
        puts ""
      end

      if unused.any?
        puts " #{dimmed("Declared but never passed:")} #{unused.join(", ")}"
        puts ""
      end
    else
      puts " #{dimmed("This partial does not declare strict locals yet.")}"
      puts ""
    end
  end

  def actionview_render
    require "action_view"

    source = file_content

    lookup_context = ActionView::LookupContext.new([])
    view = ActionView::Base.with_empty_template_cache.new(lookup_context, {}, nil)
    handler = ActionView::Template::Handlers::ERB.new

    template = ActionView::Template.new(
      source,
      @file || "(eval)",
      handler,
      locals: [],
      format: :html
    )

    rendered = template.render(view, {})

    if json
      puts({ success: true, output: rendered, source: source }.to_json)
    elsif silent
      puts "Success"
    else
      puts rendered
    end

    exit(0)
  rescue LoadError
    puts "Error: ActionView is required for 'herb actionview render'."
    puts ""
    puts "Add it to your Gemfile:"
    puts "  gem 'actionview'"
    puts ""
    puts "Or install it directly:"
    puts "  gem install actionview"
    exit(1)
  rescue StandardError => e
    if json
      puts({ success: false, error: e.message, source: source }.to_json)
    elsif silent
      puts "Failed"
    else
      puts "Error: #{e.class}: #{e.message}"
      puts e.backtrace.first(5).map { |line| "  #{line}" }.join("\n")
    end

    exit(1)
  end

  def node_available?
    system("which node > /dev/null 2>&1")
  end

  def run_node_tool(binary_name, package_name)
    unless node_available?
      warn "Error: Node.js is required to run 'herb #{@command}'."
      warn ""
      warn "Install the tool:"
      warn "  npm install #{package_name}"
      warn "  yarn add #{package_name}"
      warn "  pnpm add #{package_name}"
      warn "  bun add #{package_name}"
      warn ""
      warn "Or install Node.js from https://nodejs.org"
      exit 1
    end

    exec(*node_tool_command(binary_name, package_name, @args[1..]))
  end

  def node_tool_command(binary_name, package_name, arguments)
    binary = find_node_binary(binary_name)
    node_version = `node --version 2>/dev/null`.strip

    command_parts = if binary
                      [binary, *arguments]
                    else
                      ["npx", package_name, *arguments]
                    end

    escaped_command = command_parts.map { |arg| arg.include?(" ") ? "\"#{arg}\"" : arg }.join(" ")

    warn "Node.js: #{node_version}"
    warn "Running: #{escaped_command}"
    warn ""

    command_parts
  end

  def print_error_summary(errors)
    puts
    puts white("#{bold(red("Errors"))} #{dimmed("(#{errors.size} total)")}")
    puts

    errors.each_with_index do |error, index|
      error_type = error.error_name
      error_location = format_location_for_copy(error.location)
      error_message = error.message

      puts white("  #{bold("#{index + 1}.")} #{bold(red(error_type))} #{dimmed("at #{error_location}")}")
      puts white("     #{error_message}")
      puts unless index == errors.size - 1
    end
  end

  def format_location_for_copy(location)
    line = location.start.line
    column = location.start.column

    if @file
      "#{@file}:#{line}:#{column}"
    else
      "#{line}:#{column}"
    end
  end

  def generate_report
    unless @file
      puts "Usage: herb report <file>"
      exit(1)
    end

    unless File.file?(@file)
      puts "File not found: #{@file}"
      exit(1)
    end

    project = Herb::Project.new(File.dirname(@file))
    project.file_paths = [File.expand_path(@file)]
    project.no_log_file = true
    project.no_timing = true
    project.silent = true
    project.validate_ruby = true

    original_stdout = $stdout
    $stdout = StringIO.new
    begin
      project.analyze!
    ensure
      $stdout = original_stdout
    end

    project.print_file_report(@file)
  end

  def dev_stop
    require_relative "dev/runner"
    Herb::Dev::Runner.new.stop
  end

  def dev_restart
    require_relative "dev/runner"
    Herb::Dev::Runner.new(path: @file || ".", host: host, port: port).restart
  end

  def dev_status
    require_relative "dev/runner"
    Herb::Dev::Runner.new.status
  end

  def run_dev_server
    require_relative "dev/runner"
    Herb::Dev::Runner.new(path: @file || ".", host: host, port: port).run
  end

  def diff_files
    old_file = @args[1]
    new_file = @args[2]

    if old_file.nil? || new_file.nil?
      puts "Usage: herb diff <old_file> <new_file> [options]"
      exit(1)
    end

    unless File.exist?(old_file)
      puts "File doesn't exist: #{old_file}"
      exit(1)
    end

    unless File.exist?(new_file)
      puts "File doesn't exist: #{new_file}"
      exit(1)
    end

    old_content = File.read(old_file)
    new_content = File.read(new_file)

    diff_result = Herb.diff(old_content, new_content)

    if json
      require "json"
      puts JSON.pretty_generate(diff_result.to_hash)
    elsif diff_result.identical?
      puts "Trees are identical."
    else
      operations = diff_result.operations
      puts "#{operations.size} difference#{"s" unless operations.size == 1} found:\n\n"

      operations.each_with_index do |operation, index|
        puts "  #{index + 1}. #{operation.type} at path [#{operation.path.join(", ")}]"

        if operation.old_node
          puts "     old: #{operation.old_node.type}"
        end

        if operation.new_node
          puts "     new: #{operation.new_node.type}"
        end

        puts
      end
    end

    exit(0)
  end

  def scoped_style_visitor
    require_relative "engine/scoped_style/visitor"
    Herb::Dependencies.ensure_installed("lightningcss")

    Herb::Engine::ScopedStyle::Visitor.new
  end

  def css_inliner_visitor
    require_relative "engine/css_inliner/visitor"
    Herb::Dependencies.ensure_installed("css_inline")

    Herb::Engine::CSSInliner::Visitor.new(stylesheets: inline_css)
  end

  def optimize_visitor
    require_relative "engine/visitors/optimize_visitor"

    Herb::Engine::OptimizeVisitor.new
  end

  def compile_template
    require_relative "engine"

    begin
      source = file_content
      options = {}

      slot_mode = slots || Herb::Engine::Slots::Visitor.directive_mode(source)
      slot_visitor = Herb::Engine::Slots::Visitor.new(mode: slot_mode) if slot_mode
      visitors = []

      visitors << slot_visitor if slot_visitor
      visitors << scoped_style_visitor if scoped_styles
      visitors << css_inliner_visitor if inline_css
      visitors << optimize_visitor if optimize

      options[:filename] = @file if @file
      options[:escape] = no_escape ? false : true
      options[:freeze] = true if freeze
      options[:parser_options] = (options[:parser_options] || {}).merge(strict: strict.nil? || strict)

      if debug
        options[:debug] = true
        options[:debug_filename] = @file if @file
      end

      options[:trim] = false if no_trim
      options[:validate_ruby] = true
      options[:visitors] = visitors unless visitors.empty?

      engine = Herb::Engine.new(source, options)

      print_warnings(slot_visitor&.warnings || []) unless json

      if json
        result = {
          success: true,
          source: engine.src,
          filename: engine.filename,
          bufvar: engine.bufvar,
          strict: options[:parser_options][:strict],
        }

        puts result.to_json
      elsif silent
        puts "Success"
      else
        puts engine.src
      end

      exit(0)
    rescue Herb::Engine::InvalidRubyError => e
      if json
        result = {
          success: false,
          error: e.message,
          source: e.compiled_source,
          filename: @file,
        }
        puts result.to_json
      elsif silent
        puts "Failed"
      else
        puts e.compiled_source if e.compiled_source
        puts
        puts e.formatted_errors(highlight: Herb::Colors.enabled?) || e.message
      end

      exit(1)
    rescue Herb::Engine::CompilationError => e
      if json
        result = {
          success: false,
          error: e.message,
          filename: @file,
        }
        puts result.to_json
      elsif silent
        puts "Failed"
      else
        puts e.formatted_errors(highlight: Herb::Colors.enabled?) || e.message
      end

      exit(1)
    rescue StandardError => e
      if json
        result = {
          success: false,
          error: "Unexpected error: #{e.class}: #{e.message}",
          filename: @file,
        }
        puts result.to_json
      elsif silent
        puts "Failed"
      else
        puts "Unexpected error: #{e.class}: #{e.message}"
        puts e.backtrace.first(5).join("\n") unless silent
      end

      exit(1)
    end
  end

  def show_parked_branches
    require_relative "engine"

    path = @file || "."
    directory = path != "-" && File.directory?(path)

    if path != "-" && !directory && !File.file?(path)
      puts "Not a file or directory: '#{path}'."
      exit(1)
    end

    templates = if directory
                  root = File.expand_path(path)

                  Herb::Configuration.new(root).find_files(root).map { |file| [file.delete_prefix("#{Dir.pwd}/"), read_template(file)] }
                else
                  [[path, path == "-" ? file_content : read_template(path)]]
                end

    templates = templates.filter_map { |file, source|
      next [file, source, nil] if source.is_a?(StandardError)

      begin
        mode = slots || Herb::Engine::Slots::Visitor.directive_mode(source)
      rescue ArgumentError => e
        next [file, e, nil]
      end

      [file, source, mode] if !directory || mode == :client
    }

    failed = false
    picked = 0

    entries = templates.map do |file, source, mode|
      raise source if source.is_a?(StandardError)

      parked = mode == :client ? parked_branches_for(file, source) : []
      picked += parked.select { |branch| branch.static? && branch.picked_on_server? }.map(&:slot_index).uniq.size

      if json
        { file: file, mode: mode, parked: parked.map { |branch| branch.to_entry(source) } }
      else
        parked_branches_text(file, source, mode, parked)
      end
    rescue Herb::Engine::CompilationError, StandardError => e
      failed = true
      next { file: file, mode: mode, error: e.message } if json

      message = e.respond_to?(:formatted_errors) ? (e.formatted_errors(highlight: Herb::Colors.enabled?) || e.message) : e.message

      "#{bold(file.to_s)}\n\n#{message}\n"
    end

    if json
      puts((directory ? entries : entries.first).to_json)
    elsif templates.empty?
      puts "No templates declare `herb:slots client` in '#{path}'. Pass `--slots client` to preview them in client mode."
    else
      puts entries.map(&:chomp).join("\n\n")

      if directory
        puts
        client = templates.count { |_, _, mode| mode == :client }

        puts "#{client} #{client == 1 ? "template" : "templates"} in client mode, #{picked} #{picked == 1 ? "conditional" : "conditionals"} picked on the server."
      end
    end

    exit(failed ? 1 : 0)
  end

  def read_template(file)
    File.read(file)
  rescue SystemCallError => e
    e
  end

  def parked_branches_for(file, source)
    visitor = Herb::Engine::Slots::Visitor.new(mode: :client)

    Herb::Engine.new(source, filename: file, visitors: [visitor])

    visitor.parked_branches
  end

  def parked_branches_text(file, source, mode, parked)
    lines = [bold(file.to_s), ""]

    if mode != :client
      reason = mode == :server ? "`herb:slots server` parks no branches." : "No `herb:slots` directive."
      lines << "  #{reason} Pass `--slots client` to preview client mode."

      return lines.join("\n")
    end

    groups = parked.select(&:static?).group_by(&:slot_index).values

    if groups.empty?
      lines << "  No branches park static markup."

      return lines.join("\n")
    end

    groups.each do |group|
      first = group.fetch(0)

      lines << "  #{bold("Line #{first.head_line}")}  #{parked_label(group)}"
      lines << ""
      lines << "    #{dimmed(first.head_in(source).to_s)}" if first.head&.start != first.tag&.start

      group.each do |branch|
        lines << "    #{branch.tag_in(source)}"
        lines.concat(branch.display.lines.map { |line| "      #{line.chomp}" })
      end

      lines << ""
    end

    conditionals = groups.count { |group| group.fetch(0).conditional? }

    if conditionals.positive?
      server = groups.count { |group| group.fetch(0).picked_on_server? }
      lines << "  #{server} #{server == 1 ? "conditional" : "conditionals"} picked on the server, #{conditionals - server} picked by `herb:state`."
    end

    lines.join("\n")
  end

  def parked_label(group)
    branch = group.fetch(0)

    return yellow("component content and fallback, every visitor receives both") if branch.type == :fragment && group.size > 1
    return yellow("component content, every visitor receives it") if branch.type == :fragment
    return yellow("fallback, every visitor receives it") if branch.type == :fallback
    return dimmed("item markup, sent even when the collection renders no items") unless branch.conditional?
    return green("picked by `herb:state` on the client") if branch.state

    yellow("picked on the server, every visitor receives every branch")
  end

  def print_warnings(warnings)
    return if warnings.empty?

    $stderr.puts

    warnings.each do |warning|
      location = [@file, warning.location&.start&.line, warning.location&.start&.column].compact.join(":")

      warn "#{bold(yellow("warning"))}: #{warning.message}"
      warn "  #{dimmed(location)}"
      warn "  #{dimmed(warning.expression.to_s)}" if warning.respond_to?(:expression) && warning.expression
      $stderr.puts
    end
  end

  def render_template
    require_relative "engine"

    begin
      source = file_content
      options = {}

      slot_mode = slots || Herb::Engine::Slots::Visitor.directive_mode(source)
      slot_visitor = Herb::Engine::Slots::Visitor.new(mode: slot_mode) if slot_mode

      options[:filename] = @file if @file
      options[:escape] = no_escape ? false : true
      options[:freeze] = true if freeze
      options[:parser_options] = (options[:parser_options] || {}).merge(strict: strict.nil? || strict)

      if debug
        options[:debug] = true
        options[:debug_filename] = @file if @file
      end

      options[:trim] = false if no_trim

      visitors = []
      visitors << slot_visitor if slot_visitor
      visitors << scoped_style_visitor if scoped_styles
      visitors << css_inliner_visitor if inline_css
      visitors << optimize_visitor if optimize
      options[:visitors] = visitors unless visitors.empty?

      engine = Herb::Engine.new(source, options)
      compiled_code = engine.src

      rendered_output = eval(compiled_code)

      print_warnings(slot_visitor&.warnings || []) unless json

      if json
        result = {
          success: true,
          output: rendered_output,
          filename: engine.filename,
          strict: options[:parser_options][:strict],
        }

        result[:slots] = slot_visitor.schema if slot_visitor

        puts result.to_json
      elsif silent
        puts "Success"
      else
        puts rendered_output
      end

      exit(0)
    rescue Herb::Engine::CompilationError => e
      if json
        result = {
          success: false,
          error: e.message,
          filename: @file,
        }
        puts result.to_json
      elsif silent
        puts "Failed"
      else
        puts e.formatted_errors(highlight: Herb::Colors.enabled?) || e.message
      end

      exit(1)
    rescue StandardError => e
      if json
        result = {
          success: false,
          error: "Unexpected error: #{e.class}: #{e.message}",
          filename: @file,
        }
        puts result.to_json
      elsif silent
        puts "Failed"
      else
        puts "Unexpected error: #{e.class}: #{e.message}"
        puts e.backtrace.first(5).join("\n") unless silent
      end

      exit(1)
    end
  end

  def show_config
    path = @file || "."
    config = Herb::Configuration.load(path)

    if tool
      show_tool_config(config, path)
    else
      show_general_config(config, path)
    end
  end

  def upgrade_project
    path = @args[1] || "."
    abort("Not a directory: '#{path}'.") unless File.directory?(path)

    Dir.chdir(path) do
      sync = config_sync(".")
      synced = upgrade_settings(sync)
      upgraded = upgrade_linter(sync)

      exit(synced && upgraded ? 0 : 1)
    end
  rescue Herb::Configuration::Sync::Error => e
    abort(e.message)
  end

  def upgrade_settings(sync)
    print_applied_changes(sync, sync.apply)

    true
  rescue Herb::Configuration::Sync::Error => e
    warn e.message

    false
  end

  def upgrade_linter(sync)
    return true unless sync.version_outdated?

    unless sync.linter_enabled?
      print_applied_changes(sync, sync.upgrade_version)

      return true
    end

    unless node_available?
      warn "Skipped the linter upgrade because it needs Node.js. Install it from https://nodejs.org and run `#{Herb::Configuration::Sync::UPGRADE_COMMAND}` again."

      return false
    end

    $stdout.flush

    system(*node_tool_command("herb-lint", "@herb-tools/linter", ["--upgrade"])) || false
  end

  def sync_config
    sync = config_sync(@args[2])

    print_applied_changes(sync, sync.apply)
    print_version_hint(sync)
  rescue Herb::Configuration::Sync::Error => e
    abort(e.message)
  end

  def check_config
    sync = config_sync(@args[2])
    changes = sync.changes

    if changes.empty?
      puts "#{green("✓")} #{sync.path} is up to date."
      print_version_hint(sync)
      return
    end

    puts "#{yellow("!")} #{sync.path} is outdated:"
    print_config_changes(changes)
    puts "  #{sync.version_hint}" if sync.version_hint
    puts
    puts "Run `#{Herb::Configuration::Sync::UPGRADE_COMMAND}` to update it."

    exit(1)
  rescue Herb::Configuration::Sync::Error => e
    abort(e.message)
  end

  def print_applied_changes(sync, applied)
    if applied.empty?
      puts "#{green("✓")} #{sync.path} is up to date."
    else
      puts "#{green("✓")} Updated #{sync.path}:"
      print_config_changes(applied)
    end
  end

  def config_sync(path)
    require_relative "configuration/sync"

    path ||= "."

    abort("Not a directory: '#{path}'.") unless File.directory?(path)

    Herb::Configuration::Sync.new(File.expand_path(path))
  end

  def print_version_hint(sync)
    hint = sync.version_hint

    puts "#{yellow("!")} #{hint}. Run `#{Herb::Configuration::Sync::UPGRADE_COMMAND}` to upgrade." if hint
  end

  def print_config_changes(changes)
    changes.each do |change|
      puts "  #{change.name}: #{change.missing? ? "(not set)" : change.current} → #{change.expected} #{dimmed("(from #{change.source})")}"
    end
  end

  def show_general_config(config, path)
    puts bold("Herb Configuration")
    puts
    puts "#{bold("Project root:")} #{config.project_root || "(not found)"}"
    puts "#{bold("Config file:")}  #{config.config_path || "(using defaults)"}"
    puts

    puts bold("Include patterns:")
    config.file_include_patterns.each { |p| puts "  #{green("+")} #{p}" }
    puts

    puts bold("Exclude patterns:")
    config.file_exclude_patterns.each { |p| puts "  #{red("-")} #{p}" }
    puts

    all_matched = find_all_matching_files(path, config.file_include_patterns)
    included_files = config.find_files(path)
    excluded_files = all_matched - included_files

    puts bold("Files (#{included_files.size} included, #{excluded_files.size} excluded):")
    puts

    show_file_lists(included_files, excluded_files, path, config.file_exclude_patterns)

    puts
    puts dimmed("Tip: Use --tool linter or --tool formatter to see tool-specific configuration")
  end

  def show_tool_config(config, path)
    unless [:linter, :formatter].include?(tool)
      puts red("Unknown tool: #{tool}")
      puts "Valid tools: linter, formatter"
      exit(1)
    end

    tool_config = config.send(tool)
    include_patterns = config.include_patterns_for(tool)
    exclude_patterns = config.exclude_patterns_for(tool)

    puts bold("Herb Configuration for #{tool.to_s.capitalize}")
    puts
    puts "#{bold("Project root:")} #{config.project_root || "(not found)"}"
    puts "#{bold("Config file:")}  #{config.config_path || "(using defaults)"}"
    puts

    if tool_config["enabled"] == false
      puts yellow("⚠ #{tool.to_s.capitalize} is disabled in configuration")
      puts
    end

    puts bold("Include patterns (files + #{tool}):")
    include_patterns.each { |p| puts "  #{green("+")} #{p}" }
    puts

    puts bold("Exclude patterns (files + #{tool}):")
    exclude_patterns.each { |p| puts "  #{red("-")} #{p}" }
    puts

    all_matched = find_all_matching_files(path, include_patterns)
    included_files = config.find_files_for_tool(tool, path)
    excluded_files = all_matched - included_files

    puts bold("Files for #{tool} (#{included_files.size} included, #{excluded_files.size} excluded):")
    puts

    show_file_lists(included_files, excluded_files, path, exclude_patterns)
  end

  def show_file_lists(included_files, excluded_files, path, exclude_patterns)
    expanded_path = File.expand_path(path)

    if included_files.any?
      puts "  #{bold(green("Included:"))}"
      included_files.each do |f|
        relative = f.sub("#{expanded_path}/", "")
        puts "    #{green("✓")} #{relative}"
      end
      puts
    end

    return unless excluded_files.any?

    puts "  #{bold(red("Excluded:"))}"
    excluded_files.each do |f|
      relative = f.sub("#{expanded_path}/", "")
      reason = find_exclude_reason(relative, exclude_patterns)
      puts "    #{red("✗")} #{relative} #{dimmed("(#{reason})")}"
    end
  end

  def find_all_matching_files(path, include_patterns)
    expanded_path = File.expand_path(path)
    include_patterns.flat_map do |pattern|
      Dir[File.join(expanded_path, pattern)]
    end.uniq
  end

  def find_exclude_reason(relative_path, exclude_patterns)
    exclude_patterns.find do |pattern|
      File.fnmatch?(pattern, relative_path, File::FNM_PATHNAME)
    end || "excluded"
  end

  def print_version
    puts Herb.version
    exit(0)
  end
end
