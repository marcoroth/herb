# frozen_string_literal: true

require_relative "../../../test_helper"

module Analyze::ActionView::AssetTagHelper
  class JavaScriptIncludeTagTest < Minitest::Spec
    include SnapshotUtils

    test "javascript_include_tag with single source" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "application" %>
      HTML
    end

    test "javascript_include_tag with multiple sources" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "application", "vendor" %>
      HTML
    end

    test "javascript_include_tag with defer" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "application", defer: true %>
      HTML
    end

    test "javascript_include_tag with nonce true" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "application", nonce: true %>
      HTML
    end

    test "javascript_include_tag with data attributes" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "application", data: { turbo_track: "reload" } %>
      HTML
    end

    test "javascript_include_tag with asset_path" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag asset_path("application.js") %>
      HTML
    end

    test "javascript_include_tag with URL" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "http://www.example.com/xmlhr" %>
      HTML
    end

    test "javascript_include_tag with protocol-relative URL" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "//cdn.example.com/app.js" %>
      HTML
    end

    test "javascript_include_tag with host and protocol" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "xmlhr", host: "localhost", protocol: "https" %>
      HTML
    end

    test "javascript_include_tag with URL ending in .js" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "http://www.example.com/xmlhr.js" %>
      HTML
    end

    test "javascript_include_tag with URL and nonce" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "http://www.example.com/xmlhr.js", nonce: true %>
      HTML
    end

    test "javascript_include_tag with URL and async" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "http://www.example.com/xmlhr.js", async: true %>
      HTML
    end

    test "javascript_include_tag with URL and defer" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "http://www.example.com/xmlhr.js", defer: true %>
      HTML
    end

    test "javascript_include_tag with extname false" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "template.jst", extname: false %>
      HTML
    end

    test "javascript_include_tag with .js extension" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "xmlhr.js" %>
      HTML
    end

    test "javascript_include_tag with multiple sources including path" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "common.javascript", "/elsewhere/cools" %>
      HTML
    end

    test "javascript_include_tag with defer as string" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "application", defer: "true" %>
      HTML
    end

    test "javascript_include_tag with interpolated nonce" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= javascript_include_tag "application", nonce: "static-#{dynamic}" %>
      HTML
    end

    test "javascript_include_tag with nonce false" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "application", nonce: false %>
      HTML
    end

    test "javascript_include_tag with skip_pipeline" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "application", skip_pipeline: true %>
      HTML
    end

    test "javascript_include_tag with splat sources is not transformed" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag *scripts %>
      HTML
    end

    test "javascript_include_tag with array source is not transformed" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag %w[application admin] %>
      HTML
    end

    test "javascript_include_tag with integrity true is not transformed" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "application", integrity: true %>
      HTML
    end

    test "javascript_include_tag with a splat" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "application", **attrs %>
      HTML
    end

    test "javascript_include_tag with a hash rocket host" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "application", :host => "example.com" %>
      HTML
    end

    test "javascript_include_tag with a string key host" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "application", "host" => "example.com" %>
      HTML
    end

    test "javascript_include_tag with a quoted symbol key host" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "application", "host": "example.com" %>
      HTML
    end

    test "javascript_include_tag with a shorthand host" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "application", host: %>
      HTML
    end

    test "javascript_include_tag with a shorthand host and protocol" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "application", host:, protocol: "https" %>
      HTML
    end

    test "javascript_include_tag with multiple sources and hash rocket path options" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "application", "admin", :host => "example.com", "protocol" => "https" %>
      HTML
    end

    test "javascript_include_tag with multiple sources and a shorthand host" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "application", "admin", host: %>
      HTML
    end

    test "javascript_include_tag with a braced host" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "application", { host: "example.com" } %>
      HTML
    end

    test "javascript_include_tag with a braced string key host" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "application", { "host" => "example.com" } %>
      HTML
    end

    test "javascript_include_tag with a braced attribute" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "application", { defer: true } %>
      HTML
    end

    test "javascript_include_tag with multiple sources and a braced host" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "application", "admin", { host: "example.com" } %>
      HTML
    end

    test "javascript_include_tag with an empty braced hash" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "application", {} %>
      HTML
    end

    test "javascript_include_tag with braced integrity true is not transformed" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "application", { integrity: true } %>
      HTML
    end

    test "javascript_include_tag with only options is not transformed" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag host: "example.com" %>
      HTML
    end

    test "javascript_include_tag with only braced options is not transformed" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag({ host: "example.com" }) %>
      HTML
    end
  end
end
