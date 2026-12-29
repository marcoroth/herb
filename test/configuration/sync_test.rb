# frozen_string_literal: true

require "tmpdir"
require "fileutils"
require "minitest/mock"

require_relative "../test_helper"
require_relative "../../lib/herb/cli"
require_relative "../../lib/herb/configuration/sync"
require_relative "../../lib/herb/dev/runner"

module Configuration
  class SyncTest < Minitest::Spec
    RAILS_APPLICATION = "module Shop\n  class Application < Rails::Application\n  end\nend\n" #: String

    CURRENT = RUBY_VERSION[/\A\d+\.\d+/] #: String
    OUTDATED = CURRENT == "3.3" ? "3.4" : "3.3" #: String

    def setup
      @root = File.realpath(Dir.mktmpdir)
      write("Gemfile", "")
    end

    def teardown
      FileUtils.rm_rf(@root)
    end

    def write(path, content)
      full_path = File.join(@root, path)
      FileUtils.mkdir_p(File.dirname(full_path))
      File.write(full_path, content)
    end

    def config
      File.read(config_path)
    end

    def config_path
      File.join(@root, ".herb.yml")
    end

    def sync
      Herb::Configuration::Sync.new(@root)
    end

    def summary(changes)
      changes.map { |change| [change.name, change.current, change.expected, change.source] }
    end

    def herb(*arguments)
      status = 0

      output, error = capture_io do
        Herb::CLI.new(arguments).call
      rescue SystemExit => e
        status = e.status
      end

      [status, output.gsub(@root, "ROOT"), error.gsub(@root, "ROOT")]
    end

    test "creates a missing config file" do
      write("config/application.rb", RAILS_APPLICATION)

      sync.apply

      assert_equal <<~YAML, config
        version: #{Herb::VERSION}
        framework: actionview
        parser:
          ruby_version: "#{CURRENT}"
      YAML
    end

    test "adds missing settings and keeps comments and formatting" do
      write("config/application.rb", RAILS_APPLICATION)
      write(".herb.yml", <<~YAML)
        # Our config
        version: 0.11.0 # pinned

        parser: # shared
            # openers
            erb_openers: [graphql]

        linter:
          enabled:   true
      YAML

      sync.apply

      assert_equal <<~YAML, config
        # Our config
        version: 0.11.0 # pinned
        framework: actionview

        parser: # shared
            # openers
            erb_openers: [graphql]
            ruby_version: "#{CURRENT}"

        linter:
          enabled:   true
      YAML
    end

    test "fills an empty parser section" do
      write(".herb.yml", "parser:\nlinter:\n  enabled: true")

      sync.apply

      assert_equal "parser:\n  ruby_version: \"#{CURRENT}\"\nlinter:\n  enabled: true", config
    end

    test "keeps the comments of a file without settings" do
      write(".herb.yml", "# Nothing here yet\n")

      sync.apply

      assert_equal "# Nothing here yet\nversion: #{Herb::VERSION}\nparser:\n  ruby_version: \"#{CURRENT}\"\n", config
    end

    test "adds the settings after a comment without a trailing newline" do
      write(".herb.yml", "# note")

      sync.apply

      assert_equal "# note\nversion: #{Herb::VERSION}\nparser:\n  ruby_version: \"#{CURRENT}\"\n", config
    end

    test "leaves an unquoted ruby_version that is current as it is" do
      settings = "parser:\n  ruby_version: #{CURRENT} # ours\n"
      write(".herb.yml", settings)

      assert_equal [], sync.apply
      assert_equal settings, config
    end

    test "updates an unquoted ruby_version that is outdated" do
      write(".herb.yml", "parser:\n  ruby_version: #{OUTDATED} # ours\n")

      assert_equal [["parser.ruby_version", OUTDATED, CURRENT, "the running Ruby"]], summary(sync.apply)
      assert_equal "parser:\n  ruby_version: \"#{CURRENT}\" # ours\n", config
      assert_equal [], sync.changes
    end

    test "only detects a framework from the application class" do
      write("config/application.rb", "# class Application < Rails::Application\nNAME = \"class A < Rails::Application\"\n")
      detector = Herb::Configuration::Detector.new(@root)

      assert_nil detector.framework

      write("config/app.rb", "module Shop\n  class App < ::Hanami::App\n  end\nend\n")

      assert_equal ["hanami", "config/app.rb"], detector.framework
    end

    test "detects the framework in any locale" do
      write("config/application.rb", "# café\n#{RAILS_APPLICATION}")

      encoding = Encoding.default_external
      silence_warnings { Encoding.default_external = Encoding::US_ASCII }

      assert_equal ["actionview", "config/application.rb"], Herb::Configuration::Detector.new(@root).framework
    ensure
      silence_warnings { Encoding.default_external = encoding }
    end

    def silence_warnings
      verbose = $VERBOSE
      $VERBOSE = nil
      yield
    ensure
      $VERBOSE = verbose
    end

    test "ignores a linter section that is not a mapping" do
      write(".herb.yml", "linter: true\n")

      assert_equal [true, false], [sync.linter_enabled?, sync.changes.empty?]
    end

    test "a failed write keeps the previous file" do
      write(".herb.yml", "framework: ruby\n")

      File.stub(:rename, ->(*) { raise Errno::ENOSPC }) do
        assert_equal "Could not write #{config_path}: No space left on device", assert_raises(Herb::Configuration::Sync::Error) { sync.apply }.message
      end

      assert_equal "framework: ruby\n", config
      assert_equal [".herb.yml", "Gemfile"], Dir.children(@root).sort
    end

    test "writes through a symlink and keeps the file mode" do
      write("shared/herb.yml", "framework: ruby\n")
      target = File.join(@root, "shared/herb.yml")
      File.chmod(0o640, target)
      File.symlink(target, config_path)

      sync.apply

      assert_equal [true, 0o640], [File.symlink?(config_path), File.stat(target).mode & 0o777]
      assert_equal "framework: ruby\nparser:\n  ruby_version: \"#{CURRENT}\"\n", File.read(target)
    end

    test "refuses a config file that is a named pipe" do
      File.mkfifo(config_path)
      messages = []

      capture_io do
        syncing = Thread.new do
          [:changes, :apply, :upgrade_version].each do |name|
            messages << assert_raises(Herb::Configuration::Sync::Error) { sync.public_send(name) }.message
          end
        end

        syncing.join(2) || syncing.kill
      end

      assert_equal ["Could not load #{config_path}: expected a regular file"] * 3, messages
    end

    test "says which gem is missing" do
      message = "Herb needs the `yerba` gem. Add `gem \"yerba\"` to the Gemfile."

      Herb::Dependencies.stub(:ensure_installed, ->(*) { raise LoadError, message }) do
        assert_equal message, assert_raises(Herb::Configuration::Sync::Error) { sync.apply }.message
      end

      refute_path_exists config_path
    end

    test "updates an outdated version in place" do
      write(".herb.yml", "parser:\n  ruby_version: '#{OUTDATED}' # production\n")

      assert_equal [["parser.ruby_version", OUTDATED, CURRENT, "the running Ruby"]], summary(sync.apply)
      assert_equal "parser:\n  ruby_version: '#{CURRENT}' # production\n", config
    end

    test "keeps existing values without overwrite" do
      write("config/application.rb", RAILS_APPLICATION)
      write(".herb.yml", "parser:\n  ruby_version: \"#{OUTDATED}\"\n")

      assert_equal [["framework", nil, "actionview", "config/application.rb"]], summary(sync.apply(overwrite: false))
      assert_equal "parser:\n  ruby_version: \"#{OUTDATED}\"\nframework: actionview\n", config
    end

    test "never replaces a configured framework" do
      write("config/application.rb", RAILS_APPLICATION)
      write(".herb.yml", "framework: ruby\nparser:\n  ruby_version: \"#{CURRENT}.1\"\n")

      assert_empty sync.changes
    end

    test "is up to date after applying" do
      sync.apply
      before = config

      assert_empty sync.apply
      assert_equal before, config
    end

    test "skips a Ruby version Herb cannot parse" do
      detector = Herb::Configuration::Detector.new(@root)

      assert_equal ["3.4", nil], [detector.ruby_version("3.4.2"), detector.ruby_version("2.7.8")]
    end

    test "refuses to touch a file it cannot edit safely" do
      ["parser: { erb_openers: [graphql] }\n", "parser: [\n", "parser: *missing\n", "- a\n", "{}\n"].each do |content|
        write(".herb.yml", content)

        capture_io { assert_raises(Herb::Configuration::Sync::Error) { sync.apply } }
        assert_equal content, config
      end
    end

    test "config check reports without writing, config sync writes" do
      status, output = herb("config", "check", @root)

      assert_equal 1, status
      assert_equal <<~OUTPUT, output
        ! ROOT/.herb.yml is outdated:
          parser.ruby_version: (not set) → #{CURRENT} (from the running Ruby)

        Run `bundle exec herb upgrade` to update it.
      OUTPUT
      refute_path_exists config_path

      assert_equal [0, <<~OUTPUT, ""], herb("config", "sync", @root)
        ✓ Updated ROOT/.herb.yml:
          parser.ruby_version: (not set) → #{CURRENT} (from the running Ruby)
      OUTPUT

      assert_equal [0, "✓ ROOT/.herb.yml is up to date.\n", ""], herb("config", "check", @root)
    end

    def with_linter(status: 0, node: true, version: Herb::VERSION, path: @root)
      write("node_modules/.bin/herb-lint", <<~SH)
        #!/bin/sh
        echo "$PWD $@" >> calls.txt
        [ #{status} -eq 0 ] && sed -i.bak "s/^version: .*/version: #{version}/" .herb.yml
        exit #{status}
      SH
      File.chmod(0o755, File.join(@root, "node_modules/.bin/herb-lint"))

      cli = Herb::CLI.new(["upgrade", path])
      code = 0

      output, error = capture_io do
        cli.stub(:node_available?, node) { cli.call }
      rescue SystemExit => e
        code = e.status
      end

      calls = File.join(@root, "calls.txt")

      [code, output.gsub(@root, "ROOT"), error, File.exist?(calls) ? File.read(calls).gsub(@root, "ROOT") : nil]
    end

    test "points to the upgrade command for an older version" do
      settings = "parser:\n  ruby_version: \"#{CURRENT}\"\n"
      hint = "version is 0.1.0, but Herb #{Herb::VERSION} is installed"

      write(".herb.yml", "version: 0.1.0\n#{settings}")

      expected = [0, "✓ ROOT/.herb.yml is up to date.\n! #{hint}. Run `bundle exec herb upgrade` to upgrade.\n", ""]

      assert_equal expected, herb("config", "check", @root)
      assert_equal expected, herb("config", "sync", @root)
      assert_equal(
        "\n  ⚠️ .herb.yml is outdated:\n\n     version: 0.1.0 → #{Herb::VERSION}\n\n     Run `bundle exec herb upgrade` to update it.\n",
        capture_io { Herb::Dev::Runner.new.send(:print_config_notice, @root) }.first
      )
      assert_equal "version: 0.1.0\n#{settings}", config
    end

    test "only an older or missing version needs the linter upgrade" do
      states = ["version: 0.1.0\n", "framework: ruby\n", "version: #{Herb::VERSION}\n", "version: 99.0.0\n", "version: latest\n"].map do |content|
        write(".herb.yml", content)
        [sync.version_outdated?, !sync.version_hint.nil?]
      end

      assert_equal [[true, true], [true, false], [false, false], [false, false], [false, false]], states
    end

    test "herb upgrade syncs the settings, then runs the linter upgrade" do
      write(".herb.yml", "version: 0.1.0\n")

      code, output, _, calls = with_linter

      assert_equal 0, code
      assert_equal "✓ Updated ROOT/.herb.yml:\n  parser.ruby_version: (not set) → #{CURRENT} (from the running Ruby)\n", output
      assert_equal "ROOT --upgrade\n", calls
      assert_equal "version: #{Herb::VERSION}\nparser:\n  ruby_version: \"#{CURRENT}\"\n", config
    end

    test "herb upgrade runs the linter from the project root" do
      write(".herb.yml", "version: 0.1.0\n")
      write("app/views/index.html.erb", "")

      code, _, _, calls = with_linter(path: File.join(@root, "app/views"))

      assert_equal [0, "ROOT --upgrade\n"], [code, calls]
    end

    test "herb upgrade fails when the linter is older than the gem" do
      write(".herb.yml", "version: 0.1.0\n")

      code, _, error, = with_linter(version: "0.2.0")

      assert_equal 1, code
      assert_equal "The linter is older than Herb #{Herb::VERSION}, so the version in .herb.yml is still outdated. Update `@herb-tools/linter` and run `bundle exec herb upgrade` again.", error.lines.last.chomp
    end

    test "herb upgrade leaves the linter alone when the version is current" do
      write(".herb.yml", "version: #{Herb::VERSION}\n")

      code, _, error, calls = with_linter(node: false)

      assert_equal [0, "", nil], [code, error, calls]
    end

    test "herb upgrade writes the version itself when the linter is disabled" do
      settings = "parser:\n  ruby_version: \"#{CURRENT}\"\nlinter:\n  enabled: false # not yet\n"

      write(".herb.yml", "# ours\nversion: 0.1.0 # pinned\n#{settings}")

      assert_equal [0, <<~OUTPUT, "", nil], with_linter(node: false)
        ✓ ROOT/.herb.yml is up to date.
        ✓ Updated ROOT/.herb.yml:
          version: 0.1.0 → #{Herb::VERSION} (from the installed Herb)
      OUTPUT
      assert_equal "# ours\nversion: #{Herb::VERSION} # pinned\n#{settings}", config

      assert_equal [0, "✓ ROOT/.herb.yml is up to date.\n", "", nil], with_linter(node: false)

      write(".herb.yml", settings)
      with_linter(node: false)

      assert_equal "version: #{Herb::VERSION}\n#{settings}", config
    end

    test "herb upgrade still syncs the settings without Node.js" do
      write(".herb.yml", "version: 0.1.0\n")

      code, _, error, calls = with_linter(node: false)

      assert_equal [1, nil], [code, calls]
      assert_equal "Skipped the linter upgrade because it needs Node.js. Install it from https://nodejs.org and run `bundle exec herb upgrade` again.\n", error
      assert_equal "version: 0.1.0\nparser:\n  ruby_version: \"#{CURRENT}\"\n", config
    end

    test "herb upgrade fails when a step fails" do
      write(".herb.yml", "version: 0.1.0\n")

      assert_equal 1, with_linter(status: 1).first

      content = "version: 0.1.0\nparser: { erb_openers: [graphql] }\n"
      write(".herb.yml", content)
      FileUtils.rm(File.join(@root, "calls.txt"))

      code, _, _, calls = with_linter

      assert_equal [1, nil, content], [code, calls, config]
    end

    test "herb dev prints a notice when there is no config file" do
      output, = capture_io { Herb::Dev::Runner.new.send(:print_config_notice, @root) }

      assert_equal <<-OUTPUT, output

  ⚠️ .herb.yml is missing:

     parser.ruby_version: (not set) → #{CURRENT}

     Run `bundle exec herb upgrade` to update it.
      OUTPUT
    end

    test "herb dev prints a notice and leaves the file alone" do
      settings = "version: 0.1.0\nparser:\n  ruby_version: \"#{OUTDATED}\"\n"
      write(".herb.yml", settings)

      output, = capture_io { Herb::Dev::Runner.new.send(:print_config_notice, @root) }

      assert_equal <<-OUTPUT, output

  ⚠️ .herb.yml is outdated:

     parser.ruby_version: #{OUTDATED} → #{CURRENT}
     version: 0.1.0 → #{Herb::VERSION}

     Run `bundle exec herb upgrade` to update it.
      OUTPUT
      assert_equal settings, config
    end
  end
end
