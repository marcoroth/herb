# frozen_string_literal: true

require "action_view"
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
  end
end
