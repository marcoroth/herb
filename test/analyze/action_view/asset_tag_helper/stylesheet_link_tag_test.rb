# frozen_string_literal: true

require_relative "../../../test_helper"

module Analyze::ActionView::AssetTagHelper
  class StylesheetLinkTagTest < Minitest::Spec
    include SnapshotUtils

    test "stylesheet_link_tag with source" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "style" %>
      HTML
    end

    test "stylesheet_link_tag with source including extension" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "style.css" %>
      HTML
    end

    test "stylesheet_link_tag with URL" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "http://www.example.com/style.css" %>
      HTML
    end

    test "stylesheet_link_tag with extname false, skip_pipeline and rel" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "style.less", extname: false, skip_pipeline: true, rel: "stylesheet/less" %>
      HTML
    end

    test "stylesheet_link_tag with media all" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "style", media: "all" %>
      HTML
    end

    test "stylesheet_link_tag with media print" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "style", media: "print" %>
      HTML
    end

    test "stylesheet_link_tag with multiple sources" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "random.styles", "/css/stylish" %>
      HTML
    end

    test "stylesheet_link_tag with protocol-relative URL" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "//cdn.example.com/style.css" %>
      HTML
    end

    test "stylesheet_link_tag with host and protocol" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "style", host: "localhost", protocol: "https" %>
      HTML
    end

    test "stylesheet_link_tag with skip_pipeline" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "application", skip_pipeline: true %>
      HTML
    end

    test "stylesheet_link_tag with rel" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "application", rel: "preload" %>
      HTML
    end

    test "stylesheet_link_tag with nonce true" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "application", nonce: true %>
      HTML
    end

    test "stylesheet_link_tag with nonce false" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "application", nonce: false %>
      HTML
    end

    test "stylesheet_link_tag with interpolated nonce" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= stylesheet_link_tag "application", nonce: "static-#{dynamic}" %>
      HTML
    end

    test "stylesheet_link_tag with data attributes" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "application", data: { turbo_track: "reload" } %>
      HTML
    end

    test "stylesheet_link_tag with asset_path" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag asset_path("application.css") %>
      HTML
    end

    test "stylesheet_link_tag with variable source" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag stylesheet %>
      HTML
    end

    test "stylesheet_link_tag with multiple sources and media" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "application", "admin", media: "all" %>
      HTML
    end

    test "stylesheet_link_tag with :app is not transformed" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag :app, "data-turbo-track": "reload" %>
      HTML
    end

    test "stylesheet_link_tag with :all is not transformed" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag :all, media: "all" %>
      HTML
    end

    test "stylesheet_link_tag with symbol source" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag :application %>
      HTML
    end

    test "stylesheet_link_tag with splat sources is not transformed" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag *stylesheets %>
      HTML
    end

    test "stylesheet_link_tag with array source is not transformed" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag %w[application admin] %>
      HTML
    end

    test "stylesheet_link_tag with integrity true is not transformed" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "application", integrity: true %>
      HTML
    end

    test "stylesheet_link_tag with integrity string" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "application", integrity: "sha256-abc" %>
      HTML
    end

    test "stylesheet_link_tag with a hash rocket host" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "application", :host => "example.com" %>
      HTML
    end

    test "stylesheet_link_tag with a string key host" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "application", "host" => "example.com" %>
      HTML
    end

    test "stylesheet_link_tag with a quoted symbol key host" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "application", "host": "example.com" %>
      HTML
    end

    test "stylesheet_link_tag with a shorthand host" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "application", host: %>
      HTML
    end

    test "stylesheet_link_tag with a shorthand host and protocol" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "application", host:, protocol: "https" %>
      HTML
    end

    test "stylesheet_link_tag with multiple sources and hash rocket path options" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "application", "admin", :host => "example.com", "protocol" => "https" %>
      HTML
    end

    test "stylesheet_link_tag with multiple sources and a shorthand host" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "application", "admin", host: %>
      HTML
    end

    test "stylesheet_link_tag with a braced host" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "application", { host: "example.com" } %>
      HTML
    end

    test "stylesheet_link_tag with a braced string key host" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "application", { "host" => "example.com" } %>
      HTML
    end

    test "stylesheet_link_tag with a braced attribute" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "application", { media: "print" } %>
      HTML
    end

    test "stylesheet_link_tag with multiple sources and a braced host" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "application", "admin", { host: "example.com" } %>
      HTML
    end

    test "stylesheet_link_tag with an empty braced hash" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "application", {} %>
      HTML
    end

    test "stylesheet_link_tag with braced integrity true is not transformed" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "application", { integrity: true } %>
      HTML
    end

    test "stylesheet_link_tag with only options is not transformed" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag host: "example.com" %>
      HTML
    end

    test "stylesheet_link_tag with only braced options is not transformed" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag({ host: "example.com" }) %>
      HTML
    end
  end
end
