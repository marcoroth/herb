# frozen_string_literal: true

require_relative "action_view_test_helper"

module Engine
  module ActionView
    class JavascriptIncludeTagTest < Minitest::Spec
      include ActionViewTestHelper

      test "javascript_include_tag with single source" do
        assert_optimized_snapshot('<%= javascript_include_tag "application" %>')
      end

      # TODO: Attribute ordering (defer before src) and boolean attribute style (defer vs defer="defer")
      test "javascript_include_tag with defer" do
        assert_optimized_mismatch_snapshot('<%= javascript_include_tag "application", defer: true %>')
      end

      test "javascript_include_tag with URL" do
        assert_optimized_snapshot('<%= javascript_include_tag "http://www.example.com/xmlhr.js" %>')
      end

      # TODO: Boolean attribute style (async vs async="async") and attribute ordering
      test "javascript_include_tag with URL and async" do
        assert_optimized_mismatch_snapshot('<%= javascript_include_tag "http://www.example.com/xmlhr.js", async: true %>')
      end

      # TODO: Attribute ordering (data-turbo-track before src vs after)
      test "javascript_include_tag with data attributes" do
        assert_optimized_mismatch_snapshot('<%= javascript_include_tag "application", data: { turbo_track: "reload" } %>')
      end

      # TODO: Attribute ordering (splat attributes before src vs after)
      test "javascript_include_tag with a splat" do
        assert_optimized_mismatch_snapshot('<%= javascript_include_tag "/app.js", **attrs %>', { attrs: { defer: true, nonce: "abc" } })
      end

      test "javascript_include_tag with adjacent string literals" do
        assert_optimized_snapshot('<%= javascript_include_tag "app" "2" %>')
      end

      test "javascript_include_tag with an interpolated source" do
        assert_optimized_snapshot('<%= javascript_include_tag "app#{name}" %>', { name: "2" })
      end

      test "javascript_include_tag with a quote in adjacent string literals" do
        assert_optimized_snapshot(%q(<%= javascript_include_tag 'a' '"b' %>))
      end

      test "javascript_include_tag with literal interpolation syntax in adjacent string literals" do
        assert_optimized_snapshot(%q(<%= javascript_include_tag 'a' '#{1+1}' %>))
      end

      test "javascript_include_tag with literal interpolation syntax in several sources" do
        assert_optimized_snapshot(%q(<%= javascript_include_tag 'a' '#{1+1}', 'b"c' %>))
      end

      test "javascript_include_tag with a method call on a heredoc in several sources" do
        assert_optimized_snapshot("<%= javascript_include_tag \"a\", <<~TEXT.strip\n  hello\nTEXT\n%>")
      end

      test "javascript_include_tag with a heredoc path option" do
        assert_optimized_snapshot("<%= javascript_include_tag \"a\", host: <<~TEXT\n  hello\nTEXT\n%>")
      end
    end
  end
end
