# frozen_string_literal: true

require_relative "action_view_test_helper"

module Engine
  module ActionView
    class EscapingTest < Minitest::Spec
      include ActionViewTestHelper

      describe "attribute values" do
        test "ampersand" do
          assert_optimized_snapshot('<%= tag.div title: "a&b" %>')
        end

        test "double quote" do
          assert_optimized_snapshot(%q(<%= tag.div title: 'a"b' %>))
        end

        test "single quote and angle brackets" do
          assert_optimized_snapshot(%q(<%= tag.div title: "it's <b>" %>))
        end

        test "an entity is escaped again" do
          assert_optimized_snapshot('<%= tag.div title: "a&amp;b" %>')
        end

        test "newlines and tabs stay as they are" do
          assert_optimized_snapshot('<%= tag.div title: "a\n\tb" %>')
        end

        test "symbol value" do
          assert_optimized_snapshot('<%= tag.div title: :"a&b" %>')
        end

        test "hash rocket key" do
          assert_optimized_snapshot('<%= tag.div "data-x" => "a&b" %>')
        end

        test "class array" do
          assert_optimized_snapshot('<%= tag.div class: ["[&>svg]:size-4", "flex"] %>')
        end

        test "data and aria hashes" do
          assert_optimized_snapshot('<%= tag.div data: { action: "click->menu#open" }, aria: { label: "Q&A" } %>')
        end

        test "void element" do
          assert_optimized_snapshot('<%= tag.img src: "open & shut.png" %>')
        end

        test "static parts of an interpolated string" do
          assert_optimized_snapshot('<%= tag.div title: "a&#{n}<" %>', { n: 1 })
        end

        test "static and dynamic parts of an interpolated string" do
          assert_optimized_snapshot('<%= tag.div title: "a&#{value}" %>', { value: %(b&"c") })
        end

        test "adjacent string literals" do
          assert_optimized_snapshot(<<~'ERB')
            <%= tag.div data: { action: "click->menu#open " \
                                        "keydown->menu#close" } %>
          ERB
        end
      end

      describe "content" do
        test "string argument" do
          assert_optimized_snapshot(%q(<%= tag.div "it's a<b & \"c\"" %>))
        end

        test "inline block" do
          assert_optimized_snapshot('<%= tag.div { "a<b" } %>')
        end

        test "script and style elements" do
          assert_optimized_snapshot('<%= tag.script "a && b" %><%= tag.style "a > b" %>')
        end

        test "behind a postfix conditional" do
          assert_optimized_snapshot('<%= tag.div "a&b", title: "c&d" if show %>', { show: true })
        end

        test "in a ternary" do
          assert_optimized_snapshot('<%= show ? tag.div("a&b") : tag.p("c&d") %>', { show: false })
        end

        test "html_safe and raw content" do
          assert_optimized_snapshot('<%= tag.b "a&b".html_safe %><%= tag.i raw("a&b") %>')
        end
      end

      describe "escape option" do
        test "false leaves attribute values and content alone" do
          assert_optimized_snapshot('<%= tag.div "a<b", title: "a&b", data: { x: "c&d" }, escape: false %>')
        end

        test "false still replaces a double quote in an attribute value" do
          assert_optimized_snapshot(%q(<%= tag.div 'a"b', title: 'a"b', escape: false %>))
        end

        test "false with static parts of an interpolated string" do
          assert_optimized_snapshot('<%= tag.div title: "a&\"#{n}", escape: false %>', { n: 1 })
        end

        test "false with a block" do
          assert_optimized_snapshot('<%= tag.div title: "a&b", escape: false do %>c & d<% end %>')
        end

        test "false behind a postfix conditional" do
          assert_optimized_snapshot('<%= tag.div("a&b", escape: false) if show %>', { show: true })
        end

        test "nil" do
          assert_optimized_snapshot('<%= tag.div "a<b", title: "a&b", escape: nil %>')
        end

        test "true" do
          assert_optimized_snapshot('<%= tag.div "a<b", title: "a&b", escape: true %>')
        end

        test "false only applies to the helper it was given to" do
          assert_optimized_snapshot('<%= tag.div title: "a&b", escape: false do %><%= tag.p "c&d" %><% end %>')
        end

        test "false on turbo_frame_tag" do
          assert_optimized_snapshot('<%= turbo_frame_tag "a&b", title: "c&d", escape: false %>')
        end

        test "false as the fourth argument of content_tag" do
          assert_optimized_snapshot('<%= content_tag(:div, "a<b", nil, false) %>')
        end

        test "the word escape in a value" do
          assert_optimized_snapshot('<%= tag.div "escape: false & more" %>')
        end

        test "false still escapes the string an inline block returns" do
          assert_optimized_snapshot('<%= tag.div(title: "a&b", escape: false) { "c<d" } %>')
        end

        test "false with content in both an argument and an inline block" do
          assert_optimized_snapshot('<%= tag.div("x<y", escape: false) { "c<d" } %>')
        end
      end

      describe "helpers" do
        test "content_tag" do
          assert_optimized_snapshot('<%= content_tag :div, "a<b", title: "a&b" %>')
        end

        test "link_to" do
          assert_optimized_snapshot('<%= link_to "Q&A", "/a?b=1&c=2", title: "a&b" %>')
        end

        test "link_to with a block" do
          assert_optimized_snapshot('<%= link_to "/a?b=1&c=2" do %>Q & A<% end %>')
        end

        test "link_to with an inline block" do
          assert_optimized_snapshot('<%= link_to("/a?b=1&c=2") { "Q&A" } %>')
        end

        test "link_to without a name" do
          assert_optimized_snapshot('<%= link_to nil, "/a?b=1&c=2" %>')
        end

        test "turbo_frame_tag" do
          assert_optimized_snapshot('<%= turbo_frame_tag "a&b", src: "/x?a=1&b=2" %>')
        end

        test "turbo_frame_tag with a symbol and a block" do
          assert_optimized_snapshot('<%= turbo_frame_tag :"a&b" do %>c & d<% end %>')
        end

        test "image_tag" do
          assert_optimized_snapshot('<%= image_tag "https://example.com/a.png?a=1&b=2" %>')
        end

        test "javascript_include_tag with several sources" do
          assert_optimized_snapshot('<%= javascript_include_tag "https://example.com/a.js?a=1&b=2", "https://example.com/b.js?a=1&b=2" %>')
        end

        test "stylesheet_link_tag" do
          assert_optimized_snapshot('<%= stylesheet_link_tag "https://example.com/a.css?a=1&b=2", title: "a&b" %>')
        end

        test "javascript_tag leaves its content alone" do
          assert_optimized_snapshot(%q[<%= javascript_tag "if (a < b && c) alert('d')", id: "a&b" %>])
        end

        test "javascript_tag with a block leaves its content alone" do
          assert_optimized_snapshot('<%= javascript_tag id: "a&b" do %>if (a < b && c) alert("d")<% end %>')
        end

        test "tag.attributes" do
          assert_optimized_snapshot(%q(<div <%= tag.attributes(title: 'a"b', data: { x: "a&b" }, lang: :"a&b") %>></div>))
        end

        test "tag.attributes with static parts of an interpolated string" do
          assert_optimized_snapshot('<div <%= tag.attributes(title: "a&#{n}") %>></div>', { n: 1 })
        end

        test "tag.attributes with adjacent string literals" do
          assert_optimized_snapshot(<<~'ERB')
            <div <%= tag.attributes(data: { action: "click->menu#open " \
                                                    "keydown->menu#close" }) %>></div>
          ERB
        end

        test "tag.attributes in a conditional" do
          assert_optimized_snapshot('<div <% if show %><%= tag.attributes(title: "a&b") %><% end %>></div>', { show: true })
        end
      end

      describe "markup written in the template" do
        test "keeps its attribute values and text" do
          assert_optimized_snapshot(%q(<a href="/a?b=1&c=2" title='a"b' data-action = "click->menu#open">a & b &copy;</a>))
        end

        test "keeps its attribute values next to tag.attributes" do
          assert_optimized_snapshot('<div title="a&b" <%= tag.attributes(id: "c&d") %> lang="e&f"></div>')
        end

        test "stays as it is inside a helper block" do
          assert_optimized_snapshot('<%= tag.div title: "a&b" do %>c & d <b title="e&f">"g"</b><%= tag.i "h&i" %> & j<% end %>')
        end
      end
    end
  end
end
