# frozen_string_literal: true

require_relative "action_view_test_helper"

module Engine
  module ActionView
    class TurboFrameTagTest < Minitest::Spec
      include ActionViewTestHelper

      test "turbo_frame_tag with block" do
        assert_optimized_snapshot(<<~ERB)
          <%= turbo_frame_tag "tray" do %>
            Content
          <% end %>
        ERB
      end

      test "turbo_frame_tag without block" do
        assert_optimized_snapshot('<%= turbo_frame_tag "tray" %>')
      end

      test "turbo_frame_tag with src" do
        assert_optimized_snapshot('<%= turbo_frame_tag "tray", src: "/path" %>')
      end

      test "turbo_frame_tag with src and target" do
        assert_optimized_snapshot('<%= turbo_frame_tag "tray", src: "/path", target: "_top" %>')
      end

      test "turbo_frame_tag with loading lazy" do
        assert_optimized_snapshot('<%= turbo_frame_tag "tray", src: "/path", loading: "lazy" %>')
      end

      test "turbo_frame_tag with class and block" do
        assert_optimized_snapshot(<<~ERB)
          <%= turbo_frame_tag "tray", class: "frame" do %>
            Content
          <% end %>
        ERB
      end

      test "turbo_frame_tag with variable id" do
        assert_optimized_snapshot(
          "<%= turbo_frame_tag dom_id do %>Content<% end %>",
          { dom_id: "post_1" }
        )
      end

      test "turbo_frame_tag with data attributes" do
        assert_optimized_snapshot('<%= turbo_frame_tag "tray", data: { controller: "frame" } do %>Content<% end %>')
      end

      # TODO: Attribute ordering (src before id vs after)
      test "turbo_frame_tag with a splat" do
        assert_optimized_mismatch_snapshot('<%= turbo_frame_tag "tray", **attrs do %>x<% end %>', { attrs: { src: "/tray", loading: "lazy" } })
      end

      test "turbo_frame_tag with an argument splat" do
        assert_optimized_snapshot('<%= turbo_frame_tag("tray", *rest) %>', { rest: ["items"] })
      end

      test "turbo_frame_tag with a block argument" do
        assert_optimized_snapshot('<%= turbo_frame_tag("tray", &block) %>', { block: BlockArgument.new("Content") })
      end
    end
  end
end
