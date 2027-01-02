# frozen_string_literal: true

require_relative "../../test_helper"

module Analyze::ActionView
  class HeredocArgumentsTest < Minitest::Spec
    include SnapshotUtils

    test "tag with a heredoc option" do
      assert_parsed_snapshot("<%= tag.div title: <<~M\n  x\nM\n%>\n", action_view_helpers: true)
    end

    test "tag with an interpolated heredoc option" do
      assert_parsed_snapshot("<%= tag.div title: <<~M\n  x \#{y}\nM\n%>\n", action_view_helpers: true)
    end

    test "tag with a method called on a heredoc option" do
      assert_parsed_snapshot("<%= tag.div title: <<~M.strip\n  x\nM\n%>\n", action_view_helpers: true)
    end

    test "tag with a heredoc nested in an interpolated option" do
      assert_parsed_snapshot("<%= tag.div title: \"a \#{<<~M.strip}\"\n  x\nM\n%>\n", action_view_helpers: true)
    end

    test "tag with an embedded variable in a heredoc option" do
      assert_parsed_snapshot("<%= tag.div title: <<~M\n  \#@x\nM\n%>\n", action_view_helpers: true)
    end

    test "tag with a heredoc in a class array" do
      assert_parsed_snapshot("<%= tag.div class: [<<~M, \"b\"]\n  a\nM\n%>\n", action_view_helpers: true)
    end

    test "tag with a method called on a heredoc in a class array" do
      assert_parsed_snapshot("<%= tag.div class: [<<~M.strip, \"b\"]\n  a\nM\n%>\n", action_view_helpers: true)
    end

    test "tag with a heredoc in a data hash" do
      assert_parsed_snapshot("<%= tag.div data: { a: <<~M }\n  x\nM\n%>\n", action_view_helpers: true)
    end

    test "tag with a method called on a heredoc in a data hash" do
      assert_parsed_snapshot("<%= tag.div data: { a: <<~M.strip }\n  x\nM\n%>\n", action_view_helpers: true)
    end

    test "tag with a heredoc in a splat" do
      assert_parsed_snapshot("<%= tag.div(**{ title: <<~M })\n  x\nM\n%>\n", action_view_helpers: true)
    end

    test "tag with a heredoc as an option name" do
      assert_parsed_snapshot("<%= tag.div(<<~M.strip => \"x\")\n  title\nM\n%>\n", action_view_helpers: true)
    end

    test "tag with a heredoc as content" do
      assert_parsed_snapshot("<%= tag.p <<~M\n  x\nM\n%>\n", action_view_helpers: true)
    end

    test "tag with a method called on a heredoc as content" do
      assert_parsed_snapshot("<%= tag.p <<~M.strip, id: \"a\"\n  x\nM\n%>\n", action_view_helpers: true)
    end

    test "tag with a method called on a heredoc in an inline block" do
      assert_parsed_snapshot("<%= tag.p { <<~M.strip }\n  x\nM\n%>\n", action_view_helpers: true)
    end

    test "tag with a method called on a heredoc option and a block" do
      assert_parsed_snapshot("<%= tag.div title: <<~M.strip do\n  x\nM\n%>y<% end %>\n", action_view_helpers: true)
    end

    test "tag.attributes with a method called on a heredoc option" do
      assert_parsed_snapshot("<div <%= tag.attributes title: <<~M.strip\n  x\nM\n%>></div>\n", action_view_helpers: true)
    end

    test "content_tag with a method called on a heredoc option" do
      assert_parsed_snapshot("<%= content_tag :div, \"c\", title: <<~M.strip\n  x\nM\n%>\n", action_view_helpers: true)
    end

    test "link_to with a method called on a heredoc option" do
      assert_parsed_snapshot("<%= link_to \"D\", \"/d\", title: <<~M.strip\n  x\nM\n%>\n", action_view_helpers: true)
    end

    test "link_to with a method called on a heredoc option and a block" do
      assert_parsed_snapshot("<%= link_to \"/d\", title: <<~M.strip do\n  x\nM\n%>D<% end %>\n", action_view_helpers: true)
    end

    test "link_to with a heredoc as the URL" do
      assert_parsed_snapshot("<%= link_to \"D\", <<~M\n  /d\nM\n%>\n", action_view_helpers: true)
    end

    test "link_to with a heredoc in the URL options" do
      assert_parsed_snapshot("<%= link_to \"D\", controller: <<~M\n  x\nM\n%>\n", action_view_helpers: true)
    end

    test "image_tag with a heredoc source" do
      assert_parsed_snapshot("<%= image_tag <<~M\n  /icon.png\nM\n%>\n", action_view_helpers: true)
    end

    test "image_tag with a method called on a heredoc option" do
      assert_parsed_snapshot("<%= image_tag \"/icon.png\", alt: <<~M.strip\n  x\nM\n%>\n", action_view_helpers: true)
    end

    test "javascript_include_tag with a heredoc path option" do
      assert_parsed_snapshot("<%= javascript_include_tag \"a\", host: <<~M\n  x\nM\n%>\n", action_view_helpers: true)
    end

    test "javascript_include_tag with a heredoc as the second source" do
      assert_parsed_snapshot("<%= javascript_include_tag \"/a.js\", <<~M.strip\n  /b.js\nM\n%>\n", action_view_helpers: true)
    end

    test "stylesheet_link_tag with a method called on a heredoc option" do
      assert_parsed_snapshot("<%= stylesheet_link_tag \"/a.css\", media: <<~M.strip\n  print\nM\n%>\n", action_view_helpers: true)
    end

    test "javascript_tag with a method called on a heredoc as content" do
      assert_parsed_snapshot("<%= javascript_tag <<~M.strip\n  x()\nM\n%>\n", action_view_helpers: true)
    end

    test "turbo_frame_tag with a method called on a heredoc as the id" do
      assert_parsed_snapshot("<%= turbo_frame_tag <<~M.strip\n  x\nM\n%>\n", action_view_helpers: true)
    end

    test "postfix conditional with a heredoc option" do
      assert_parsed_snapshot("<%= tag.div(title: <<~M) if y\n  x\nM\n%>\n", action_view_helpers: true)
    end

    test "postfix conditional with a heredoc in the condition" do
      assert_parsed_snapshot("<%= tag.div if y == <<~M\n  x\nM\n%>\n", action_view_helpers: true)
    end

    test "postfix conditional with a static heredoc" do
      assert_parsed_snapshot("<%= <<~M if y\n  x\nM\n%>\n", action_view_helpers: true)
    end

    test "ternary conditional with a heredoc option" do
      assert_parsed_snapshot("<%= y ? tag.div(title: <<~M) : nil\n  x\nM\n%>\n", action_view_helpers: true)
    end

    test "ternary conditional with a static heredoc" do
      assert_parsed_snapshot("<%= y ? <<~M : nil\n  x\nM\n%>\n", action_view_helpers: true)
    end

    test "postfix conditional with a complete heredoc in the condition" do
      assert_parsed_snapshot("<%= tag.div if (y == <<~M\n  x\nM\n) %>\n", action_view_helpers: true)
    end

    test "postfix unless with a complete heredoc in the condition" do
      assert_parsed_snapshot("<%= tag.div unless (y == <<~M\n  x\nM\n) %>\n", action_view_helpers: true)
    end

    test "postfix conditional with a complete heredoc in the body" do
      assert_parsed_snapshot("<%= format(<<~M\n  x\nM\n) if y %>\n", action_view_helpers: true)
    end

    test "postfix conditional with tag.attributes and a complete heredoc in the condition" do
      assert_parsed_snapshot("<div <%= tag.attributes(id: 1) if (y == <<~M\n  x\nM\n) %>></div>\n", action_view_helpers: true)
    end

    test "postfix conditional with a complete and a cut off heredoc in the condition" do
      assert_parsed_snapshot("<%= tag.div if (y == <<~A\n  x\nA\n) || z == <<~B\n  x\nB\n%>\n", action_view_helpers: true)
    end

    test "ternary conditional with a complete heredoc in the condition" do
      assert_parsed_snapshot("<%= (y == <<~M\n  x\nM\n) ? tag.div : nil %>\n", action_view_helpers: true)
    end

    test "ternary conditional with a complete heredoc in a branch" do
      assert_parsed_snapshot("<%= y ? format(<<~M\n  x\nM\n) : nil %>\n", action_view_helpers: true)
    end
  end
end
