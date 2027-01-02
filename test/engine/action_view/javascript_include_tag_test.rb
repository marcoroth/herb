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

      test "javascript_include_tag with a hash rocket host" do
        assert_optimized_snapshot('<%= javascript_include_tag "application", :host => "example.com" %>')
      end

      test "javascript_include_tag with a string key host" do
        assert_optimized_snapshot('<%= javascript_include_tag "application", "host" => "example.com" %>')
      end

      test "javascript_include_tag with a quoted symbol key host" do
        assert_optimized_snapshot('<%= javascript_include_tag "application", "host": "example.com" %>')
      end

      test "javascript_include_tag with a shorthand host" do
        assert_optimized_snapshot('<%= javascript_include_tag "application", host: %>', { host: "example.com" })
      end

      test "javascript_include_tag with a shorthand host and protocol" do
        assert_optimized_snapshot('<%= javascript_include_tag "application", host:, protocol: "https" %>', { host: "example.com" })
      end

      test "javascript_include_tag with multiple sources and hash rocket path options" do
        assert_optimized_snapshot('<%= javascript_include_tag "application", "admin", :host => "example.com", "protocol" => "https" %>')
      end

      test "javascript_include_tag with multiple sources and a shorthand host" do
        assert_optimized_snapshot('<%= javascript_include_tag "application", "admin", host: %>', { host: "example.com" })
      end

      test "javascript_include_tag with a braced host" do
        assert_optimized_snapshot('<%= javascript_include_tag "application", { host: "example.com" } %>')
      end

      test "javascript_include_tag with a braced string key host" do
        assert_optimized_snapshot('<%= javascript_include_tag "application", { "host" => "example.com" } %>')
      end

      test "javascript_include_tag with a braced attribute" do
        assert_optimized_mismatch_snapshot('<%= javascript_include_tag "application", { defer: true } %>')
      end

      test "javascript_include_tag with multiple sources and a braced host" do
        assert_optimized_snapshot('<%= javascript_include_tag "application", "admin", { host: "example.com" } %>')
      end

      test "javascript_include_tag with an empty braced hash" do
        assert_optimized_snapshot('<%= javascript_include_tag "application", {} %>')
      end

      test "javascript_include_tag with braced integrity true is not transformed" do
        assert_optimized_snapshot('<%= javascript_include_tag "application", { integrity: true } %>')
      end

      test "javascript_include_tag with only options is not transformed" do
        assert_optimized_snapshot('<%= javascript_include_tag host: "example.com" %>')
      end

      test "javascript_include_tag with only braced options is not transformed" do
        assert_optimized_snapshot('<%= javascript_include_tag({ host: "example.com" }) %>')
      end
    end
  end
end
