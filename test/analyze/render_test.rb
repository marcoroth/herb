# frozen_string_literal: true

require_relative "../test_helper"

module Analyze
  class RenderTest < Minitest::Spec
    include SnapshotUtils

    test "render with partial string" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render "shared/header" %>
      HTML
    end

    test "render with partial keyword" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "product" %>
      HTML
    end

    test "render with partial and locals" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", locals: { title: @title, body: "Hello" } %>
      HTML
    end

    test "render with implicit locals" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render "card", title: @title, subtitle: "Hello" %>
      HTML
    end

    test "render with collection" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "product", collection: @products %>
      HTML
    end

    test "render with collection and as" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "product", collection: @products, as: :item %>
      HTML
    end

    test "render with layout without block" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render layout: "wrapper" %>
      HTML
    end

    test "render with object" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render @product %>
      HTML
    end

    test "render with template" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render template: "posts/show" %>
      HTML
    end

    test "render with file" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render file: "/path/to/file" %>
      HTML
    end

    test "render with inline" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render inline: "<%= name %>" %>
      HTML
    end

    test "render with body" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render body: "Hello, World!" %>
      HTML
    end

    test "render with plain" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render plain: "Hello, World!" %>
      HTML
    end

    test "render with html" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render html: "<h1>Hello</h1>".html_safe %>
      HTML
    end

    test "render with renderable" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render renderable: Greeting.new %>
      HTML
    end

    test "render with spacer_template" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "product", collection: @products, spacer_template: "product_spacer" %>
      HTML
    end

    test "render with formats" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render template: "posts/content", formats: [:text] %>
      HTML
    end

    test "render with variants" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render template: "posts/content", variants: [:tablet] %>
      HTML
    end

    test "render with handlers" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render template: "posts/content", handlers: [:builder] %>
      HTML
    end

    test "render with content_type" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", content_type: "text/html" %>
      HTML
    end

    test "render disabled by default" do
      assert_parsed_snapshot(<<~HTML)
        <%= render "header" %>
      HTML
    end

    test "render with ambiguous locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render "card", locals: { title: @title } %>
      HTML
    end

    test "render with missing locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", title: @title, subtitle: "Hello" %>
      HTML
    end

    test "render with explicit partial and locals has no error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", locals: { title: @title } %>
      HTML
    end

    test "non-render erb unchanged" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= user.name %>
      HTML
    end

    test "render with no arguments error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render %>
      HTML
    end

    test "render with conflicting partial error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render "card", partial: "other" %>
      HTML
    end

    test "render with invalid as option error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "product", collection: @products, as: "Invalid-Name" %>
      HTML
    end

    test "render with object and collection error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "product", object: @product, collection: @products %>
      HTML
    end

    test "render with render_nodes and prism_nodes" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, prism_nodes: true)
        <%= render partial: "card", locals: { title: @title } %>
      HTML
    end

    test "render with implicit locals that share render keyword names" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render "card", title: @title, body: "Hello", layout: "wide" %>
      HTML
    end

    test "render called on a receiver is not an Action View render" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= element.render :headline %>
      HTML
    end

    test "render called on a receiver without arguments is not an Action View render" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= paginator.render %>
      HTML
    end

    test "render called on a receiver with render keywords is not an Action View render" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= element.render partial: "card", template: "card" %>
      HTML
    end

    test "render called on self is an Action View render" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= self.render "shared/header" %>
      HTML
    end

    test "render with a cached collection" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "product", collection: @products, cached: true %>
      HTML
    end

    test "render with a state hash keeps it out of the locals" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, herb_directives: true)
        <%= render "shared/album_card", album: a, state: { open: modal_open } %>
      HTML
    end

    test "render partial with a state hash raises no missing locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, herb_directives: true)
        <%= render partial: "shared/album_card", state: { open: modal_open } %>
      HTML
    end

    test "render with a state value that is not a hash stays a local" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, herb_directives: true)
        <%= render "address", state: @address.state %>
      HTML
    end

    test "render with a state hash and a block records the state" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, herb_directives: true)
        <%= render "shared/panel", state: { open: panel_open } do %>
          <p>inside</p>
        <% end %>
      HTML
    end

    test "render with a state hash stays a local without herb directives" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render "shared/album_card", album: a, state: { open: modal_open } %>
      HTML
    end

    test "render partial with a state hash still errors without herb directives" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "shared/album_card", state: { open: modal_open } %>
      HTML
    end

    test "render with a state hash holding a splat records the splat" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, herb_directives: true)
        <%= render "shared/album_card", state: { open: modal_open, **extra } %>
      HTML
    end

    test "render with a state hash holding a string key records the key" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, herb_directives: true)
        <%= render "shared/album_card", state: { "open" => modal_open } %>
      HTML
    end

    test "render with a state hash classifies each value" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, herb_directives: true)
        <%= render "shared/album_card", state: { open: modal_open, count: 3, label: "hi", featured: album.featured? } %>
      HTML
    end

    test "render with the hash shorthand in locals and state" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, herb_directives: true)
        <%= render "shared/album_card", album:, state: { page: } %>
      HTML
    end

    test "render with a state hash of literals classifies each kind" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, herb_directives: true)
        <%= render "shared/album_card", state: { on: true, off: false, count: 42, offset: -1, label: "hi", tone: :warm, note: nil, ratio: 1.5, tags: [1, 2], meta: { x: 1 }, greeting: "hi \#{name}" } %>
      HTML
    end

    test "render with an interpolated partial string" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render "profiles/actions/\#{user_kind}" %>
      HTML
    end

    test "render with an interpolated partial string and implicit locals" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render "profiles/actions/\#{user_kind}", user: user %>
      HTML
    end

    test "render with an interpolated partial string and ambiguous locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render "profiles/actions/\#{user_kind}", locals: { user: user } %>
      HTML
    end

    test "render with a partial string interpolating an instance variable without braces" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render "profiles/actions/\#@user_kind", user: user %>
      HTML
    end

    test "render with a single quoted partial string containing interpolation syntax" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render 'profiles/actions/\#{user_kind}', user: user %>
      HTML
    end

    test "render with adjacent partial string literals" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render "profiles/" "actions", user: user %>
      HTML
    end

    test "render with adjacent partial string literals in the partial keyword" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "profiles/" "actions", locals: { user: user } %>
      HTML
    end

    test "render with an interpolated partial keyword and missing locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "profiles/actions/\#{user_kind}", user: user %>
      HTML
    end

    test "render with interpolated positional and keyword partials" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render "cards/\#{kind}", partial: "profiles/\#{user_kind}" %>
      HTML
    end

    test "render with an interpolated layout without block" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render layout: "layouts/\#{theme}" %>
      HTML
    end

    test "render partial with a state hash and a stray keyword leaves the state out of the missing locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, herb_directives: true)
        <%= render partial: "shared/album_card", album: album, state: { open: modal_open } %>
      HTML
    end

    test "render with missing locals error keeps shorthand and hash rocket keywords" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", title:, :subtitle => "Hello" %>
      HTML
    end

    test "render with a single quoted partial holding double quotes and ambiguous locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render 'cards/"featured"', locals: { title: @title } %>
      HTML
    end

    test "render with a single quoted partial keyword holding interpolation syntax and missing locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: 'cards/\#{kind}', user: user %>
      HTML
    end

    test "render with a partial name wrapped in double quotes and ambiguous locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render '"card"', locals: {} %>
      HTML
    end

    test "render with a percent literal partial and ambiguous locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render %(cards/\#{kind}), locals: { title: @title } %>
      HTML
    end

    test "render with adjacent single and double quoted partial strings and ambiguous locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render 'cards/' "\#{kind}", locals: { title: @title } %>
      HTML
    end

    test "render with a variable partial keyword and missing locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: name, user: user %>
      HTML
    end

    test "render with a symbol partial keyword and missing locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: :card, user: user %>
      HTML
    end

    test "render with missing locals error keeps the other render keywords" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", collection: @cards, as: :card, title: @title %>
      HTML
    end

    test "render with a keyword splat after the stray keyword and dynamic missing locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", title: @title, **options %>
      HTML
    end

    test "render with a keyword splat before the stray keyword and dynamic missing locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", **options, title: @title %>
      HTML
    end

    test "render partial with locals in a literal hash splat" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", **{ locals: { subtitle: "Hello" } } %>
      HTML
    end

    test "render with a positional partial and implicit locals in a literal hash splat" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render "card", **{ title: @title } %>
      HTML
    end

    test "render with a positional partial and locals in a literal hash splat and ambiguous locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render "card", **{ locals: { title: @title } } %>
      HTML
    end

    test "render with render keywords in a literal hash splat and missing locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render **{ partial: "card", collection: @cards }, title: @title %>
      HTML
    end

    test "render with a stray keyword next to locals and missing locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", locals: { subtitle: "Hello" }, title: @title %>
      HTML
    end

    test "render with a stray keyword next to empty locals and missing locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", locals: {}, title: @title %>
      HTML
    end

    test "render with a stray keyword next to locals in a literal hash splat and missing locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", title: @title, **{ locals: { subtitle: "Hello" } } %>
      HTML
    end

    test "render with a stray keyword next to locals and a keyword splat and dynamic missing locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", locals: { subtitle: "Hello" }, title: @title, **options %>
      HTML
    end

    test "render with a stray keyword next to a locals variable and dynamic missing locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", locals: card_locals, title: @title %>
      HTML
    end

    test "render partial with nested literal hash splats" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", **{ **{ locals: { title: @title } } } %>
      HTML
    end

    test "render partial with a literal hash splat inside locals" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", locals: { **{ title: @title }, subtitle: "Hello" } %>
      HTML
    end

    test "render with a partial keyword repeated in a literal hash splat and duplicate keyword error uses the last one" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", **{ partial: "tile" } %>
      HTML
    end

    test "render with locals repeated in a literal hash splat and missing locals error uses the last one" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", locals: { subtitle: "Hello" }, **{ locals: { body: @body } }, title: @title %>
      HTML
    end

    test "render with a positional partial and an implicit local repeated in a literal hash splat uses the last one" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render "card", title: @title, **{ title: @heading } %>
      HTML
    end

    test "render with a repeated stray keyword and missing locals error uses the last one" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", title: @title, title: @heading %>
      HTML
    end

    test "render with a render keyword repeated in a literal hash splat and missing locals error keeps the last one" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", collection: @cards, **{ collection: @tiles }, title: @title %>
      HTML
    end

    test "render with a keyword passed three times and duplicate keyword error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", partial: "tile", partial: "badge" %>
      HTML
    end

    test "render with a local repeated inside locals and duplicate keyword error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", locals: { title: @title, **{ title: @heading } } %>
      HTML
    end

    test "render with a shorthand keyword repeated and duplicate keyword error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render "card", title: @title, title: %>
      HTML
    end

    test "render with a keyword repeated before a keyword splat and no duplicate keyword error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render "card", title: @title, title: @heading, **options %>
      HTML
    end

    test "render with a computed key next to a stray keyword and dynamic missing locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render **{ partial: "card", lookup_key() => side_effect() }, title: @title %>
      HTML
    end

    test "render with a stray keyword already in locals and dynamic missing locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", locals: { title: "original" }, title: "new" %>
      HTML
    end

    test "render with a heredoc in locals next to a stray keyword and dynamic missing locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", locals: { title: <<~TEXT }, subtitle: @subtitle
        hello
        TEXT
        %>
      HTML
    end

    test "render with a heredoc stray keyword and dynamic missing locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", subtitle: <<~TEXT
        hello
        TEXT
        %>
      HTML
    end

    test "render with a keyword splat inside locals next to a stray keyword and dynamic missing locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", locals: { subtitle: "Hello", **card_locals }, title: "new" %>
      HTML
    end

    test "render with a computed key inside locals next to a stray keyword and dynamic missing locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", locals: { lookup_key() => @value }, title: "new" %>
      HTML
    end

    test "render with a symbol and a string key of the same name in locals keeps both" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", locals: { title: @title, "title" => @heading } %>
      HTML
    end

    test "render with a string key repeated in locals and duplicate keyword error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", locals: { "title" => @title, "title" => @heading } %>
      HTML
    end

    test "render with a symbol and a string partial keyword reads the symbol one" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", "partial" => "tile" %>
      HTML
    end

    test "render with a string locals keyword next to a symbol one and missing locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", locals: { subtitle: "Hello" }, "locals" => side_effect(), title: @title %>
      HTML
    end

    test "render with a string partial keyword next to a symbol one and missing locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", "partial" => side_effect(), title: @title %>
      HTML
    end

    test "render with only string partial and locals keywords and missing locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render "partial" => "card", "locals" => { subtitle: "Hello" }, title: @title %>
      HTML
    end

    test "render with a positional and a keyword partial and populated locals and conflicting partial error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render "card", partial: "other", locals: { subtitle: 1 }, title: 2 %>
      HTML
    end

    test "render with an overridden keyword that calls a method and dynamic missing locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", locals: { subtitle: 1 }, collection: audit(), **{ collection: [:tile] }, title: 2 %>
      HTML
    end

    test "render with an overridden literal keyword and missing locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial: "card", collection: [:card], **{ collection: [:tile] }, title: 2 %>
      HTML
    end

    test "render with a shorthand partial keyword and missing locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render partial:, title: 1 %>
      HTML
    end

    test "render with a shorthand partial keyword in a literal splat and missing locals error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true)
        <%= render **{ partial: }, title: 1 %>
      HTML
    end
  end
end
