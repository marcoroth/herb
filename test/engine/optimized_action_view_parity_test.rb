# frozen_string_literal: true

require "action_view"
require "minitest/mock"
require "reactionview/template/handlers/herb/herb"

require_relative "../test_helper"
require_relative "../snapshot_utils"
require_relative "../../lib/herb/engine"
require_relative "../action_view_renderer"
require "herb/engine/visitors/optimize_visitor"

module Engine
  class OptimizedActionViewParityTest < Minitest::Spec
    include SnapshotUtils

    ReActionViewHerb = ReActionView::Template::Handlers::Herb::Herb

    module Settings
      VALUE = "v"
    end

    def assert_matches_erubi(template, locals = {})
      assert_compiled_snapshot(template, visitors: [Herb::Engine::OptimizeVisitor.new])

      herb_result = render_optimized(template, locals)
      erubi_result = Herb::ActionViewRenderer.render(template, locals).to_s

      assert_snapshot_matches(herb_result, { source: template, locals: locals, type: "rendered" }.to_s)
      assert_equal erubi_result, herb_result
    end

    def render_optimized(template, locals)
      engine = ReActionViewHerb.new(template, escape: true, visitors: [Herb::Engine::OptimizeVisitor.new])
      view = ::ActionView::Base.with_empty_template_cache.new(::ActionView::LookupContext.new([]), {}, nil)

      locals.each do |name, value|
        view.define_singleton_method(name) { value }
      end

      view.instance_eval("@output_buffer = ::ActionView::OutputBuffer.new; #{engine.src}", __FILE__, __LINE__).to_s
    end

    test "a block helper with a dynamic tag name" do
      assert_matches_erubi(%(<%= content_tag name, class: "x" do %>hi<% end %>), { name: :p })
    end

    test "a block helper with a dynamic tag name and an attribute splat" do
      assert_matches_erubi(<<~ERB, { name: :p, attrs: { id: "a" } })
        <%= content_tag(name, **attrs) do %>
          hi
        <% end %>
        <p>after</p>
      ERB
    end

    test "a helper with a dynamic tag name and content" do
      assert_matches_erubi(%(<%= content_tag name, "hi" %>), { name: :p })
    end

    test "an attribute evaluated before the splat it changes" do
      assert_matches_erubi(<<~ERB)
        <% attributes = { class: "a" } %>
        <% classes = -> { ["base", attributes.delete(:class)].join(" ") } %>
        <%= content_tag :details, class: classes.call, **attributes do %>x<% end %>
      ERB
    end

    test "a static attribute before a splat still folds" do
      assert_matches_erubi(%(<%= content_tag :p, class: "a", **attrs do %>x<% end %>), { attrs: { id: 1 } })
    end

    test "an image_tag srcset array" do
      assert_matches_erubi(%(<%= image_tag "a.png", srcset: ["a2.png 2x"] %>))
    end

    test "an image_tag srcset hash" do
      assert_matches_erubi(%(<%= image_tag "a.png", srcset: { "a2.png" => "2x" } %>))
    end

    test "an image_tag srcset from an expression" do
      assert_matches_erubi(%(<%= image_tag "a.png", srcset: sources %>), { sources: ["a2.png 2x"] })
    end

    test "an image_tag srcset string still folds" do
      assert_matches_erubi(%(<%= image_tag "a.png", srcset: "a2.png 2x" %>))
    end

    test "the newline after a helper block closed mid-line stays inside the enclosing block" do
      assert_matches_erubi(<<~ERB)
        <% f = -> do %>
          <% capture do %>
            <%= link_to "/x" do %>hi<% end %>
          <% end %>
        <% end %><%= f.call %>
      ERB
    end

    test "the indentation before a helper block closed on its own line" do
      assert_matches_erubi(<<~ERB)
        <ul>
          <%= content_tag :li do %>
            Content
          <% end %>
          <%= content_tag :li do %>A<% end -%>
          x
        </ul>
      ERB
    end

    test "an image_tag srcset in an explicit options hash" do
      assert_matches_erubi(%(<%= image_tag "a.png", { srcset: ["a2.png 2x"] } %>))
    end

    test "an image_tag srcset from an options splat" do
      assert_matches_erubi(%(<%= image_tag "a.png", **{ srcset: { "a2.png" => "2x" } } %>))
    end

    test "an image_tag size from an options splat" do
      assert_matches_erubi(%(<%= image_tag "a.png", **options %>), { options: { size: "16x16" } })
    end

    test "an attribute evaluated before a splat in an explicit options hash" do
      assert_matches_erubi(<<~ERB)
        <% attributes = { class: "a" } %>
        <%= content_tag :details, { class: ["base", attributes.delete(:class)].join(" "), **attributes } do %>x<% end %>
      ERB
    end

    test "a splat that changes an attribute read before it" do
      assert_matches_erubi(%(<% @css = "old" %><%= tag.div(class: @css, **(@css = "new"; {})) %>))
    end

    test "a constant read through a method call before a splat" do
      assert_matches_erubi(%(<%= tag.div(class: settings::VALUE, **attrs) %>), { settings: Settings, attrs: { id: "a" } })
    end

    test "a declined asset tag with several sources renders each source once" do
      assert_matches_erubi(%(<p><%= javascript_include_tag "a", "b", nonce: nonce, **options %></p>), { nonce: "n", options: { defer: true } })
    end

    test "two identical declined asset tags each render" do
      assert_matches_erubi(<<~ERB, { nonce: "n", options: {} })
        <%= stylesheet_link_tag "a", nonce: nonce, **options %>
        <%= stylesheet_link_tag "a", nonce: nonce, **options %>
      ERB
    end

    test "indentation before a close tag with text after it" do
      assert_matches_erubi(%(<%= content_tag :li do %>x\n  <% end %>after\n))
    end

    test "indentation before a close tag at the end of the template" do
      assert_matches_erubi(%(<%= content_tag :li do %>x\n  <% end %>))
    end

    test "indentation before a close tag with a tag after it" do
      assert_matches_erubi(%(<%= content_tag :li do %>x\n  <% end %><%= 1 %>\n))
    end

    test "indentation before a close tag with a statement tag after it" do
      assert_matches_erubi(%(<%= content_tag :li do %>x\n  <% end %><% y = 1 %>\nz\n))
    end

    test "indentation before a close tag nested in another helper" do
      assert_matches_erubi(%(<%= content_tag :ul do %>\n  <%= content_tag :li do %>x\n  <% end %><% end %>\nz\n))
    end

    test "spaces between a code tag and a close tag" do
      assert_matches_erubi(%(<%= content_tag :li do %><% y = 1 %>  <% end %>after\n))
    end

    test "spaces between a code tag and a close tag with a newline after it" do
      assert_matches_erubi(%(<%= content_tag :li do %><% y = 1 %>  <% end %>\nafter\n))
    end

    test "indentation on its own line after a code tag" do
      assert_matches_erubi(%(<%= content_tag :li do %>x<% y = 1 %>\n  <% end %>\nafter\n))
    end

    test "indentation before a close tag with a condition after it" do
      assert_matches_erubi(%(<%= content_tag :li do %>x\n  <% end %><% if true %>y<% end %>\nz\n))
    end

    test "indentation before a close tag with a comment after it" do
      assert_matches_erubi(%(<%= content_tag :li do %>x\n  <% end %><%# note %>\nz\n))
    end

    test "spaces between two code tags on the same line" do
      assert_matches_erubi(%(<% x = 1 %>  <% y = 2 %>\nafter\n))
    end

    test "spaces between a code tag and a comment on the same line" do
      assert_matches_erubi(%(<% x = 1 %>  <%# note %>\nafter\n))
    end

    test "indentation between two code tags on their own lines" do
      assert_matches_erubi(%(<% x = 1 %>\n  <% y = 2 %>\nafter\n))
    end

    test "indentation before a close tag with the end of an outer block after it" do
      assert_matches_erubi(%(<%= capture do %><%= content_tag :li do %>x\n  <% end %><% end %>\nafter\n))
    end

    test "an asset tag with several sources renders each source once without Prism" do
      Herb::Engine::Helpers.stub(:prism_available?, false) do
        assert_matches_erubi(%(<%= javascript_include_tag "a", "b", "c", **options %>), { options: { defer: true } })
      end
    end

    test "two identical declined asset tags with several sources each render" do
      assert_matches_erubi(<<~ERB, { nonce: "n", options: { defer: true } })
        <%= javascript_include_tag "a", "b", nonce: nonce, **options %>
        <%= javascript_include_tag "a", "b", nonce: nonce, **options %>
      ERB
    end

    test "an image tag named after an asset helper keeps its srcset array without Prism" do
      Herb::Engine::Helpers.stub(:prism_available?, false) do
        assert_matches_erubi(%(<%= image_tag "javascript_include_tag.png", srcset: ["a2.png 2x"] %>))
      end
    end
  end
end
