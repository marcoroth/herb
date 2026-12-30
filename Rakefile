# frozen_string_literal: true

require "English"
require "bundler/gem_tasks"
require "rake/testtask"

Rake::TestTask.new(:test) do |t|
  t.libs << "test"
  t.libs << "lib"
  # TODO: Drop the `test/rubocop` exclusion once https://github.com/rubocop/rubocop-ast/pull/420 is released and RuboCop is back in the main `Gemfile`.
  t.test_files = FileList["test/**/*_test.rb"].exclude("test/rubocop/**/*")
end

Rake::TestTask.new("test:engine") do |t|
  t.libs << "test"
  t.libs << "lib"
  t.test_files = FileList["test/engine/**/*_test.rb"]
end

Rake::TestTask.new("test:integration") do |t|
  t.libs << "test"
  t.libs << "lib"
  t.test_files = FileList["test/integration/**/*_test.rb"]
end

Rake::TestTask.new("test:all") do |t|
  t.libs << "test"
  t.libs << "lib"
  # TODO: Drop the `test/rubocop` exclusion once https://github.com/rubocop/rubocop-ast/pull/420 is released and RuboCop is back in the main `Gemfile`.
  t.test_files = FileList["test/**/*_test.rb"].exclude("test/rubocop/**/*")
end

task "make" do
  puts "Running make..."
  IO.popen("make") do |output|
    output.each_line do |line|
      puts line
    end
  end
end

begin
  require "rake/extensiontask"
  require "rake/cross/compiler"

  PLATFORMS = [
    "aarch64-linux-gnu",
    "aarch64-linux-musl",
    "arm-linux-gnu",
    "arm-linux-musl",
    "arm64-darwin",
    "x86_64-darwin",
    "x86_64-linux-gnu",
    "x86_64-linux-musl",
    "x86-linux-gnu",
    "x86-linux-musl"
  ].freeze

  exttask = Rake::ExtensionTask.new do |ext|
    ext.name = "herb"
    ext.source_pattern = "*.{c,h}"
    ext.ext_dir = "ext/herb"
    ext.lib_dir = "lib/herb"
    ext.gem_spec = Gem::Specification.load("herb.gemspec")
    ext.cross_compile = true
    ext.cross_platform = PLATFORMS

    ext.cross_compiling do |spec|
      spec.files = spec.files.reject { |file| file.start_with?("ext/", "src/", "vendor/prism/include/", "vendor/prism/src/") }
    end
  end

  Rake::Task[:compile].enhance do
    raise "src/* could not be compiled #{$CHILD_STATUS.exitstatus}" if $CHILD_STATUS.exitstatus != 0
  end

  Rake::Task[:clean].enhance do
    IO.popen("make clean") do |output|
      output.each_line do |line|
        puts line
      end
    end
  end

  task "gem:native" do
    require "rake/cross/compiler"
    sh "bundle config set cache_all true"

    PLATFORMS.each do |platform|
      Rake::Cross::Compiler.sh "rake native:#{platform} gem", platform: platform
    end

    # RakeCompilerDock.sh "bundle --local && rake java gem", rubyvm: :jruby
  rescue LoadError
    abort "rake-cross-compiler is required to build native gems"
  end

  namespace "gem" do
    task "prepare" do
      require "rake/cross/compiler"

      gemspec_path = File.expand_path("./herb.gemspec", __dir__)
      spec = eval(File.read(gemspec_path), binding, gemspec_path)

      Rake::Cross::Compiler.set_ruby_cc_version(spec.required_ruby_version, platforms: PLATFORMS)
      Rake::Cross::Compiler.setup_cross_ruby(platforms: PLATFORMS)
    rescue LoadError
      abort "rake-cross-compiler is required for this task"
    end

    exttask.cross_platform.each do |platform|
      desc "Build all native binary gems in parallel"
      multitask "native" => platform

      desc "Build the native gem for #{platform}"
      task platform => "prepare" do
        Rake::Cross::Compiler.sh(
          "rake native:#{platform} gem",
          platform: platform,
          ruby_cc_version: ENV.fetch("RUBY_CC_VERSION", nil)
        )
      end
    end
  end
