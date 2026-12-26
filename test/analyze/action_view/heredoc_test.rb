# frozen_string_literal: true

require_relative "../../test_helper"

module Analyze::ActionView
  class HeredocTest < Minitest::Spec
    include SnapshotUtils

    test "option with a direct heredoc" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= image_tag "icon.png", alt: <<~ALT
          Icon
        ALT
        %>
      HTML
    end

    test "option with a direct interpolated heredoc" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= image_tag "icon.png", alt: <<~ALT
          Icon #{name}
        ALT
        %>
      HTML
    end

    test "option with a heredoc nested in a call" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= image_tag "icon.png", alt: format(<<~ALT, name)
          Icon %s
        ALT
        %>
      HTML
    end

    test "option with a heredoc nested in an interpolation" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= tag.div "Content", title: "Icon #{format(<<~TITLE, name)}"
          %s
        TITLE
        %>
      HTML
    end

    test "option with a heredoc in a static array" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= tag.div "Content", class: [<<~CLASS, "card"]
          box
        CLASS
        %>
      HTML
    end

    test "option with an interpolated heredoc in an array" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= tag.div "Content", class: [<<~CLASS, "card"]
          #{size}
        CLASS
        %>
      HTML
    end

    test "path option with a direct heredoc" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= javascript_include_tag "application", host: <<~HOST
          example.com
        HOST
        %>
      HTML
    end

    test "nested data option with a direct heredoc" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= tag.div "Content", data: { label: <<~LABEL }
          Label
        LABEL
        %>
      HTML
    end

    test "nested data option with a heredoc nested in a call" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= tag.div "Content", data: { label: format(<<~LABEL, name) }
          Label %s
        LABEL
        %>
      HTML
    end

    test "nested aria option with a heredoc nested in a call" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= tag.div "Content", aria: { label: format(<<~LABEL, name) }
          Label %s
        LABEL
        %>
      HTML
    end

    test "splat with a heredoc" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= tag.div "Content", **attributes(<<~TITLE)
          Title
        TITLE
        %>
      HTML
    end

    test "content_tag with direct heredoc content" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= content_tag :div, <<~TEXT
          Content
        TEXT
        %>
      HTML
    end

    test "content_tag with interpolated heredoc content" do
      assert_parsed_snapshot(<<~'HTML', action_view_helpers: true)
        <%= content_tag :div, <<~TEXT
          Content #{name}
        TEXT
        %>
      HTML
    end

    test "content_tag with a heredoc in an inline block" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= content_tag(:div) { format(<<~TEXT, name) }
          Content %s
        TEXT
        %>
      HTML
    end

    test "content_tag block with a heredoc nested in an option" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= content_tag :div, title: format(<<~TITLE, name) do
          Title %s
        TITLE
        %>
          Content
        <% end %>
      HTML
    end

    test "link_to with a heredoc in the url" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= link_to "Post", <<~URL.chomp
          /posts/1
        URL
        %>
      HTML
    end

    test "link_to with a direct heredoc in the url options" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= link_to "Post", controller: <<~CONTROLLER
          posts
        CONTROLLER
        %>
      HTML
    end

    test "link_to with a direct heredoc option" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= link_to "Post", "/posts/1", title: <<~TITLE
          Post
        TITLE
        %>
      HTML
    end

    test "turbo_frame_tag with a heredoc nested in an option" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= turbo_frame_tag "post", src: format(<<~SRC.chomp, id)
          /posts/%s
        SRC
        %>
      HTML
    end

    test "stylesheet_link_tag with multiple sources and a heredoc nested in an option" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= stylesheet_link_tag "application", "print", title: format(<<~TITLE, name)
          Title %s
        TITLE
        %>
      HTML
    end

    test "tag.attributes with a heredoc nested in an option" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <div <%= tag.attributes title: format(<<~TITLE, name)
          Title %s
        TITLE
        %>></div>
      HTML
    end

    test "postfix conditional with a heredoc option" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= tag.div "Content", title: <<~TITLE if show
          Title
        TITLE
        %>
      HTML
    end

    test "ternary conditional with a heredoc option" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= show ? tag.div("Content", title: <<~TITLE) : tag.p("Hidden")
          Title
        TITLE
        %>
      HTML
    end

    test "option with a left shift" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true)
        <%= tag.div "Content", title: 1 << 2 %>
      HTML
    end
  end
end
