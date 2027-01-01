# frozen_string_literal: true

require "minitest/mock"

require_relative "test_helper"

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

  test "ensure_installed refuses a version that is too old" do
    error = assert_raises(LoadError) do
      Herb::Dependencies.stub(:requirement, ">= 9999") { Herb::Dependencies.ensure_installed("parallel") }
    end

    assert_equal 'Herb needs the `parallel` gem. Add `gem "parallel", ">= 9999"` to the Gemfile.', error.message
  end

  test "only cruise has a minimum version" do
    assert_equal([">= 0.5.1", nil], ["cruise", "websocket"].map { |name| Herb::Dependencies.requirement(name) })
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
end
