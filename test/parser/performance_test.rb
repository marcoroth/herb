# frozen_string_literal: true

require_relative "../test_helper"

module Parser
  class PerformanceTest < Minitest::Spec
    def measure_cpu_time
      started_at = Process.clock_gettime(Process::CLOCK_PROCESS_CPUTIME_ID)
      result = yield

      [result, Process.clock_gettime(Process::CLOCK_PROCESS_CPUTIME_ID) - started_at]
    end

    test "many unclosed tags parses within timeout" do
      source = "<div>" * 100_000
      result = Herb.parse(source, timeout: 2)

      assert_instance_of Herb::AST::DocumentNode, result.value

      timeout_errors = result.errors.grep(Herb::Errors::TimeoutError)
      assert_empty timeout_errors
    end

    test "many matched tags parses within timeout" do
      source = "<div>x</div>" * 100_000
      result = Herb.parse(source, timeout: 2)

      assert_instance_of Herb::AST::DocumentNode, result.value

      timeout_errors = result.errors.grep(Herb::Errors::TimeoutError)
      assert_empty timeout_errors
    end

    test "many unclosed tags of different names parses within timeout" do
      tags = ["div", "span", "p", "a", "section", "article", "header", "footer", "main", "nav"].cycle.take(100_000)
      source = tags.map { |t| "<#{t}>" }.join
      result = Herb.parse(source, timeout: 2)

      assert_instance_of Herb::AST::DocumentNode, result.value

      timeout_errors = result.errors.grep(Herb::Errors::TimeoutError)
      assert_empty timeout_errors
    end

    test "pairing closing tags stops at the timeout" do
      closing_tags = Array.new(20_000) { |index| "</y-#{index}>" }.join
      source = ("<x-aaa>" * 20_000) + closing_tags

      result, limited = measure_cpu_time { Herb.parse(source, timeout: 0.1) }
      _, unlimited = measure_cpu_time { Herb.parse(source, timeout: 0) }

      assert_equal [Herb::Errors::TimeoutError], result.errors.map(&:class)
      assert_operator limited, :<, unlimited / 2
    end

    test "tight timeout produces TimeoutError" do
      source = "<div>" * 100_000
      result = Herb.parse(source, timeout: 0.001)

      assert_instance_of Herb::AST::DocumentNode, result.value

      timeout_errors = result.errors.grep(Herb::Errors::TimeoutError)
      refute_empty timeout_errors
    end
  end
end
