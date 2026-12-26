# frozen_string_literal: true

require_relative "action_view_test_helper"

module Engine
  module ActionView
    class HeredocTest < Minitest::Spec
      include ActionViewTestHelper

      test "option with a direct heredoc" do
        assert_optimized_snapshot(<<~ERB)
          <%= image_tag "/icon.png", alt: <<~TEXT
            Icon
          TEXT
          %>
        ERB
      end

      test "option with a direct interpolated heredoc" do
        assert_optimized_snapshot(<<~'ERB', { name: "One" })
          <%= image_tag "/icon.png", alt: <<~TEXT
            Icon #{name}
          TEXT
          %>
        ERB
      end

      test "option with a heredoc nested in a call" do
        assert_optimized_snapshot(<<~ERB, { name: "One" })
          <%= image_tag "/icon.png", alt: format(<<~TEXT, name)
            Icon %s
          TEXT
          %>
        ERB
      end

      test "option with a heredoc nested in an interpolation" do
        assert_optimized_snapshot(<<~'ERB', { name: "One" })
          <%= tag.div "Content", title: "Icon #{format(<<~TEXT, name)}"
            %s
          TEXT
          %>
        ERB
      end

      test "option with a heredoc in a static array" do
        assert_optimized_snapshot(<<~ERB)
          <%= tag.div "Content", class: [<<~TEXT, "card"]
            box
          TEXT
          %>
        ERB
      end

      test "option with an interpolated heredoc in an array" do
        assert_optimized_snapshot(<<~'ERB', { size: "box" })
          <%= tag.div "Content", class: [<<~TEXT, "card"]
            #{size}
          TEXT
          %>
        ERB
      end

      test "path option with a direct heredoc" do
        assert_optimized_snapshot(<<~ERB)
          <%= javascript_include_tag "/application.js", host: <<~TEXT
            example.com
          TEXT
          %>
        ERB
      end

      test "nested data option with a direct heredoc" do
        assert_optimized_snapshot(<<~ERB)
          <%= tag.div "Content", data: { label: <<~TEXT }
            Label
          TEXT
          %>
        ERB
      end

      test "nested data option with a heredoc nested in a call" do
        assert_optimized_snapshot(<<~ERB, { name: "One" })
          <%= tag.div "Content", data: { label: format(<<~TEXT, name) }
            Label %s
          TEXT
          %>
        ERB
      end

      test "nested aria option with a heredoc nested in a call" do
        assert_optimized_snapshot(<<~ERB, { name: "One" })
          <%= tag.div "Content", aria: { label: format(<<~TEXT, name) }
            Label %s
          TEXT
          %>
        ERB
      end

      test "splat with a heredoc" do
        assert_optimized_snapshot(<<~ERB)
          <%= tag.div "Content", **{ title: <<~TEXT }
            Title
          TEXT
          %>
        ERB
      end

      test "content_tag with direct heredoc content" do
        assert_optimized_snapshot(<<~ERB)
          <%= content_tag :div, <<~TEXT
            Content
          TEXT
          %>
        ERB
      end

      test "content_tag with interpolated heredoc content" do
        assert_optimized_snapshot(<<~'ERB', { name: "One" })
          <%= content_tag :div, <<~TEXT
            Content #{name}
          TEXT
          %>
        ERB
      end

      test "content_tag with a heredoc in an inline block" do
        assert_optimized_snapshot(<<~ERB, { name: "One" })
          <%= content_tag(:div) { format(<<~TEXT, name) }
            Content %s
          TEXT
          %>
        ERB
      end

      test "link_to with a heredoc in the url" do
        assert_optimized_snapshot(<<~ERB)
          <%= link_to "Post", <<~TEXT.chomp
            /posts/1
          TEXT
          %>
        ERB
      end

      test "link_to with a heredoc nested in an option" do
        assert_optimized_snapshot(<<~ERB, { name: "One" })
          <%= link_to "Post", "/posts/1", title: format(<<~TEXT, name)
            Post %s
          TEXT
          %>
        ERB
      end

      test "turbo_frame_tag with a heredoc nested in an option" do
        assert_optimized_snapshot(<<~ERB, { id: 1 })
          <%= turbo_frame_tag "post", src: format(<<~TEXT.chomp, id)
            /posts/%s
          TEXT
          %>
        ERB
      end

      test "javascript_tag with interpolated heredoc content" do
        assert_optimized_snapshot(<<~'ERB', { id: 1 })
          <%= javascript_tag <<~TEXT
            console.log(#{id})
          TEXT
          %>
        ERB
      end

      test "stylesheet_link_tag with multiple sources and a heredoc nested in an option" do
        assert_optimized_snapshot(<<~ERB, { name: "One" })
          <%= stylesheet_link_tag "/application.css", "/print.css", title: format(<<~TEXT, name)
            Title %s
          TEXT
          %>
        ERB
      end

      test "postfix conditional with a heredoc option" do
        assert_optimized_snapshot(<<~ERB, { show: true })
          <%= tag.div "Content", title: <<~TEXT if show
            Title
          TEXT
          %>
        ERB
      end

      test "ternary conditional with a heredoc option" do
        assert_optimized_snapshot(<<~ERB, { show: true })
          <%= show ? tag.div("Content", title: <<~TEXT) : tag.p("Hidden")
            Title
          TEXT
          %>
        ERB
      end

      test "tag.attributes with a heredoc nested in an option" do
        assert_optimized_snapshot(<<~ERB, { name: "One" })
          <div <%= tag.attributes title: format(<<~TEXT, name)
            Title %s
          TEXT
          %>></div>
        ERB
      end

      test "content_tag block with a heredoc nested in an option" do
        assert_optimized_snapshot(<<~ERB, evaluate: false)
          <%= content_tag :div, title: format(<<~TEXT, name) do
            Title %s
          TEXT
          %>
            Content
          <% end %>
        ERB
      end
    end
  end
end
