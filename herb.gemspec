# frozen_string_literal: true

begin
  require_relative "lib/herb/version"
rescue LoadError
  puts "WARNING: Could not load Herb::VERSION"
end

Gem::Specification.new do |spec|
  spec.name = "herb"
  spec.version = defined?(Herb::VERSION) ? Herb::VERSION : "0.0.0"
  spec.authors = ["Marco Roth"]
  spec.email = ["marco.roth@intergga.ch"]

  spec.summary = "A modern templating language for the HTML+ERB you already have."
  spec.description = "One language and toolchain that understands your HTML and Ruby together."
  spec.homepage = "https://herb-tools.dev"
  spec.license = "MIT"

  spec.required_ruby_version = ">= 3.2.0"
  spec.require_paths = ["lib"]

  spec.files = Dir[
    "herb.gemspec",
    "LICENSE.txt",
    "README.md",
    "config/options.yml",
    "lib/**/*.rb",
    "lib/**/*.yml",
    "sig/**/*.rbs",
    "sig/manifest.yaml",
    "src/**/*.{c,h}",
    "ext/**/*.{c,h}",
    "vendor/prism/LICENSE.md",
    "vendor/prism/{include,src}/**/*.{c,h}",
    "exe/*"
  ] - [
    "vendor/prism/src/json.c",
    "vendor/prism/src/prettyprint.c"
  ]

  spec.bindir = "exe"
  spec.executables = spec.files.grep(%r{\Aexe/}) { |f| File.basename(f) }
  spec.extensions = ["ext/herb/extconf.rb"]

  spec.metadata["allowed_push_host"] = "https://rubygems.org"
  spec.metadata["rubygems_mfa_required"] = "true"

  spec.metadata["homepage_uri"] = "https://herb-tools.dev"
  spec.metadata["changelog_uri"] = "https://github.com/marcoroth/herb/releases"
  spec.metadata["source_code_uri"] = "https://github.com/marcoroth/herb"
  spec.metadata["bug_tracker_uri"] = "https://github.com/marcoroth/herb/issues"
  spec.metadata["documentation_uri"] = "https://docs.herb-tools.dev"
end
