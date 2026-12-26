# frozen_string_literal: true

require_relative "action_view_test_helper"

module Engine
  module ActionView
    class TagTest < Minitest::Spec
      include ActionViewTestHelper

      test "tag.div with block" do
        assert_optimized_snapshot(<<~ERB)
          <%= tag.div do %>
            Content
          <% end %>
        ERB
      end

      test "tag.div with content as argument" do
        assert_optimized_snapshot('<%= tag.div "Content" %>')
      end

      test "tag.div with attributes" do
        assert_optimized_snapshot(<<~ERB)
          <%= tag.div class: "content" do %>
            Content
          <% end %>
        ERB
      end

      test "tag.div with content and attributes" do
        assert_optimized_snapshot('<%= tag.div "Content", class: "content" %>')
      end

      test "tag.div with data attributes in hash style" do
        assert_optimized_snapshot('<%= tag.div data: { controller: "content" } %>')
      end

      test "tag.br void element" do
        assert_optimized_snapshot("<%= tag.br %>")
      end

      test "tag.img with attributes" do
        assert_optimized_snapshot('<%= tag.img src: "image.png", alt: "Photo" %>')
      end

      # TODO: Rails renders `disabled="disabled"` — we render `disabled` (boolean attribute without value).
      test "tag.input with boolean attribute" do
        assert_optimized_mismatch_snapshot('<%= tag.input type: "text", disabled: true %>')
      end

      test "tag.div with symbol id" do
        assert_optimized_snapshot("<%= tag.div id: :main %>")
      end

      test "tag.div with aria hash" do
        assert_optimized_snapshot('<%= tag.div aria: { label: "hello", hidden: true } %>')
      end

      test "tag.section with array class" do
        assert_optimized_snapshot('<%= tag.section class: ["kitties", "puppies"] %>')
      end

      test "tag.section with %w() class" do
        assert_optimized_snapshot("<%= tag.section class: %w( kitties puppies ) %>")
      end

      test "tag.div with integer data attribute" do
        assert_optimized_snapshot("<%= tag.div data: { count: 42 } %>")
      end

      test "tag.div with string style" do
        assert_optimized_snapshot('<%= tag.div style: "color: red" %>')
      end

      test "tag.p with content" do
        assert_optimized_snapshot('<%= tag.p "Hello" %>')
      end

      test "tag.div with escape false" do
        assert_optimized_snapshot('<%= tag.img src: "open & shut.png", escape: false %>')
      end

      test "tag.details with inline block" do
        assert_optimized_snapshot('<%= tag.details { "Some content" } %>')
      end

      test "tag.div with inline block and attributes" do
        assert_optimized_snapshot('<%= tag.div(class: "container") { "Hello" } %>')
      end

      test "tag.p with inline block and ruby expression" do
        assert_optimized_snapshot(
          "<%= tag.p { @user_name } %>",
          { "@user_name": "Alice" }
        )
      end

      test "tag.script with nonce true" do
        assert_optimized_snapshot('<%= tag.script(nonce: true) { "alert(1)".html_safe } %>')
      end

      test "tag.script with nonce false" do
        assert_optimized_snapshot('<%= tag.script(nonce: false) { "alert(1)".html_safe } %>')
      end

      test "nested tag helpers are also converted" do
        assert_optimized_snapshot(<<~ERB)
          <%= tag.div class: "outer" do %>
            <%= tag.span "Inner" %>
          <% end %>
        ERB
      end

      test "tag.div with multiple attributes" do
        assert_optimized_snapshot(<<~ERB)
          <%= tag.div class: "content", id: "main" do %>
            Content
          <% end %>
        ERB
      end

      test "tag.div with variable attribute value" do
        assert_optimized_snapshot(
          "<%= tag.div class: class_name do %>Content<% end %>",
          { class_name: "dynamic-class" }
        )
      end

      test "tag.div with data attribute ruby literal value" do
        assert_optimized_snapshot('<%= tag.div data: { controller: "content", user_id: 123 } do %>Content<% end %>')
      end

      test "tag.hr void element with attributes" do
        assert_optimized_snapshot('<%= tag.hr class: "divider" %>')
      end

      test "tag.div with dynamic string data attribute value" do
        assert_optimized_snapshot(
          "<%= tag.div data: { controller: controller_name } %>",
          { controller_name: "navigation" }
        )
      end

      test "tag.div with dynamic symbol data attribute value" do
        assert_optimized_snapshot(
          "<%= tag.div data: { controller: controller_name } %>",
          { controller_name: :navigation }
        )
      end

      test "tag.div with dynamic integer data attribute value" do
        assert_optimized_snapshot(
          "<%= tag.div data: { count: item_count } %>",
          { item_count: 42 }
        )
      end

      test "tag.div with dynamic boolean data attribute value" do
        assert_optimized_snapshot(
          "<%= tag.div data: { loading: is_loading } %>",
          { is_loading: true }
        )
      end

      test "tag.div with dynamic hash data attribute value" do
        assert_optimized_snapshot(
          "<%= tag.div data: { config: options } %>",
          { options: { nested: true, count: 3 } }
        )
      end

      # TODO: Rails escapes string content arguments (e.g. & → &amp;), but precompile inlines them as raw HTML.
      test "tag.p with HTML entity in content" do
        assert_optimized_mismatch_snapshot('<%= tag.p "&copy; 2024 Example Corp" %>')
      end

      test "tag.div with script tag in attribute value" do
        assert_optimized_snapshot(
          "<%= tag.div data: { value: user_input } %>",
          { user_input: '<script>alert("xss")</script>' }
        )
      end

      test "tag.div with quotes in attribute value" do
        assert_optimized_snapshot(
          "<%= tag.div title: user_input %>",
          { user_input: 'He said "hello" & goodbye' }
        )
      end

      test "tag.div with angle brackets in attribute value" do
        assert_optimized_snapshot(
          "<%= tag.div title: user_input %>",
          { user_input: "<b>bold</b>" }
        )
      end

      test "tag.div with nil class" do
        assert_optimized_snapshot("<%= tag.div class: nil %>")
      end

      test "tag.div with empty string class" do
        assert_optimized_snapshot('<%= tag.div class: "" %>')
      end

      test "tag.div with false boolean attribute" do
        assert_optimized_snapshot("<%= tag.div disabled: false %>")
      end

      test "optimized block trims trailing whitespace" do
        template = "<%= tag.div do %>\n  Content\n<% end %>\n"

        engine = Herb::Engine.new(template, escape: false, visitors: [Herb::Engine::OptimizeVisitor.new])
        result = eval(engine.src)

        assert_equal "<div>\n  Content\n</div>", result
        refute result.end_with?("\n"), "Optimized output should not have trailing newline"
      end

      # TODO: Rails renders `hidden="hidden"`. We render `hidden` (boolean attribute without value).
      test "tag.div with dynamic boolean attribute that is truthy" do
        assert_optimized_mismatch_snapshot("<%= tag.div hidden: a != b %>", { a: 1, b: 2 })
      end

      test "tag.div with dynamic boolean attribute that is falsy" do
        assert_optimized_snapshot("<%= tag.div hidden: a == b %>", { a: 1, b: 2 })
      end

      test "tag.div with dynamic boolean attribute that is nil" do
        assert_optimized_snapshot("<%= tag.div hidden: maybe %>", { maybe: nil })
      end

      # TODO: Rails renders `hidden="hidden"`. We render `hidden` (boolean attribute without value).
      test "tag.div with boolean attribute shorthand" do
        assert_optimized_mismatch_snapshot("<%= tag.div(hidden:) %>", { hidden: true })
      end

      test "tag.div with hash rocket string key attribute" do
        assert_optimized_snapshot('<%= tag.div "Content", "data-turbo-frame" => "modal" %>')
      end

      test "tag.div with hash rocket symbol key attribute" do
        assert_optimized_snapshot('<%= tag.div "Content", :class => "content" %>')
      end

      test "tag.div with hash rocket string key and dynamic value" do
        assert_optimized_snapshot(
          '<%= tag.div "Content", "data-turbo-frame" => frame_id %>',
          { frame_id: "modal" }
        )
      end

      test "tag.div with hash rocket symbol key and dynamic value" do
        assert_optimized_snapshot(
          '<%= tag.div "Content", :title => title %>',
          { title: "Saved" }
        )
      end

      test "tag.div with hash rocket keys in a data hash" do
        assert_optimized_snapshot(
          '<%= tag.div "Content", data: { "turbo-frame" => "modal", :controller => controller_name } %>',
          { controller_name: "dialog" }
        )
      end

      test "tag.div with block and hash rocket attributes" do
        assert_optimized_snapshot(
          '<%= tag.div "data-turbo-frame" => "modal", :title => title do %>Content<% end %>',
          { title: "Saved" }
        )
      end

      test "tag.div with true data attribute" do
        assert_optimized_snapshot("<%= tag.div data: { turbo_permanent: true } %>")
      end

      test "tag.div with false data attribute" do
        assert_optimized_snapshot("<%= tag.div data: { turbo_permanent: false } %>")
      end

      test "tag.div with string false data attribute" do
        assert_optimized_snapshot('<%= tag.div data: { turbo_permanent: "false" } %>')
      end

      test "tag.div with empty string data attribute" do
        assert_optimized_snapshot('<%= tag.div data: { turbo_permanent: "" } %>')
      end

      test "tag.div with nil data attribute" do
        assert_optimized_snapshot("<%= tag.div data: { turbo_permanent: nil } %>")
      end

      test "tag.div with nil aria attribute" do
        assert_optimized_snapshot("<%= tag.div aria: { level: nil } %>")
      end

      test "tag.div with nil dasherized string key" do
        assert_optimized_snapshot('<%= tag.div "data-turbo-permanent": nil %>')
      end

      test "tag.div with interpolated nil class" do
        assert_optimized_snapshot('<%= tag.div class: "#{nil}" %>')
      end

      test "tag.div with interpolated nil data attribute" do
        assert_optimized_snapshot('<%= tag.div data: { turbo_permanent: "#{nil}" } %>')
      end

      test "tag.div with class from a nil local" do
        assert_optimized_snapshot('<%= tag.div "Saved", class: css_class %>', { css_class: nil })
      end

      test "tag.div with class from a false local" do
        assert_optimized_snapshot('<%= tag.div "Saved", class: css_class %>', { css_class: false })
      end

      test "tag.div with class from an empty string local" do
        assert_optimized_snapshot('<%= tag.div "Saved", class: css_class %>', { css_class: "" })
      end

      test "tag.div with class from a nil instance variable" do
        assert_optimized_snapshot('<%= tag.div "Saved", class: @css_class %>', { "@css_class": nil })
      end

      test "tag.div with class from a nil local and a block" do
        assert_optimized_snapshot("<%= tag.div class: css_class do %>Saved<% end %>", { css_class: nil })
      end

      test "tag.div with data attribute from a nil local" do
        assert_optimized_snapshot('<%= tag.div "Saved", data: { turbo_permanent: permanent } %>', { permanent: nil })
      end

      test "tag.div with data attribute from a false local" do
        assert_optimized_snapshot('<%= tag.div "Saved", data: { turbo_permanent: permanent } %>', { permanent: false })
      end

      test "tag.div with data attribute from an empty string local" do
        assert_optimized_snapshot('<%= tag.div "Saved", data: { turbo_permanent: permanent } %>', { permanent: "" })
      end

      test "tag.div with aria attribute from a nil local" do
        assert_optimized_snapshot('<%= tag.div "Saved", aria: { expanded: expanded } %>', { expanded: nil })
      end

      test "tag.div with aria attribute from a false local" do
        assert_optimized_snapshot('<%= tag.div "Saved", aria: { expanded: expanded } %>', { expanded: false })
      end

      test "tag.div with dasherized string key from a nil local" do
        assert_optimized_snapshot('<%= tag.div "Saved", "data-turbo-permanent": permanent %>', { permanent: nil })
      end

      test "tag.div with dasherized string key from a false local" do
        assert_optimized_snapshot('<%= tag.div "Saved", "data-turbo-permanent": permanent %>', { permanent: false })
      end

      test "tag.div with dasherized string key from an empty string local" do
        assert_optimized_snapshot('<%= tag.div "Saved", "data-turbo-permanent": permanent %>', { permanent: "" })
      end

      test "tag.div with a nil splat" do
        assert_optimized_snapshot("<%= tag.div(**attrs) %>", { attrs: nil })
      end

      test "tag.div with two splats" do
        assert_optimized_snapshot("<%= tag.div(**first, **second) %>", { first: { id: "x" }, second: { title: "y" } })
      end

      test "tag.div with a splat before a keyword" do
        assert_optimized_snapshot('<%= tag.div(**attrs, class: "card") %>', { attrs: { id: "x" } })
      end

      test "tag.div with explicit data keys and a data splat" do
        assert_optimized_snapshot('<%= tag.div(data: { controller: "list", **extra }) %>', { extra: { action: "click->list#open" } })
      end

      test "tag.img with a source and a splat" do
        assert_optimized_snapshot('<%= tag.img(src: "/logo.png", **attrs) %>', { attrs: { alt: "Logo" } })
      end

      test "tag.div with a splat overriding an explicit attribute" do
        assert_optimized_snapshot('<%= tag.div(id: "a", **attrs) %>', { attrs: { id: "b" } })
      end

      test "tag.div with a data splat overriding an explicit data key" do
        assert_optimized_snapshot('<%= tag.div(data: { controller: "a", **extra }) %>', { extra: { controller: "b" } })
      end

      # TODO: Rails keeps the overridden key where the splat first defined it. We render it last.
      test "tag.div with an explicit attribute overriding a splat" do
        assert_optimized_mismatch_snapshot('<%= tag.div(**attrs, id: "a") %>', { attrs: { id: "b", title: "t" } })
      end

      # TODO: Rails keeps the overridden key where the splat first defined it. We render it last.
      test "tag.div with a later splat overriding an earlier one" do
        assert_optimized_mismatch_snapshot("<%= tag.div(**first, **second) %>", { first: { id: "a", title: "t" }, second: { id: "b" } })
      end

      test "tag.div with a nil splat value removing an explicit attribute" do
        assert_optimized_snapshot('<%= tag.div(id: "a", class: "c", **attrs) %>', { attrs: { id: nil } })
      end

      test "tag.div with a string keyed splat overriding an explicit attribute" do
        assert_optimized_snapshot('<%= tag.div(id: "a", **attrs) %>', { attrs: { "id" => "b" } })
      end

      test "tag.div with a splat replacing explicit data attributes" do
        assert_optimized_snapshot('<%= tag.div(data: { controller: "a", action: "click" }, **attrs) %>', { attrs: { data: { target: "t" } } })
      end

      # TODO: Rails keeps the overridden key where the splat first defined it. We render it last.
      test "tag.div with an explicit data key overriding a data splat" do
        assert_optimized_mismatch_snapshot('<%= tag.div(data: { **extra, controller: "a" }) %>', { extra: { controller: "b", action: "click" } })
      end

      test "tag.div with a splat that overrides nothing" do
        assert_optimized_snapshot('<%= tag.div(id: "a", **attrs) %>', { attrs: { title: "t" } })
      end

      test "tag.div with a dynamic attribute overridden by a splat" do
        assert_optimized_snapshot("<%= tag.div(id: name, **attrs) %>", { name: "a", attrs: { id: "b" } })
      end

      test "content_tag with a splat overriding an explicit attribute" do
        assert_optimized_snapshot('<%= content_tag(:div, "x", class: "a", **attrs) %>', { attrs: { class: "b" } })
      end

      test "link_to with a splat overriding an explicit attribute" do
        assert_optimized_snapshot('<%= link_to "Home", "/", class: "a", **attrs %>', { attrs: { class: "b" } })
      end

      # TODO: Rails keeps the overridden key where the helper first defined it. We render it last.
      test "image_tag with a splat carrying src" do
        assert_optimized_mismatch_snapshot('<%= image_tag "/logo.png", **attrs %>', { attrs: { src: "/other.png", alt: "Logo" } })
      end

      # TODO: Rails keeps the overridden key where the helper first defined it. We render it last.
      test "stylesheet_link_tag with a splat overriding rel" do
        assert_optimized_mismatch_snapshot('<%= stylesheet_link_tag "/app.css", **attrs %>', { attrs: { rel: "preload" } })
      end

      test "link_to with a splat carrying href" do
        assert_optimized_snapshot('<%= link_to "Home", "/", **attrs %>', { attrs: { href: "/other" } })
      end

      test "link_to with a string keyed splat overriding an explicit attribute" do
        assert_optimized_snapshot('<%= link_to "Home", "/", class: "a", **attrs %>', { attrs: { "class" => "b" } })
      end

      test "link_to with a block and false options" do
        assert_optimized_snapshot('<%= link_to("/", opts) { "Home" } %>', { opts: false })
      end

      test "javascript_include_tag with a splat carrying src" do
        assert_optimized_snapshot('<%= javascript_include_tag "/app.js", **attrs %>', { attrs: { src: "/other.js" } })
      end

      test "tag.div with two string keyed splats sharing a key" do
        assert_optimized_snapshot("<%= tag.div(**first, **second) %>", { first: { "id" => "a" }, second: { "id" => "b" } })
      end

      test "tag.div with splats using an underscored and a dashed key" do
        assert_optimized_snapshot("<%= tag.div(**first, **second) %>", { first: { foo_bar: "x" }, second: { "foo-bar": "y" } })
      end

      test "tag.div with a flat data attribute and a data splat" do
        assert_optimized_snapshot('<%= tag.div("data-controller": "a", **attrs) %>', { attrs: { data: { action: "x" } } })
      end

      test "tag.div with a data splat and a later flat data attribute" do
        assert_optimized_snapshot('<%= tag.div(**attrs, "data-controller": "a") %>', { attrs: { data: { action: "x" } } })
      end

      test "tag.div with a later empty data group replacing a splat data group" do
        assert_optimized_snapshot("<%= tag.div(**attrs, data: { **extra }) %>", { attrs: { data: { controller: "old" } }, extra: {} })
      end

      test "link_to with a splat carrying a nil href" do
        assert_optimized_snapshot('<%= link_to "Home", "/", **attrs %>', { attrs: { href: nil } })
      end

      test "link_to with a splat carrying a false href" do
        assert_optimized_snapshot('<%= link_to "Home", "/", **attrs %>', { attrs: { href: false } })
      end

      test "image_tag with a string-keyed splat carrying src" do
        assert_optimized_snapshot('<%= image_tag "/logo.png", **attrs %>', { attrs: { "src" => "/other.png" } })
      end

      test "tag.div with a flat data key splat and a later data splat" do
        assert_optimized_snapshot("<%= tag.div(**first, **second) %>", { first: { "data-controller": "a" }, second: { data: { action: "x" } } })
      end

      test "tag.input with a splat and a later conditional boolean attribute" do
        assert_optimized_snapshot("<%= tag.input(**attrs, disabled: flag) %>", { attrs: { disabled: true }, flag: false })
      end

      test "tag.div with an attribute value that looks like a flat data key" do
        assert_optimized_snapshot('<%= tag.div(title: "data-controller:", data: { controller: "a" }, **attrs) %>', { attrs: { data: { action: "b" } } })
      end

      test "tag.input with a splat and a later literal false boolean attribute" do
        assert_optimized_snapshot("<%= tag.input(**attrs, disabled: false) %>", { attrs: { disabled: true } })
      end

      test "tag.input with a literal false boolean attribute between two splats" do
        assert_optimized_snapshot("<%= tag.input(**first, disabled: false, **second) %>", { first: { disabled: true }, second: { disabled: true } })
      end

      test "stylesheet_link_tag with a splat carrying href" do
        assert_optimized_snapshot('<%= stylesheet_link_tag "/app.css", **attrs %>', { attrs: { href: "/other.css" } })
      end

      test "tag.div with a splat and a later nil attribute" do
        assert_optimized_snapshot("<%= tag.div(**attrs, class: nil) %>", { attrs: { class: "a", id: "b" } })
      end

      test "tag.div with a splat and a later attribute from a nil local" do
        assert_optimized_snapshot("<%= tag.div(**attrs, class: css_class) %>", { attrs: { class: "a", id: "b" }, css_class: nil })
      end

      test "tag.div with a nil attribute and a later splat" do
        assert_optimized_snapshot("<%= tag.div(class: nil, **attrs) %>", { attrs: { class: "a" } })
      end

      test "tag.div with an attribute from a nil local and a later splat" do
        assert_optimized_snapshot("<%= tag.div(class: css_class, **attrs) %>", { attrs: { id: "b" }, css_class: nil })
      end

      test "tag.div with a data attribute from a nil local and a data splat" do
        assert_optimized_snapshot("<%= tag.div(data: { controller: controller, **extra }) %>", { extra: { action: "click" }, controller: nil })
      end

      test "tag.div with a data splat and a later data attribute from a nil local" do
        assert_optimized_snapshot("<%= tag.div(data: { **extra, controller: controller }) %>", { extra: { controller: "a", action: "click" }, controller: nil })
      end

      test "link_to with a class from a nil local and a splat" do
        assert_optimized_snapshot('<%= link_to "Home", "/", class: css_class, **attrs %>', { attrs: { id: "b" }, css_class: nil })
      end

      test "tag.div with an interpolated string next to a string literal" do
        assert_optimized_snapshot('<%= tag.div(class: "a " "b-#{kind}" " c") %>', { kind: "big" })
      end

      test "tag.div with adjacent string literals" do
        assert_optimized_snapshot('<%= tag.div("Hello " "World", class: "a " "b", "data-" "id" => "1") %>')
      end

      test "tag.div with dynamic attribute keys" do
        assert_optimized_snapshot('<%= tag.div("a-#{kind}" => "1", id: "x", data: { kind => "2" }) %>', { kind: "big" })
      end

      test "tag.div with a dynamic attribute key overriding an earlier attribute" do
        assert_optimized_snapshot('<%= tag.div(class: "a", key => "b") %>', { key: :class })
      end

      test "tag.div with a dynamic attribute key after a splat and a later false attribute" do
        assert_optimized_snapshot('<%= tag.div(**attrs, key => "b", hidden: false) %>', { attrs: { hidden: true }, key: :title })
      end

      test "tag.div with only interpolated adjacent strings" do
        assert_optimized_snapshot('<%= tag.div(title: "#{first}" "#{second}") %>', { first: "a", second: "b" })
      end

      test "tag.div with only an empty interpolation" do
        assert_optimized_snapshot('<%= tag.div(title: "#{}") %>')
      end

      test "tag.div with an empty interpolation after a string" do
        assert_optimized_snapshot('<%= tag.div(title: "a#{}") %>')
      end

      test "tag.div with an embedded instance variable" do
        assert_optimized_snapshot('<%= tag.div(title: "a#@kind") %>', { "@kind": "b" })
      end

      test "tag.div with interpolated values in a data hash" do
        assert_optimized_snapshot('<%= tag.div(data: { x: "a" "b#{kind}", y: "a#@kind", z: "a#{}" }) %>', { kind: "c", "@kind": "d" })
      end

      test "content_tag with an interpolated string between string literals" do
        assert_optimized_snapshot('<%= content_tag(:div, "Content", title: "a" "#{kind}" "c") %>', { kind: "b" })
      end

      test "link_to with an interpolated string between string literals" do
        assert_optimized_snapshot('<%= link_to("Home", "/", title: "a" "#{kind}" "c") %>', { kind: "b" })
      end

      test "tag.div with a dynamic attribute key and a heredoc value" do
        assert_optimized_snapshot("<%= tag.div key => <<~TEXT\n  hello\nTEXT\n%>", { key: "title" })
      end

      test "tag.div with a dynamic data key and a heredoc value" do
        assert_optimized_snapshot("<%= tag.div data: { key => <<~TEXT }\n  hello\nTEXT\n%>", { key: "title" })
      end

      test "tag.attributes with a dynamic attribute key and a heredoc value" do
        assert_optimized_snapshot("<div <%= tag.attributes key => <<~TEXT\n  hello\nTEXT\n%>></div>", { key: "title" })
      end

      test "tag.div with a dynamic attribute key and a heredoc inside an array" do
        assert_optimized_snapshot("<%= tag.div key => [<<~TEXT\n  hello\nTEXT\n].first %>", { key: "title" })
      end

      test "tag.div with a method call on a heredoc value" do
        assert_optimized_snapshot("<%= tag.div title: <<~TEXT.strip\n  hello\nTEXT\n%>")
      end

      test "tag.div with a heredoc inside a splat" do
        assert_optimized_snapshot("<%= tag.div **{ title: <<~TEXT }\n  hello\nTEXT\n%>")
      end

      test "tag.div with an interpolated heredoc as content" do
        assert_optimized_snapshot("<%= tag.div <<~TEXT\n  hello \#{name}\nTEXT\n%>", { name: "Herb" })
      end

      test "tag.div with a method call on a heredoc as content" do
        assert_optimized_snapshot("<%= tag.div <<~TEXT.strip\n  hello\nTEXT\n%>")
      end

      test "tag.div with a method call on a heredoc in a data hash" do
        assert_optimized_snapshot("<%= tag.div data: { x: <<~TEXT.strip }\n  hello\nTEXT\n%>")
      end

      test "tag.div with a heredoc inside a data splat" do
        assert_optimized_snapshot("<%= tag.div data: { **{ x: <<~TEXT } }\n  hello\nTEXT\n%>")
      end

      test "tag.div with a heredoc inside an interpolated value" do
        assert_optimized_snapshot("<%= tag.div title: \"a\#{<<~TEXT}b\"\n  hello\nTEXT\n%>")
      end

      test "tag.div with a heredoc body inside another value" do
        assert_optimized_snapshot("<%= tag.div title: <<~TEXT, id: [1,\n  hello\nTEXT\n2].join %>")
      end

      test "tag.div with a method call on a heredoc in an inline block" do
        assert_optimized_snapshot("<%= tag.div { <<~TEXT.strip }\n  hello\nTEXT\n%>")
      end

      test "tag.input with a method call on a heredoc in a boolean attribute" do
        assert_optimized_snapshot("<%= tag.input disabled: <<~TEXT.strip\n  hello\nTEXT\n%>")
      end

      test "tag.attributes with a method call on a heredoc value" do
        assert_optimized_snapshot("<div <%= tag.attributes title: <<~TEXT.strip\n  hello\nTEXT\n%>></div>")
      end

      test "tag.div with a plain heredoc value stays optimized" do
        assert_optimized_snapshot("<%= tag.div title: <<~TEXT\n  hello\nTEXT\n%>")
      end

      test "tag.div with an interpolated heredoc value stays optimized" do
        assert_optimized_snapshot("<%= tag.div title: <<~TEXT\n  hello \#{name}\nTEXT\n%>", { name: "Herb" })
      end

      test "tag.div with a plain heredoc in a data hash stays optimized" do
        assert_optimized_snapshot("<%= tag.div data: { x: <<~TEXT }\n  hello\nTEXT\n%>")
      end

      test "tag.div with a plain heredoc as content stays optimized" do
        assert_optimized_snapshot("<%= tag.div <<~TEXT\n  hello\nTEXT\n%>")
      end

      test "tag.div with a heredoc closed inside its content stays optimized" do
        assert_optimized_snapshot("<%= tag.div [<<~TEXT\n  hello\nTEXT\n].first %>")
      end
    end
  end
end
