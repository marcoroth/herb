# frozen_string_literal: true

require_relative "test_helper"
require "json"
require "open3"

class DependenciesTest < Minitest::Spec
  test "ensure_installed requires available gems without loading bundler/inline" do
    bundler_inline_loaded = -> { $LOADED_FEATURES.any? { |feature| feature.end_with?("bundler/inline.rb") } }
    already_loaded = bundler_inline_loaded.call

    Herb::Dependencies.ensure_installed("parallel")

    assert defined?(Parallel)
    assert_equal already_loaded, bundler_inline_loaded.call
  end

  test "ensure_installed refuses to replace an active bundle for a missing gem" do
    error = assert_raises(LoadError) do
      Herb::Dependencies.ensure_installed("herb-test-gem-that-does-not-exist")
    end

    assert_equal 'Herb needs the `herb-test-gem-that-does-not-exist` gem. Add `gem "herb-test-gem-that-does-not-exist"` to the Gemfile.', error.message
  end

  test "bundled? is true while a bundle is active" do
    assert Herb::Dependencies.bundled?
  end

  test "bundled? is false without an active bundle" do
    definition = Bundler.instance_variable_get(:@definition)
    Bundler.instance_variable_set(:@definition, nil)

    begin
      refute Herb::Dependencies.bundled?
    ensure
      Bundler.instance_variable_set(:@definition, definition)
    end
  end

  test "ensure_installed keeps the installed Prism version when it installs a missing gem" do
    assert_equal [["herb-test-gem", nil], ["prism", "1.9.0"]], inline_gems_for("herb-test-gem", prism_version: "1.9.0")
  end

  test "ensure_installed leaves Prism out when it is a default gem or not installed" do
    assert_equal [["herb-test-gem", nil]], inline_gems_for("herb-test-gem", prism_version: nil)
  end

  def inline_gems_for(name, prism_version:)
    script = <<~RUBY
      require "json"

      $LOADED_FEATURES << File.join(RbConfig::CONFIG["rubylibdir"], "bundler/inline.rb")

      require #{File.expand_path("../lib/herb/dependencies", __dir__).inspect}

      Herb::Dependencies.define_singleton_method(:installed_prism_version) { #{prism_version.inspect} }

      recorder = Class.new do
        def gems = @gems ||= []
        def source(_url) = nil
        def gem(name, version = nil) = gems << [name, version]
      end.new

      define_method(:gemfile) { |*_arguments, **_options, &block| recorder.instance_eval(&block) }

      Herb::Dependencies.ensure_installed(#{name.inspect})

      print recorder.gems.to_json
    RUBY

    output, status = Bundler.with_unbundled_env { Open3.capture2(RbConfig.ruby, "-W0", "-e", script) }

    assert_predicate status, :success?

    JSON.parse(output)
  end
end
