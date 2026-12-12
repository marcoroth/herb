# frozen_string_literal: true

require_relative "../test_helper"
require_relative "../../lib/herb/engine"

module Engine
  class EngineImplicitCaptureTest < Minitest::Spec
    include SnapshotUtils

    class SafeString < String
      def html_safe?
        true
      end

      def html_safe
        self
      end
    end

    module StringConversion
      def html_safe
        SafeString.new(self)
      end

      def html_safe?
        false
      end
    end

    String.include(StringConversion) unless String.method_defined?(:html_safe)

    def self.escape_upcased(value)
      Herb::Engine.escape_html_safe(value).upcase
    end

    def render(template, options = {})
      engine = Herb::Engine.new(template, { escape: true, block_capture: :implicit }.merge(options))

      context = Object.new

      def context.wrapped
        %(<div class="wrapped">#{yield}</div>).html_safe
      end

      def context.captured_safe?
        yield.html_safe?.to_s
      end

      def context.plain
        String.new(yield)
      end

      context.instance_eval(engine.src)
    end

    test "renders block content in place through a helper that only yields" do
      template = <<~ERB
        <%= wrapped do %>
          <span>hi there</span>
        <% end %>
      ERB

      assert_equal <<~HTML, render(template)
        <div class="wrapped">
          <span>hi there</span>
        </div>
      HTML
    end

    test "renders nested blocks" do
      template = <<~ERB
        <%= wrapped do %>
          <%= wrapped do %>
            <span>hi there</span>
          <% end %>
        <% end %>
      ERB

      assert_equal <<~HTML, render(template)
        <div class="wrapped">
          <div class="wrapped">
            <span>hi there</span>
          </div>
        </div>
      HTML
    end

    test "marks captured block content as html_safe" do
      template = "<%= captured_safe? do %><div>content</div><% end %>"

      assert_equal "true", render(template)
    end

    test "escapes expressions inside the captured block" do
      template = %(<%= wrapped do %><%= "<b>" %><% end %>)

      assert_equal %(<div class="wrapped">&lt;b&gt;</div>), render(template)
    end

    test "escapes an unsafe helper result" do
      template = "<%= plain do %><em>hi</em><% end %>"

      assert_equal "&lt;em&gt;hi&lt;/em&gt;", render(template)
    end

    test "does not escape a helper result within a raw expression tag" do
      template = "<%== plain do %><em>hi</em><% end %>"

      assert_equal "<em>hi</em>", render(template)
    end

    test "supports control flow inside the captured block" do
      template = <<~ERB
        <%= wrapped do %>
          <% if true %>
            <span>hi there</span>
          <% end %>
        <% end %>
      ERB

      assert_equal <<~HTML, render(template)
        <div class="wrapped">
            <span>hi there</span>
        </div>
      HTML
    end

    test "keeps the whitespace around the closing tag" do
      template = "a\n<%= wrapped do %>b<% end %>\nc\n"

      assert_equal %(a\n<div class="wrapped">b</div>\nc\n), render(template)
    end

    test "compiles the capture into a separate buffer" do
      template = "<%= wrapped do %>content<% end %>"

      assert_compiled_snapshot(template, { escape: true, block_capture: :implicit })
    end

    test "compiles nested captures with one buffer per depth" do
      template = "<%= wrapped do %><%= wrapped do %>content<% end %><% end %>"

      assert_compiled_snapshot(template, { escape: true, block_capture: :implicit })
    end

    test "leaves the default compilation unchanged for block_capture: :append" do
      template = "<%= wrapped do %>content<% end %>"

      assert_equal Herb::Engine.new(template).src, Herb::Engine.new(template, block_capture: :append).src
    end

    test "raises for an unknown block_capture mode" do
      error = assert_raises(ArgumentError) { Herb::Engine.new("", block_capture: :bogus) }

      assert_equal "unknown block_capture mode: :bogus (expected one of :append, :implicit)", error.message
    end

    test "keeps an html_safe helper result under a raw-by-default template" do
      template = "<%== wrapped do %><%== \"<b>\" %><% end %>"

      assert_equal %(<div class="wrapped">&lt;b&gt;</div>), render(template, { escape: false })
    end

    test "compiles to the fully qualified escape function without escape" do
      template = "<%== wrapped do %>content<% end %>"

      assert_compiled_snapshot(template, { block_capture: :implicit })
    end

    test "applies an explicit escapefunc over the default" do
      template = %(<%= plain do %>hi<% end %>)

      assert_equal "HI", render(template, { escapefunc: "::Engine::EngineImplicitCaptureTest.escape_upcased" })
    end

    test "leaves the default escape function unchanged for block_capture: :append" do
      template = "<%= content %>"

      assert_equal Herb::Engine.new(template, escape: true).src,
                   Herb::Engine.new(template, escape: true, block_capture: :append).src
    end

    test "escape_html_safe escapes a value that is not html_safe" do
      assert_equal "&lt;b&gt; &amp; &quot;q&quot; &#39;s&#39;", Herb::Engine.escape_html_safe(%(<b> & "q" 's'))
    end

    test "escape_html_safe returns an html_safe value unchanged" do
      assert_equal "<b>bold</b>", Herb::Engine.escape_html_safe("<b>bold</b>".html_safe)
    end

    test "escape_html_safe converts a value that is not a string" do
      assert_equal "42", Herb::Engine.escape_html_safe(42)
    end
  end
end
