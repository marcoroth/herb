# frozen_string_literal: true

require_relative "action_view_test_helper"

module Engine
  module ActionView
    class StylesheetLinkTagTest < Minitest::Spec
      include ActionViewTestHelper

      test "stylesheet_link_tag with source" do
        assert_optimized_snapshot('<%= stylesheet_link_tag "style" %>')
      end

      test "stylesheet_link_tag with source including extension" do
        assert_optimized_snapshot('<%= stylesheet_link_tag "style.css" %>')
      end

      test "stylesheet_link_tag with URL" do
        assert_optimized_snapshot('<%= stylesheet_link_tag "http://www.example.com/style.css" %>')
      end

      test "stylesheet_link_tag with extname false, skip_pipeline and rel" do
        assert_optimized_snapshot(
          '<%= stylesheet_link_tag "style.less", extname: false, skip_pipeline: true, rel: "stylesheet/less" %>'
        )
      end

      test "stylesheet_link_tag with media all" do
        assert_optimized_snapshot('<%= stylesheet_link_tag "style", media: "all" %>')
      end

      test "stylesheet_link_tag with media print" do
        assert_optimized_snapshot('<%= stylesheet_link_tag "style", media: "print" %>')
      end

      test "stylesheet_link_tag with multiple sources" do
        assert_optimized_snapshot('<%= stylesheet_link_tag "random.styles", "/css/stylish" %>')
      end

      test "stylesheet_link_tag with protocol-relative URL" do
        assert_optimized_snapshot('<%= stylesheet_link_tag "//cdn.example.com/style.css" %>')
      end

      test "stylesheet_link_tag with host and protocol" do
        assert_optimized_snapshot('<%= stylesheet_link_tag "style", host: "localhost", protocol: "https" %>')
      end

      test "stylesheet_link_tag with skip_pipeline" do
        assert_optimized_snapshot('<%= stylesheet_link_tag "application", skip_pipeline: true %>')
      end

      test "stylesheet_link_tag with rel" do
        assert_optimized_snapshot('<%= stylesheet_link_tag "application", rel: "preload" %>')
      end

      test "stylesheet_link_tag with data attributes" do
        assert_optimized_snapshot('<%= stylesheet_link_tag "application", data: { turbo_track: "reload" } %>')
      end

      test "stylesheet_link_tag with multiple sources and media" do
        assert_optimized_snapshot('<%= stylesheet_link_tag "application", "admin", media: "all" %>')
      end

      test "stylesheet_link_tag with a splat" do
        assert_optimized_snapshot('<%= stylesheet_link_tag "/app.css", **attrs %>', { attrs: { media: "print" } })
      end

      test "stylesheet_link_tag with a hash rocket host" do
        assert_optimized_snapshot('<%= stylesheet_link_tag "application", :host => "example.com" %>')
      end

      test "stylesheet_link_tag with a string key host" do
        assert_optimized_snapshot('<%= stylesheet_link_tag "application", "host" => "example.com" %>')
      end

      test "stylesheet_link_tag with a quoted symbol key host" do
        assert_optimized_snapshot('<%= stylesheet_link_tag "application", "host": "example.com" %>')
      end

      test "stylesheet_link_tag with a shorthand host" do
        assert_optimized_snapshot('<%= stylesheet_link_tag "application", host: %>', { host: "example.com" })
      end

      test "stylesheet_link_tag with a shorthand host and protocol" do
        assert_optimized_snapshot('<%= stylesheet_link_tag "application", host:, protocol: "https" %>', { host: "example.com" })
      end

      test "stylesheet_link_tag with multiple sources and hash rocket path options" do
        assert_optimized_snapshot('<%= stylesheet_link_tag "application", "admin", :host => "example.com", "protocol" => "https" %>')
      end

      test "stylesheet_link_tag with multiple sources and a shorthand host" do
        assert_optimized_snapshot('<%= stylesheet_link_tag "application", "admin", host: %>', { host: "example.com" })
      end

      test "stylesheet_link_tag with a braced host" do
        assert_optimized_snapshot('<%= stylesheet_link_tag "application", { host: "example.com" } %>')
      end

      test "stylesheet_link_tag with a braced string key host" do
        assert_optimized_snapshot('<%= stylesheet_link_tag "application", { "host" => "example.com" } %>')
      end

      test "stylesheet_link_tag with a braced attribute" do
        assert_optimized_snapshot('<%= stylesheet_link_tag "application", { media: "print" } %>')
      end

      test "stylesheet_link_tag with multiple sources and a braced host" do
        assert_optimized_snapshot('<%= stylesheet_link_tag "application", "admin", { host: "example.com" } %>')
      end

      test "stylesheet_link_tag with an empty braced hash" do
        assert_optimized_snapshot('<%= stylesheet_link_tag "application", {} %>')
      end

      test "stylesheet_link_tag with braced integrity true is not transformed" do
        assert_optimized_snapshot('<%= stylesheet_link_tag "application", { integrity: true } %>')
      end

      test "stylesheet_link_tag with only options is not transformed" do
        assert_optimized_snapshot('<%= stylesheet_link_tag host: "example.com" %>')
      end

      test "stylesheet_link_tag with only braced options is not transformed" do
        assert_optimized_snapshot('<%= stylesheet_link_tag({ host: "example.com" }) %>')
      end
    end
  end
end