rescue LoadError => e
  desc "Compile task not available (rake-compiler not installed)"
  task :compile do
    puts e
    abort <<~MESSAGE

      "rake-compiler is required for this task.

      Are you running `rake` using `bundle exec rake`?

      Otherwise
        * try to run bundle install
        * add it to your Gemfile
        * or install it with: gem install rake-compiler
    MESSAGE
  end
end

desc "Render out template files"
task :templates do
  require_relative "lib/herb/bootstrap"

  Herb::Bootstrap.generate_templates
end

namespace :prism do
  desc "Setup and vendor Prism"
  task :vendor do
    require_relative "lib/herb/bootstrap"

    Rake::Task["prism:clean"].execute

    prism_bundle_path = `bundle show prism`.chomp

    if prism_bundle_path.empty?
      puts "Make sure to run `bundle install` in the herb project directory first"
      exit 1
    end

    puts prism_bundle_path

    Herb::Bootstrap.vendor_prism(prism_gem_path: prism_bundle_path)
  end

  desc "Clean vendored Prism in vendor/prism/"
  task :clean do
    require_relative "lib/herb/bootstrap"

    prism_vendor_path = Herb::Bootstrap::PRISM_VENDOR_DIR
    puts "Cleaning up vendored Prism at #{prism_vendor_path}..."
    begin
      FileUtils.rm_r(prism_vendor_path)
      puts "Cleaned up vendored Prism."
    rescue Errno::ENOENT
      puts "Vendored prism at: #{prism_vendor_path} didn't exist. Skipping."
    end
  end
end

namespace :templates do
  desc "Watch template files and regenerate on changes"
  task :watch do
    require "listen"

    Rake::Task[:templates].execute

    puts
    puts "Watching config.yml and templates/**/*.erb for changes..."

    ignore = Dir.glob("*/").map { |dir| Regexp.escape(dir.chomp("/")) }.map { |dir| %r{^#{dir}/} }

    config_listener = Listen.to(".", only: /config\.yml$/, ignore: ignore) do
      puts
      puts "#{Time.now.strftime("[%Y-%m-%d %H:%M:%S]")} config.yml changed, regenerating all templates ..."
      puts

      Rake::Task[:templates].execute
    end

    template_listener = Listen.to("templates", only: /\.erb$/) do |modified, added, removed|
      puts
      (added + modified).each do |template|
        template_file = template.delete_prefix("#{__dir__}/")

        puts "#{Time.now.strftime("[%Y-%m-%d %H:%M:%S]")} Detected change, regenerating #{template_file} ..."
        Herb::Template.render(template_file)
      end

      removed.each do |template|
        puts
        puts "#{template} was removed. Make sure to also remove the generated file."
      end
    end

    config_listener.start
    template_listener.start

    sleep
  rescue LoadError
    abort "listen gem is required for this task. Add it to your Gemfile or install it with: gem install listen"
  end
end

namespace :parse do
  desc "Parse ERB files in a project directory"
  task :project, [:path, :output_file] do |_t, args|
    require_relative "lib/herb"
    require_relative "lib/herb/project"

    Herb::Project.new(args[:path], output_file: args[:output_file]).parse!
  end
end

task rbs_inline: :templates do
  require "open3"

  command = "bundle exec rbs-inline --opt-out --output=sig/ lib/"

  _stdout, stderr, status = Open3.capture3(command)

  puts "Running `#{command}`"

  if stderr.strip == "🎉 Generated 0 RBS files under sig/"
    puts "RBS files in sig/ are up to date"
    exit status.exitstatus
  else
    puts "RBS files in sig/ are not up to date"
    exit 1
  end
end

task default: [:templates, "prism:vendor", :make, :compile, :test]
