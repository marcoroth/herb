# frozen_string_literal: true

require_relative "../../../test_helper"

module Analyze::ActionView::TagHelper
  class TurboFrameTagTest < Minitest::Spec
    include SnapshotUtils

    test "turbo_frame_tag with block" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= turbo_frame_tag "tray" do %>
          Content
        <% end %>
      HTML
    end

    test "turbo_frame_tag with string id" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= turbo_frame_tag "tray" %>
      HTML
    end

    test "turbo_frame_tag with src attribute" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= turbo_frame_tag "tray", src: tray_path(tray) %>
      HTML
    end

    test "turbo_frame_tag with src and target attributes" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= turbo_frame_tag "tray", src: tray_path(tray), target: "_top" %>
      HTML
    end

    test "turbo_frame_tag with loading lazy" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= turbo_frame_tag "tray", src: tray_path(tray), loading: "lazy" %>
      HTML
    end

    test "turbo_frame_tag with target attribute" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= turbo_frame_tag "tray", target: "other_tray" %>
      HTML
    end

    test "turbo_frame_tag with class attribute" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= turbo_frame_tag "tray", class: "frame" do %>
          Content
        <% end %>
      HTML
    end

    test "turbo_frame_tag with data attributes" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= turbo_frame_tag "tray", data: { controller: "frame", action: "click->frame#load" } do %>
          Content
        <% end %>
      HTML
    end

    test "turbo_frame_tag with variable id" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= turbo_frame_tag dom_id(post) do %>
          Content
        <% end %>
      HTML
    end

    test "turbo_frame_tag with attributes splat" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= turbo_frame_tag "tray", **attributes do %>
          Content
        <% end %>
      HTML
    end

    test "turbo_frame_tag with model wraps in dom_id" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= turbo_frame_tag post do %>
          Content
        <% end %>
      HTML
    end

    test "turbo_frame_tag with instance variable wraps in dom_id" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= turbo_frame_tag @post %>
      HTML
    end

    test "turbo_frame_tag with escape false option" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= turbo_frame_tag "tray", title: "&amp;", escape: false %>
      HTML
    end

    test "turbo_frame_tag with escape nil option" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= turbo_frame_tag "tray", title: "&amp;", escape: nil %>
      HTML
    end

    test "turbo_frame_tag with escape option from a variable" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= turbo_frame_tag "tray", title: "&amp;", escape: @escape %>
      HTML
    end

    test "turbo_frame_tag with an argument splat is not transformed" do
      assert_parsed_snapshot('<%= turbo_frame_tag("tray", *rest) %>', action_view_helpers: true)
    end

    test "turbo_frame_tag with a block argument is not transformed" do
      assert_parsed_snapshot('<%= turbo_frame_tag("tray", &block) %>', action_view_helpers: true)
    end

    test "turbo_frame_tag with an argument splat and a block is not transformed" do
      assert_parsed_snapshot("<%= turbo_frame_tag(*ids) do %>Content<% end %>", action_view_helpers: true)
    end
  end
end
