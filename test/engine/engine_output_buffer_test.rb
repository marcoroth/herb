# frozen_string_literal: true

require_relative "../test_helper"
require_relative "../../lib/herb/engine"

module Engine
  class EngineOutputBufferTest < Minitest::Spec
    include SnapshotUtils

    class TestOutputBuffer
      def initialize
        @raw = +""
      end

      def safe_append=(value)
        @raw << value.to_s
      end

      def append=(value)
        return if value.nil?

        value = value.to_s
        @raw << (value.respond_to?(:html_safe?) && value.html_safe? ? value : Herb::Engine.h(value))
      end

      def safe_expr_append=(value)
        return if value.nil?

        @raw << value.to_s
      end

      def capture
        old_raw = @raw
        @raw = +""
        yield
        @raw
      ensure
        @raw = old_raw
      end

      def to_s
        @raw
      end
    end

    def render(template, options = {})
      engine = Herb::Engine.new(template, { bufvar: "@output_buffer", append_protocol: :output_buffer }.merge(options))

      context = Object.new
      context.instance_variable_set(:@output_buffer, TestOutputBuffer.new)

      def context.wrap(&)
        "[#{@output_buffer.capture(&)}]"
      end

      context.instance_eval(engine.src).to_s
    end

    test "appends text through safe_append" do
      assert_equal "<p>plain</p>\n", render("<p>plain</p>\n")
    end

    test "escapes expressions through the buffer" do
      assert_equal "<p>&lt;b&gt;</p>", render(%(<p><%= "<b>" %></p>))
    end

    test "appends raw expressions through safe_expr_append" do
      assert_equal "<p><b></p>", render(%(<p><%== "<b>" %></p>))
    end

    test "treats every expression as raw with escape: true" do
      assert_equal "<b>", render(%(<%= "<b>" %>), { escape: true })
    end

    test "supports helpers that capture through the buffer" do
      template = "a<%= wrap do %>x<% end %>b"

      assert_equal "a[x]b", render(template)
    end

    test "supports nested capturing helpers" do
      template = "<%= wrap do %><%= wrap do %>x<% end %><% end %>"

      assert_equal "[[x]]", render(template)
    end

    test "compiles text, expressions and blocks against the buffer protocol" do
      template = "<p><%= name %></p>\n<%== raw_bit %>\n<%= wrap do %>\n  <span>x</span>\n<% end %>\n"

      assert_compiled_snapshot(template, { bufvar: "@output_buffer", append_protocol: :output_buffer })
    end

    test "compiles without a buffer preamble and returns the buffer from the postamble" do
      template = "<%= name %>\n"

      assert_compiled_snapshot(template, { bufvar: "@output_buffer", append_protocol: :output_buffer })
    end

    test "leaves the default compilation unchanged for append_protocol: :concat" do
      template = "<p><%= name %></p>\n<%= wrap do %>x<% end %>\n"

      assert_equal Herb::Engine.new(template).src, Herb::Engine.new(template, append_protocol: :concat).src
    end

    test "raises for an unknown append_protocol" do
      error = assert_raises(ArgumentError) { Herb::Engine.new("", append_protocol: :bogus) }

      assert_equal "unknown append_protocol: :bogus (expected one of :concat, :output_buffer)", error.message
    end

    test "raises when combined with implicit block capture" do
      error = assert_raises(ArgumentError) {
        Herb::Engine.new("", append_protocol: :output_buffer, block_capture: :implicit)
      }

      assert_equal "block_capture: :implicit requires append_protocol: :concat", error.message
    end
  end
end
