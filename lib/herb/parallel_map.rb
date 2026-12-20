# frozen_string_literal: true

require_relative "colors"
require_relative "dependencies"

module Herb
  module ParallelMap
    #: () -> bool
    def self.available?
      return @available unless @available.nil?

      @available = begin
        Dependencies.ensure_installed("parallel")
        true
      rescue LoadError, StandardError
        false
      end
    end

    #: [T, R] (Array[T], ?finish: ^(T, Integer, R) -> void) { (T) -> R } -> Array[R]
    def self.map(items, finish: ->(_item, _index, _result) {}, &block)
      if available?
        return ::Parallel.map(items, in_processes: ::Parallel.processor_count, finish: finish, &block)
      end

      warn_unavailable

      items.each_with_index.map do |item, index|
        result = yield(item)
        finish.call(item, index, result)
        result
      end
    end

    #: () -> void
    def self.warn_unavailable
      return if @warning_shown

      @warning_shown = true

      command = Dependencies.bundled? ? "bundle add parallel" : "gem install parallel"

      warn "#{Colors.bold(Colors.yellow("warning"))}: The `parallel` gem is not available, so Herb is processing files one at a time."
      warn "  To process files in parallel, install it with #{Colors.bold(command)}"
    end

    private_class_method :warn_unavailable
  end
end
