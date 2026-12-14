import dedent from "dedent"
import { describe, test, expect, beforeAll } from "vitest"

import { Herb } from "@herb-tools/node-wasm"
import { IdentityPrinter } from "@herb-tools/printer"
import { HTMLToActionViewTagHelperRewriter } from "../src/index.js"

import type { Node } from "@herb-tools/core"

function transform(input: string, options: { shallow?: boolean } = {}): string {
  const parseResult = Herb.parse(input, { track_whitespace: true })

  if (parseResult.failed) {
    throw new Error(
      `Parser errors:\n${parseResult.recursiveErrors().map(e => `  - ${e.message}`).join("\n")}`
    )
  }

  const rewriter = new HTMLToActionViewTagHelperRewriter()
  const node = rewriter.rewrite(parseResult.value as Node, { baseDir: process.cwd(), ...options })

  return IdentityPrinter.print(node)
}

describe("HTMLToActionViewTagHelperRewriter", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  test("name and description", () => {
    const rewriter = new HTMLToActionViewTagHelperRewriter()
    expect(rewriter.name).toBe("html-to-action-view-tag-helper")
    expect(rewriter.description).toContain("ActionView")
  })

  describe("block form elements", () => {
    test("div with body", () => {
      const input = dedent`
        <div>
          Content
        </div>
      `

      const expected = dedent`
        <%= tag.div do %>
          Content
        <% end %>
      `

      expect(transform(input)).toBe(expected)
    })

    test("div with class attribute", () => {
      const input = dedent`
        <div class="content">
          Content
        </div>
      `

      const expected = dedent`
        <%= tag.div class: "content" do %>
          Content
        <% end %>
      `

      expect(transform(input)).toBe(expected)
    })

    test("div with multiple attributes", () => {
      const input = dedent`
        <div class="content" id="main">
          Content
        </div>
      `

      const expected = dedent`
        <%= tag.div class: "content", id: "main" do %>
          Content
        <% end %>
      `

      expect(transform(input)).toBe(expected)
    })

    test("div with data attributes grouped into hash", () => {
      const input = dedent`
        <div data-controller="content">
          Content
        </div>
      `

      const expected = dedent`
        <%= tag.div data: { controller: "content" } do %>
          Content
        <% end %>
      `

      expect(transform(input)).toBe(expected)
    })

    test("div with multiple data attributes grouped into hash", () => {
      const input = dedent`
        <div data-controller="content" data-user-id="123">
          Content
        </div>
      `

      const expected = dedent`
        <%= tag.div data: { controller: "content", user_id: "123" } do %>
          Content
        <% end %>
      `

      expect(transform(input)).toBe(expected)
    })

    test("div with mixed regular and data attributes", () => {
      const input = dedent`
        <div class="content" data-controller="hello">
          Content
        </div>
      `

      const expected = dedent`
        <%= tag.div class: "content", data: { controller: "hello" } do %>
          Content
        <% end %>
      `

      expect(transform(input)).toBe(expected)
    })

    test("div with aria attributes grouped into hash", () => {
      const input = dedent`
        <div aria-label="Close" aria-hidden="true">
          Content
        </div>
      `

      const expected = dedent`
        <%= tag.div aria: { label: "Close", hidden: "true" } do %>
          Content
        <% end %>
      `

      expect(transform(input)).toBe(expected)
    })
  })

  describe("inline content form", () => {
    test("div with text content only", () => {
      expect(transform('<div>Content</div>')).toBe(
        '<%= tag.div "Content" %>'
      )
    })

    test("div with text content and attributes", () => {
      expect(transform('<div class="content">Hello</div>')).toBe(
        '<%= tag.div "Hello", class: "content" %>'
      )
    })

    test("span with text content", () => {
      expect(transform('<span>text</span>')).toBe(
        '<%= tag.span "text" %>'
      )
    })
  })

  describe("void elements", () => {
    test("br", () => {
      expect(transform("<br>")).toBe("<%= tag.br %>")
    })

    test("br self-closing", () => {
      expect(transform("<br />")).toBe("<%= tag.br %>")
    })

    test("hr with attributes", () => {
      expect(transform('<hr class="divider">')).toBe(
        '<%= tag.hr class: "divider" %>'
      )
    })

    test("img with attributes", () => {
      expect(transform('<img src="image.png" alt="Photo">')).toBe(
        '<%= image_tag "image.png", alt: "Photo" %>'
      )
    })
  })

  describe("nested elements", () => {
    test("nested elements are also converted", () => {
      const input = dedent`
        <div class="outer">
          <span>Inner</span>
        </div>
      `

      const expected = dedent`
        <%= tag.div class: "outer" do %>
          <%= tag.span "Inner" %>
        <% end %>
      `

      expect(transform(input)).toBe(expected)
    })

    test("shallow rewrites preserve nested elements", () => {
      const input = dedent`
        <div class="outer">
          <span>Inner</span>
        </div>
      `

      const expected = dedent`
        <%= tag.div class: "outer" do %>
          <span>Inner</span>
        <% end %>
      `

      expect(transform(input, { shallow: true })).toBe(expected)
    })
  })

  describe("link_to for anchor tags", () => {
    test("simple link with text and href", () => {
      expect(transform('<a href="/path">Click me</a>')).toBe(
        '<%= link_to "Click me", "/path" %>'
      )
    })

    test("link with href and class", () => {
      expect(transform('<a href="/path" class="btn">Click</a>')).toBe(
        '<%= link_to "Click", "/path", class: "btn" %>'
      )
    })

    test("link with data attributes", () => {
      expect(transform('<a href="/path" data-turbo-method="delete">Delete</a>')).toBe(
        '<%= link_to "Delete", "/path", data: { turbo_method: "delete" } %>'
      )
    })

    test("link with block content", () => {
      const input = dedent`
        <a href="/path" class="btn">
          <span>Icon</span> Click
        </a>
      `

      const expected = dedent`
        <%= link_to "/path", class: "btn" do %>
          <%= tag.span "Icon" %> Click
        <% end %>
      `

      expect(transform(input)).toBe(expected)
    })

    test("link without href", () => {
      expect(transform('<a class="btn">Click</a>')).toBe(
        '<%= link_to "Click", class: "btn" %>'
      )
    })

    test("link with ERB href", () => {
      expect(transform('<a href="<%= user_path(@user) %>">Profile</a>')).toBe(
        '<%= link_to "Profile", user_path(@user) %>'
      )
    })
  })

  describe("turbo_frame_tag for turbo-frame elements", () => {
    test("turbo-frame with id and body", () => {
      const input = dedent`
        <turbo-frame id="tray">
          Content
        </turbo-frame>
      `

      const expected = dedent`
        <%= turbo_frame_tag "tray" do %>
          Content
        <% end %>
      `

      expect(transform(input)).toBe(expected)
    })

    test("turbo-frame with id only", () => {
      expect(transform('<turbo-frame id="tray"></turbo-frame>')).toBe(
        '<%= turbo_frame_tag "tray" %>'
      )
    })

    test("turbo-frame with id and src", () => {
      expect(transform('<turbo-frame id="tray" src="/trays/1"></turbo-frame>')).toBe(
        '<%= turbo_frame_tag "tray", src: "/trays/1" %>'
      )
    })

    test("turbo-frame with id, src and target", () => {
      expect(transform('<turbo-frame id="tray" src="/trays/1" target="_top"></turbo-frame>')).toBe(
        '<%= turbo_frame_tag "tray", src: "/trays/1", target: "_top" %>'
      )
    })

    test("turbo-frame with id and class", () => {
      const input = dedent`
        <turbo-frame id="tray" class="frame">
          Content
        </turbo-frame>
      `

      const expected = dedent`
        <%= turbo_frame_tag "tray", class: "frame" do %>
          Content
        <% end %>
      `

      expect(transform(input)).toBe(expected)
    })

    test("turbo-frame with id and data attributes", () => {
      expect(transform('<turbo-frame id="tray" data-controller="frame"></turbo-frame>')).toBe(
        '<%= turbo_frame_tag "tray", data: { controller: "frame" } %>'
      )
    })

    test("turbo-frame with ERB id", () => {
      const input = dedent`
        <turbo-frame id="<%= dom_id(post) %>">
          Content
        </turbo-frame>
      `

      const expected = dedent`
        <%= turbo_frame_tag dom_id(post) do %>
          Content
        <% end %>
      `

      expect(transform(input)).toBe(expected)
    })

    test("turbo-frame with loading lazy", () => {
      expect(transform('<turbo-frame id="tray" src="/trays/1" loading="lazy"></turbo-frame>')).toBe(
        '<%= turbo_frame_tag "tray", src: "/trays/1", loading: "lazy" %>'
      )
    })

    test("turbo-frame without id", () => {
      const input = dedent`
        <turbo-frame>
          Content
        </turbo-frame>
      `

      const expected = dedent`
        <%= turbo_frame_tag do %>
          Content
        <% end %>
      `

      expect(transform(input)).toBe(expected)
    })
  })

  describe("custom elements with dashes", () => {
    test("trix-editor converts dashes to underscores in method name", () => {
      expect(transform('<trix-editor input="content"></trix-editor>')).toBe(
        '<%= tag.trix_editor input: "content" do %><% end %>'
      )
    })

    test("my-custom-element converts dashes to underscores in method name", () => {
      const input = dedent`
        <my-custom-element data-controller="example">
          Content
        </my-custom-element>
      `

      const expected = dedent`
        <%= tag.my_custom_element data: { controller: "example" } do %>
          Content
        <% end %>
      `

      expect(transform(input)).toBe(expected)
    })
  })

  describe("javascript_tag for script elements", () => {
    test("script with inline content", () => {
      expect(transform(`<script>alert('Hello')</script>`)).toBe(
        `<%= javascript_tag "alert('Hello')" %>`
      )
    })

    test("script with block content", () => {
      const input = dedent`
        <script>
          alert('Hello')
        </script>
      `

      const expected = dedent`
        <%= javascript_tag do %>
          alert('Hello')
        <% end %>
      `

      expect(transform(input)).toBe(expected)
    })

    test("script with type attribute and content", () => {
      expect(transform(`<script type="application/javascript">alert('Hello')</script>`)).toBe(
        `<%= javascript_tag "alert('Hello')", type: "application/javascript" %>`
      )
    })
  })

  describe("javascript_include_tag for script elements with src", () => {
    test("script with src attribute", () => {
      expect(transform(`<script src="application.js"></script>`)).toBe(
        `<%= javascript_include_tag "application.js" %>`
      )
    })

    test("script with src and defer", () => {
      expect(transform(`<script src="application.js" defer="defer"></script>`)).toBe(
        `<%= javascript_include_tag "application.js", defer: "defer" %>`
      )
    })

    test("script body with a tag open sequence uses the string form", () => {
      expect(transform('<script>\n  for (var i=0;i<n;i++){}\n</script>')).toBe(
        '<%= javascript_tag "\n  for (var i=0;i<n;i++){}\n" %>'
      )
    })

    test("script body without a tag open sequence keeps the block form", () => {
      expect(transform('<script>\n  for (var i = 0; i < n; i++) {}\n</script>')).toBe(
        '<%= javascript_tag do %>\n  for (var i = 0; i < n; i++) {}\n<% end %>'
      )
    })

    test("script body with a tag open sequence and attributes uses the string form", () => {
      expect(transform('<script type="module">\n  if (a<b) {}\n</script>')).toBe(
        '<%= javascript_tag "\n  if (a<b) {}\n", type: "module" %>'
      )
    })

    test("style body with a tag open sequence uses the string form", () => {
      expect(transform('<style>\n  /* a <style> comment */\n  .a { color: red }\n</style>')).toBe(
        '<%= tag.style "\n  /* a <style> comment */\n  .a { color: red }\n" %>'
      )
    })

    test("script with mixed literal and ERB content uses the block form", () => {
      expect(transform('<script>foo("<%= x %>")</script>')).toBe(
        '<%= javascript_tag do %>foo("<%= x %>")<% end %>'
      )
    })

    test("script with a trailing literal after ERB uses the block form", () => {
      expect(transform('<script>var a = <%= b %>;</script>')).toBe(
        '<%= javascript_tag do %>var a = <%= b %>;<% end %>'
      )
    })

    test("script with mixed content and attributes uses the block form", () => {
      expect(transform('<script type="module">foo("<%= x %>")</script>')).toBe(
        '<%= javascript_tag type: "module" do %>foo("<%= x %>")<% end %>'
      )
    })

    test("script with src and type", () => {
      expect(transform(`<script src="app.js" type="module"></script>`)).toBe(
        `<%= javascript_include_tag "app.js", type: "module" %>`
      )
    })
  })

  describe("image_tag for img elements", () => {
    test("img with src attribute", () => {
      expect(transform('<img src="icon.png">')).toBe(
        '<%= image_tag "icon.png" %>'
      )
    })

    test("img with src and alt", () => {
      expect(transform('<img src="icon.png" alt="Icon">')).toBe(
        '<%= image_tag "icon.png", alt: "Icon" %>'
      )
    })

    test("img with src, alt and class", () => {
      expect(transform('<img src="photo.jpg" alt="Photo" class="avatar">')).toBe(
        '<%= image_tag "photo.jpg", alt: "Photo", class: "avatar" %>'
      )
    })

    test("img with src and data attributes", () => {
      expect(transform('<img src="icon.png" data-controller="image">')).toBe(
        '<%= image_tag "icon.png", data: { controller: "image" } %>'
      )
    })

    test("img self-closing", () => {
      expect(transform('<img src="icon.png" />')).toBe(
        '<%= image_tag "icon.png" %>'
      )
    })

    test("img without src", () => {
      expect(transform('<img alt="Photo">')).toBe(
        '<%= image_tag alt: "Photo" %>'
      )
    })
  })

  describe("stylesheet_link_tag for stylesheet link elements", () => {
    test("stylesheet link", () => {
      expect(transform('<link rel="stylesheet" href="application.css">')).toBe(
        '<%= stylesheet_link_tag "application.css" %>'
      )
    })

    test("stylesheet link self-closing", () => {
      expect(transform('<link rel="stylesheet" href="application.css" />')).toBe(
        '<%= stylesheet_link_tag "application.css" %>'
      )
    })

    test("stylesheet link with media", () => {
      expect(transform('<link rel="stylesheet" href="application.css" media="all">')).toBe(
        '<%= stylesheet_link_tag "application.css", media: "all" %>'
      )
    })

    test("stylesheet link with data attributes", () => {
      expect(transform('<link rel="stylesheet" href="application.css" data-turbo-track="reload">')).toBe(
        '<%= stylesheet_link_tag "application.css", data: { turbo_track: "reload" } %>'
      )
    })

    test("stylesheet link with ERB href", () => {
      expect(transform('<link rel="stylesheet" href="<%= stylesheet_path("application") %>">')).toBe(
        '<%= stylesheet_link_tag stylesheet_path("application") %>'
      )
    })

    test("stylesheet link with attribute order preserved", () => {
      expect(transform('<link href="application.css" media="print" rel="stylesheet">')).toBe(
        '<%= stylesheet_link_tag "application.css", media: "print" %>'
      )
    })
  })

  describe("tag.link for other link elements", () => {
    test("non-stylesheet link", () => {
      expect(transform('<link rel="icon" href="favicon.ico">')).toBe(
        '<%= tag.link rel: "icon", href: "favicon.ico" %>'
      )
    })

    test("preload link", () => {
      expect(transform('<link rel="preload" href="font.woff2" as="font">')).toBe(
        '<%= tag.link rel: "preload", href: "font.woff2", as: "font" %>'
      )
    })

    test("link without rel", () => {
      expect(transform('<link href="application.css">')).toBe(
        '<%= tag.link href: "application.css" %>'
      )
    })

    test("stylesheet link without href", () => {
      expect(transform('<link rel="stylesheet">')).toBe(
        '<%= tag.link rel: "stylesheet" %>'
      )
    })

    test("link with dynamic rel", () => {
      expect(transform('<link rel="<%= rel %>" href="application.css">')).toBe(
        '<%= tag.link rel: rel, href: "application.css" %>'
      )
    })
  })

  describe("ERB in attribute values", () => {
    test("single ERB expression becomes Ruby variable", () => {
      expect(transform('<div class="<%= class_name %>">Content</div>')).toBe(
        '<%= tag.div "Content", class: class_name %>'
      )
    })

    test("a call with parentheses is used as written", () => {
      expect(transform('<div class="<%= merge("a", "b") %>">Content</div>')).toBe(
        '<%= tag.div "Content", class: merge("a", "b") %>'
      )
    })

    test("an index is used as written", () => {
      expect(transform('<div class="<%= styles[:card] %>">Content</div>')).toBe(
        '<%= tag.div "Content", class: styles[:card] %>'
      )
    })

    test("a call without parentheses is parenthesized so it cannot swallow the next option", () => {
      expect(transform('<div class="<%= merge "a", b: 1 %>" id="card">Content</div>')).toBe(
        '<%= tag.div "Content", class: (merge "a", b: 1), id: "card" %>'
      )
    })
  })

  describe("attributes that cannot be represented faithfully", () => {
    test("escapes a double quote in a value", () => {
      expect(transform(`<div title='He said "hi"'>Content</div>`)).toBe(
        '<%= tag.div "Content", title: "He said \\"hi\\"" %>'
      )
    })

    test("escapes interpolation so literal text stays literal", () => {
      expect(transform('<div title="Cost: #{price}">Content</div>')).toBe(
        '<%= tag.div "Content", title: "Cost: \\#{price}" %>'
      )
    })

    test("leaves an element with an entity reference alone", () => {
      expect(transform('<div title="a &amp; b">Content</div>')).toBe(
        '<div title="a &amp; b">Content</div>'
      )
    })

    test("converts a valueless attribute Rails treats as boolean", () => {
      expect(transform('<input type="checkbox" checked>')).toBe(
        '<%= tag.input type: "checkbox", checked: true %>'
      )
    })

    test("leaves an element with a valueless non-boolean attribute alone", () => {
      expect(transform('<a href="/files/report.pdf" download>Report</a>')).toBe(
        '<a href="/files/report.pdf" download>Report</a>'
      )
    })

    test("leaves an element with a name that is not a Ruby key alone", () => {
      expect(transform('<div @click="go()">Content</div>')).toBe(
        '<div @click="go()">Content</div>'
      )
    })

    test("leaves an element with a dynamic attribute name alone", () => {
      expect(transform('<div data-<%= key %>="value">Content</div>')).toBe(
        '<div data-<%= key %>="value">Content</div>'
      )
    })

    test("leaves an element with a repeated attribute alone", () => {
      expect(transform('<div title="first" title="second">Content</div>')).toBe(
        '<div title="first" title="second">Content</div>'
      )
    })

    test("leaves an element with a hyphenated attribute name alone", () => {
      expect(transform('<svg stroke-width="1"></svg>')).toBe(
        '<svg stroke-width="1"></svg>'
      )
    })

    test("leaves a void element with a hyphenated attribute name alone", () => {
      expect(transform('<meta http-equiv="refresh" content="5">')).toBe(
        '<meta http-equiv="refresh" content="5">'
      )
    })

    test("leaves an element with a namespaced attribute name alone", () => {
      expect(transform('<div xml:lang="en">y</div>')).toBe(
        '<div xml:lang="en">y</div>'
      )
    })

    test("leaves an element with invalid data and aria keys alone", () => {
      expect(transform('<div data-a.b="1" aria-x:y="2">y</div>')).toBe(
        '<div data-a.b="1" aria-x:y="2">y</div>'
      )
    })
  })

  describe("tag names that aren't valid Ruby method names", () => {
    test("namespaced tag name uses content_tag", () => {
      expect(transform('<d:response><d:href>/x</d:href></d:response>')).toBe(
        '<%= content_tag "d:response" do %><%= content_tag "d:href", "/x" %><% end %>'
      )
    })

    test("namespaced tag name with inline content and attributes", () => {
      expect(transform('<d:response class="a">y</d:response>')).toBe(
        '<%= content_tag "d:response", "y", class: "a" %>'
      )
    })

    test("namespaced tag name with block body and attributes", () => {
      const input = dedent`
        <d:response class="a">
          <p>y</p>
        </d:response>
      `

      const expected = dedent`
        <%= content_tag "d:response", class: "a" do %>
          <%= tag.p "y" %>
        <% end %>
      `

      expect(transform(input)).toBe(expected)
    })

    test("hyphenated tag name still uses the tag builder", () => {
      expect(transform('<my-custom-element>y</my-custom-element>')).toBe(
        '<%= tag.my_custom_element "y" %>'
      )
    })
  })

  describe("escaping in generated Ruby strings", () => {
    test("quotes in script content are escaped", () => {
      expect(transform('<script>var t = "iframe"; alert("hi")</script>')).toBe(
        '<%= javascript_tag "var t = \\"iframe\\"; alert(\\"hi\\")" %>'
      )
    })

    test("quotes in an attribute value are escaped", () => {
      expect(transform(`<div title='say "hi"'>x</div>`)).toBe(
        '<%= tag.div "x", title: "say \\"hi\\"" %>'
      )
    })

    test("quotes in text content are escaped", () => {
      expect(transform('<div>Say "hi"</div>')).toBe(
        '<%= tag.div "Say \\"hi\\"" %>'
      )
    })

    test("backslashes in an attribute value are escaped", () => {
      expect(transform('<div title="back\\slash">x</div>')).toBe(
        '<%= tag.div "x", title: "back\\\\slash" %>'
      )
    })

    test("literal interpolation syntax in content is escaped", () => {
      expect(transform('<div title="a #{b} c">x</div>')).toBe(
        '<%= tag.div "x", title: "a \\#{b} c" %>'
      )
    })

    test("a bare hash is left unescaped", () => {
      expect(transform('<a href="#">Top</a>')).toBe(
        '<%= link_to "Top", "#" %>'
      )
    })

    test("ERB in an attribute value stays a live interpolation", () => {
      expect(transform('<div class="a <%= b %> c">Say "hi"</div>')).toBe(
        '<%= tag.div "Say \\"hi\\"", class: "a #{b} c" %>'
      )
    })

    test("quotes in link text are escaped", () => {
      expect(transform('<a href="/x">Say "hi"</a>')).toBe(
        '<%= link_to "Say \\"hi\\"", "/x" %>'
      )
    })
  })

  describe("Ruby expressions in attribute values", () => {
    test("unparenthesized call in an attribute value is parenthesized", () => {
      expect(transform('<div id="<%= dom_id post %>" class="x">y</div>')).toBe(
        '<%= tag.div "y", id: (dom_id post), class: "x" %>'
      )
    })

    test("unparenthesized call with a symbol argument is parenthesized", () => {
      expect(transform('<div id="<%= yield_content! :modal_id %>" data-a="1">y</div>')).toBe(
        '<%= tag.div "y", id: (yield_content! :modal_id), data: { a: "1" } %>'
      )
    })

    test("parenthesized call in an attribute value stays bare", () => {
      expect(transform('<div id="<%= dom_id(post) %>" class="x">y</div>')).toBe(
        '<%= tag.div "y", id: dom_id(post), class: "x" %>'
      )
    })

    test("method chain in an attribute value stays bare", () => {
      expect(transform('<div id="<%= @user.name %>" class="x">y</div>')).toBe(
        '<%= tag.div "y", id: @user.name, class: "x" %>'
      )
    })

    test("ternary in an attribute value is parenthesized", () => {
      expect(transform('<div id="<%= a ? b : c %>" class="x">y</div>')).toBe(
        '<%= tag.div "y", id: (a ? b : c), class: "x" %>'
      )
    })

    test("unparenthesized call extracted as a positional argument is parenthesized", () => {
      expect(transform('<a href="<%= user_path @user %>" class="b">Go</a>')).toBe(
        '<%= link_to "Go", (user_path @user), class: "b" %>'
      )
    })
  })
})
