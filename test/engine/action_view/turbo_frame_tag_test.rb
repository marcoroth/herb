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

      test "turbo_frame_tag with a splat" do
        assert_optimized_snapshot('<%= turbo_frame_tag "tray", **attrs do %>x<% end %>', { attrs: { src: "/tray", loading: "lazy" } })
      end

      test "turbo_frame_tag with a splat carrying a src hash" do
        assert_optimized_snapshot('<%= turbo_frame_tag "tray", **attrs do %>x<% end %>', { attrs: { src: { controller: "trays", action: "show" } } })
      end

      test "turbo_frame_tag with only a splat" do
        assert_optimized_snapshot("<%= turbo_frame_tag(**attrs) do %>x<% end %>", { attrs: { loading: "lazy" } })
      end

      test "turbo_frame_tag with a splat keeps the template's locals" do
        assert_optimized_snapshot('<% src = "/keep" %><%= turbo_frame_tag "tray", **attrs do %>x<% end %><%= src %>', { attrs: { src: "/tray" } })
      end

      test "turbo_frame_tag with a braced hash id and a splat" do
        assert_optimized_snapshot("<%= turbo_frame_tag({ a: 1 }, **attrs) do %>x<% end %>", { attrs: { loading: "lazy" } })
      end
    end
  end
end
