# frozen_string_literal: true

require_relative "test_helper"
require "minitest/mock"

class ParallelMapTest < Minitest::Spec
  BUNDLED_WARNING = <<~WARNING
    warning: The `parallel` gem is not available, so Herb is processing files one at a time.
      To process files in parallel, install it with bundle add parallel
  WARNING

  before do
    Herb::ParallelMap.instance_variable_set(:@warning_shown, nil)
  end

  after do
    Herb::ParallelMap.instance_variable_set(:@warning_shown, nil)
  end

  def available_when_ensure_installed(outcome)
    available = Herb::ParallelMap.instance_variable_get(:@available)
    Herb::ParallelMap.instance_variable_set(:@available, nil)

    begin
      Herb::Dependencies.stub(:ensure_installed, ->(*) { outcome.call }) do
        Herb::ParallelMap.available?
      end
    ensure
      Herb::ParallelMap.instance_variable_set(:@available, available)
    end
  end

  test "available? is true when ensure_installed loads parallel" do
    assert available_when_ensure_installed(-> {})
  end

  test "available? is false when ensure_installed refuses to replace an active bundle" do
    refute available_when_ensure_installed(-> { raise LoadError, "Herb needs the `parallel` gem." })
  end

  test "available? is false when installing parallel on the fly fails" do
    refute available_when_ensure_installed(-> { raise Bundler::GemNotFound, "Could not find gem 'parallel'" })
  end

  def map_with_finish_calls
    finished = []
    finish = ->(item, index, result) { finished << [item, index, result] }

    results = Herb::ParallelMap.map(["a", "b", "c"], finish: finish, &:upcase)

    [results, finished.sort]
  end

  def without_parallel(&)
    Herb::ParallelMap.stub(:available?, false, &)
  end

  test "map uses the parallel gem when it is available" do
    assert Herb::ParallelMap.available?

    results = finished = nil

    assert_output("", "") do
      results, finished = map_with_finish_calls
    end

    assert_equal ["A", "B", "C"], results
    assert_equal [["a", 0, "A"], ["b", 1, "B"], ["c", 2, "C"]], finished
  end

  test "map runs serially when the parallel gem is unavailable" do
    results = finished = nil

    assert_output("", BUNDLED_WARNING) do
      results, finished = without_parallel { map_with_finish_calls }
    end

    assert_equal ["A", "B", "C"], results
    assert_equal [["a", 0, "A"], ["b", 1, "B"], ["c", 2, "C"]], finished
  end

  test "map works without a finish hook when running serially" do
    results = nil

    assert_output("", BUNDLED_WARNING) do
      results = without_parallel { Herb::ParallelMap.map([1, 2, 3]) { |number| number * 2 } }
    end

    assert_equal [2, 4, 6], results
  end

  test "map warns about the serial fallback only once" do
    assert_output("", BUNDLED_WARNING) do
      without_parallel do
        Herb::ParallelMap.map([1], &:itself)
        Herb::ParallelMap.map([2], &:itself)
      end
    end
  end

  test "map suggests gem install outside of a bundle" do
    expected = <<~WARNING
      warning: The `parallel` gem is not available, so Herb is processing files one at a time.
        To process files in parallel, install it with gem install parallel
    WARNING

    definition = Bundler.instance_variable_get(:@definition)
    Bundler.instance_variable_set(:@definition, nil)

    begin
      assert_output("", expected) do
        without_parallel { Herb::ParallelMap.map([1], &:itself) }
      end
    ensure
      Bundler.instance_variable_set(:@definition, definition)
    end
  end
end
