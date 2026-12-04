# frozen_string_literal: true

$LOAD_PATH.unshift File.expand_path("../../../lib", __dir__)
$LOAD_PATH.unshift File.expand_path("../lib", __dir__) unless $LOAD_PATH.any? { |path| path.end_with?("rubocop-herb/lib") }

require "json"
require "optparse"
require "rubocop/herb"

module RuboCopHerbBenchmark
  module Fixtures
    HTML_ONLY = <<~ERB
      <section class="static-page">
        <h1>Welcome</h1>
        <p>This template contains only HTML and an ERB comment.</p>
        <%# static partial with no Ruby expressions %>
        <ul>
          <li>First item</li>
          <li>Second item</li>
          <li>Third item</li>
        </ul>
      </section>
    ERB

    ASCII = <<~ERB
      <section class="dashboard">
        <h1><%= @title %></h1>
        <p>Welcome back, <%= user.name %> (<%= count + 1 %> notifications)</p>
        <% if admin? %>
          <div class="admin-panel">
            <span>Admin Controls</span>
            <%= link_to 'Settings', admin_settings_path, class: 'btn' %>
          </div>
        <% else %>
          <div class="user-panel">
            <span>Standard Account</span>
          </div>
        <% end %>
        <ul class="items">
          <% items.each do |item| %>
            <li data-id="<%= item.id %>">
              <strong><%= item.title %></strong>
              <span><%= item.summary %></span>
            </li>
          <% end %>
        </ul>
        <%= form_with model: @post do |form| %>
          <div class="field">
            <%= form.label :title %>
            <%= form.text_field :title, class: 'title' %>
          </div>
          <div class="field">
            <%= form.label :body %>
            <%= form.text_area :body, rows: 5 %>
          </div>
          <%= form.submit 'Save' %>
        <% end %>
        <% case status %>
        <% when :open %>
          <p>Open</p>
        <% when :closed %>
          <p>Closed</p>
        <% end %>
        <% value = compute_total(items) %>
        <footer><%= value %></footer>
      </section>
    ERB

    UTF8 = ASCII
           .sub("Welcome back", "Bienvenue à Café")
           .sub("Admin Controls", "Contrôles d'administration ✨")
           .sub("Standard Account", "Compte standard — résumé")
           .sub("Open", "Ouvert ✓")
           .sub("Closed", "Fermé ✗")
           .freeze

    DIRECTIVES = <<~ERB.freeze
      <%# rubocop:disable Layout/SpaceAroundOperators %>
      <p>Café <%= x=1 %></p>
      <%# rubocop:enable Layout/SpaceAroundOperators %>
      <% # rubocop:disable Style/StringLiterals %>
      <p><%= "hello" %></p>
      <% # rubocop:enable Style/StringLiterals %>
      <%= y = 2 %> <%# rubocop:disable Layout/SpaceAroundOperators %>
      #{ASCII}
    ERB

    OFFENSES = <<~ERB
      <div class="card">
        <h1><%= @title %></h1>
        <% if user.active? %>
          <% total=0 %>
          <% items.each do |item| %>
            <% total+=item.price %>
            <p><%= "Item: " + item.name %></p>
          <% end %>
          <p><%= total+1 %></p>
        <% end %>
        <% label = "Done" %>
        <span><%= label %></span>
      </div>
    ERB
  end

  module Report
    def self.format_table(results)
      lines = ["| Case | Median (ms) | Mean (ms) | Iterations/sec |", "| --- | ---: | ---: | ---: |"]
      results.fetch("cases").each do |name, data|
        lines << format(
          "| `%<name>s` | %<median>.4f | %<mean>.4f | %<ips>.1f |",
          name: name, median: data["median_ms"], mean: data["mean_ms"], ips: data["ips"]
        )
      end
      lines.join("\n")
    end

    def self.compare(base_path, head_path, threshold_pct:)
      base_cases = JSON.parse(File.read(base_path)).fetch("cases")
      head_cases = JSON.parse(File.read(head_path)).fetch("cases")
      regressions = []
      lines = ["| Case | Base (ms) | Head (ms) | Change | Status |", "| --- | ---: | ---: | ---: | --- |"]

      head_cases.each do |name, head_data|
        lines << compare_entry(name, base_cases[name], head_data["median_ms"], threshold_pct, regressions)
      end

      [lines.join("\n"), regressions]
    end

    def self.compare_entry(name, base_data, head_ms, threshold_pct, regressions)
      return format("| `%<name>s` | n/a | %<head>.4f | n/a | new |", name: name, head: head_ms) unless base_data

      compare_row(name, base_data["median_ms"], head_ms, threshold_pct, regressions)
    end

    def self.compare_row(name, base_ms, head_ms, threshold_pct, regressions)
      pct = ((head_ms - base_ms) / base_ms) * 100.0
      status = compare_status(name, pct, base_ms / head_ms, threshold_pct, regressions)

      format(
        "| `%<name>s` | %<base>.4f | %<head>.4f | %<pct>+.1f%% | %<status>s |",
        name: name, base: base_ms, head: head_ms, pct: pct, status: status
      )
    end

    def self.compare_status(name, pct, speedup, threshold_pct, regressions)
      if pct > threshold_pct
        regressions << "#{name} regressed by #{format("%+.1f%%", pct)} (threshold: +#{threshold_pct}%)"
        "REGRESSION"
      elsif pct < -5.0
        format("%.2fx faster", speedup)
      else
        "ok"
      end
    end
  end

  module Runner
    SAMPLES = 9
    WARMUP_SECONDS = 0.5

    def self.build_config(config_path = nil)
      default_yml = config_path || File.expand_path("../config/default.yml", __dir__)
      plugin_config = ::RuboCop::ConfigLoader.load_file(default_yml)
      ::RuboCop::ConfigLoader.merge_with_default(plugin_config, "")
    end

    def self.build_processed_source(content, path, config)
      source = ::RuboCop::ProcessedSource.new(content, config.target_ruby_version, File.expand_path(path))
      source.config = config
      source.registry = ::RuboCop::Cop::Registry.global
      source
    end

    def self.now
      Process.clock_gettime(Process::CLOCK_MONOTONIC)
    end

    def self.measure(iterations:, &block)
      warmup_deadline = now + WARMUP_SECONDS
      yield while now < warmup_deadline

      samples = Array.new(SAMPLES) { sample_ms(iterations, &block) }.sort
      median_ms = samples[SAMPLES / 2]

      {
        "median_ms" => median_ms.round(4),
        "mean_ms" => (samples.sum / samples.length).round(4),
        "ips" => (1000.0 / median_ms).round(1),
        "iterations" => iterations,
      }
    end

    def self.sample_ms(iterations, &)
      start = now
      iterations.times(&)
      ((now - start) * 1000.0) / iterations
    end

    def self.run_all(config_path: nil)
      config = build_config(config_path)
      sources = build_sources(config)
      teams = build_teams(config)

      cases = extract_cases(sources).merge(inspect_cases(sources, teams))
      { "ruby" => RUBY_VERSION, "rubocop" => ::RuboCop::Version::STRING, "cases" => cases }
    end

    def self.build_sources(config)
      {
        html_only: build_processed_source(Fixtures::HTML_ONLY, "static.html.erb", config),
        ascii: build_processed_source(Fixtures::ASCII, "example.html.erb", config),
        utf8: build_processed_source(Fixtures::UTF8, "example.html.erb", config),
        directives: build_processed_source(Fixtures::DIRECTIVES, "example.html.erb", config),
        offenses: build_processed_source(Fixtures::OFFENSES, "example.html.erb", config),
      }
    end

    def self.build_teams(config)
      registry = ::RuboCop::Cop::Registry.global
      {
        clean: ::RuboCop::Cop::Team.mobilize(registry, config),
        autocorrect: ::RuboCop::Cop::Team.mobilize(registry, config, autocorrect: true, stdin: ""),
      }
    end

    def self.extract_cases(sources)
      {
        "extract_html_only" => measure(iterations: 20_000) { ::RuboCop::Herb::Plugin.extract_ruby(sources[:html_only]) },
        "extract_ascii" => measure(iterations: 400) { ::RuboCop::Herb::Plugin.extract_ruby(sources[:ascii]) },
        "extract_utf8" => measure(iterations: 400) { ::RuboCop::Herb::Plugin.extract_ruby(sources[:utf8]) },
        "directives" => measure(iterations: 400) do
          ::RuboCop::Herb::Plugin.extract_ruby(sources[:directives]).first[:processed_source].comment_config
        end,
      }
    end

    def self.inspect_cases(sources, teams)
      {
        "inspect_clean" => measure(iterations: 60) do
          extracted = ::RuboCop::Herb::Plugin.extract_ruby(sources[:ascii]).first[:processed_source]
          teams[:clean].investigate(extracted)
        end,
        "inspect_offenses_autocorrect" => measure(iterations: 60) do
          extracted = ::RuboCop::Herb::Plugin.extract_ruby(sources[:offenses]).first[:processed_source]
          teams[:autocorrect].investigate(extracted)
        end,
      }
    end
  end
end

if $PROGRAM_NAME == __FILE__
  options = { threshold: 15.0 }

  OptionParser.new do |parser|
    parser.on("--json PATH", "Write JSON benchmark results to PATH") { |path| options[:json] = path }
    parser.on("--config PATH", "Path to plugin default.yml config") { |path| options[:config] = path }
    parser.on("--compare BASE,HEAD", Array, "Compare two JSON result files") { |paths| options[:compare] = paths }
    parser.on("--threshold PCT", Float, "Fail if any case regresses by more than PCT%") { |pct| options[:threshold] = pct }
  end.parse!

  if options[:compare]
    base_path, head_path = options[:compare]
    table, regressions = RuboCopHerbBenchmark::Report.compare(base_path, head_path, threshold_pct: options[:threshold])
    puts table
    unless regressions.empty?
      warn "\nPerformance regressions detected:\n- #{regressions.join("\n- ")}"
      exit 1
    end
  else
    results = RuboCopHerbBenchmark::Runner.run_all(config_path: options[:config])
    File.write(options[:json], JSON.pretty_generate(results)) if options[:json]
    puts RuboCopHerbBenchmark::Report.format_table(results)
  end
end
