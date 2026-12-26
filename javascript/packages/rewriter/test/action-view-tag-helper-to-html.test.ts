import dedent from "dedent"
import { describe, test, expect, beforeAll } from "vitest"

import { Herb } from "@herb-tools/node-wasm"
import { IdentityPrinter } from "@herb-tools/printer"
import { ActionViewTagHelperToHTMLRewriter } from "../src/index.js"

import type { Node } from "@herb-tools/core"

function transform(input: string): string {
  const parseResult = Herb.parse(input, {
    track_whitespace: true,
    action_view_helpers: true,
  })

  if (parseResult.failed) {
    throw new Error(
      `Parser errors:\n${parseResult.recursiveErrors().map(e => `  - ${e.message}`).join("\n")}`
    )
  }

  const rewriter = new ActionViewTagHelperToHTMLRewriter()
  const node = rewriter.rewrite(parseResult.value as Node, { baseDir: process.cwd() })

  return IdentityPrinter.print(node)
}

describe("ActionViewTagHelperToHTMLRewriter", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  test("name and description", () => {
    const rewriter = new ActionViewTagHelperToHTMLRewriter()
    expect(rewriter.name).toBe("action-view-tag-helper-to-html")
    expect(rewriter.description).toContain("ActionView")
  })

  describe("tag.* helpers", () => {
    test("tag.div with block", () => {
      const input = dedent`
        <%= tag.div do %>
          Content
        <% end %>
      `

      const expected = dedent`
        <div>
          Content
        </div>
      `

      expect(transform(input)).toBe(expected)
    })

    test("tag.div with content as argument", () => {
      expect(transform('<%= tag.div "Content" %>')).toBe(
        "<div>Content</div>"
      )
    })

    test("tag.div with attributes", () => {
      const input = dedent`
        <%= tag.div class: "content" do %>
          Content
        <% end %>
      `

      const expected = dedent`
        <div class="content">
          Content
        </div>
      `

      expect(transform(input)).toBe(expected)
    })

    test("tag.div with content as argument and attributes", () => {
      expect(transform('<%= tag.div "Content", class: "content" %>')).toBe(
        '<div class="content">Content</div>'
      )
    })

    test("tag.div with multiple attributes", () => {
      const input = dedent`
        <%= tag.div class: "content", id: "main" do %>
          Content
        <% end %>
      `

      const expected = dedent`
        <div class="content" id="main">
          Content
        </div>
      `

      expect(transform(input)).toBe(expected)
    })

    test("tag.div with data attributes in hash style", () => {
      const input = dedent`
        <%= tag.div data: { controller: "content" } do %>
          Content
        <% end %>
      `

      const expected = dedent`
        <div data-controller="content">
          Content
        </div>
      `

      expect(transform(input)).toBe(expected)
    })

    test("tag.div with shorthand keyword arguments wraps each in ERB", () => {
      expect(transform('<%= tag.div(height:, width:) %>')).toBe(
        '<div height="<%= height %>" width="<%= width %>"></div>'
      )
    })

    test("tag.div with a dynamic boolean attribute becomes a conditional attribute", () => {
      expect(transform('<%= tag.div hidden: a != b %>')).toBe(
        '<div <% if (a != b) %>hidden<% end %>></div>'
      )
    })

    test("tag.div with a shorthand boolean attribute becomes a conditional attribute", () => {
      expect(transform('<%= tag.div(hidden:) %>')).toBe(
        '<div <% if (hidden) %>hidden<% end %>></div>'
      )
    })

    test("tag.div with a dynamic boolean attribute inside a data hash keeps its value", () => {
      expect(transform('<%= tag.div data: { hidden: a != b } %>')).toBe(
        '<div data-hidden="<%= ::Herb::Engine.nested_attribute_value(a != b) %>"></div>'
      )
    })

    test("tag.div with variable attribute value wraps in ERB", () => {
      const input = dedent`
        <%= tag.div class: class_name do %>
          Content
        <% end %>
      `

      const expected = dedent`
        <div class="<%= class_name %>">
          Content
        </div>
      `

      expect(transform(input)).toBe(expected)
    })

    test.each([
      ['<%= tag.div class: "card #{kind}" %>', '<div class="card <%= kind %>"></div>'],
      ['<%= tag.div :class => "card #{kind}" %>', '<div class="card <%= kind %>"></div>'],
      ['<%= tag.div class: "card" " wide" %>', '<div class="card wide"></div>'],
      ['<%= tag.div :class => "card" " wide" %>', '<div class="card wide"></div>'],
      ['<div <%= tag.attributes(class: "card #{kind}") %>></div>', '<div class="card <%= kind %>"></div>'],
      ['<div <%= tag.attributes(:class => "card" " wide") %>></div>', '<div class="card wide"></div>'],
    ])("writes `=` as the separator for %j", (input, expected) => {
      expect(transform(input)).toBe(expected)
    })

    test("tag.div with data attribute ruby literal value", () => {
      const input = dedent`
        <%= tag.div data: { controller: "content", user_id: 123 } do %>
          Content
        <% end %>
      `

      const expected = dedent`
        <div data-controller="content" data-user-id="123">
          Content
        </div>
      `

      expect(transform(input)).toBe(expected)
    })

    test("tag.br void element", () => {
      expect(transform("<%= tag.br %>")).toBe("<br />")
    })

    test("tag.hr void element with attributes", () => {
      expect(transform('<%= tag.hr class: "divider" %>')).toBe(
        '<hr class="divider" />'
      )
    })

    test("tag.img void element with attributes", () => {
      expect(transform('<%= tag.img src: "image.png", alt: "Photo" %>')).toBe(
        '<img src="image.png" alt="Photo" />'
      )
    })

    test("tag.img with content argument reports parser error", () => {
      expect(() => transform('<%= tag.img "/image.png" %>')).toThrow(
        "Void element `img` cannot have content"
      )
    })

    test("tag.img with content argument and data attributes reports parser error", () => {
      expect(() => transform('<%= tag.img "/image.png", data: { controller: "image" } %>')).toThrow(
        "Void element `img` cannot have content"
      )
    })

    test("tag.details with inline block", () => {
      expect(transform('<%= tag.details { "Some content" } %>')).toBe(
        "<details>Some content</details>"
      )
    })

    test("tag.div with inline block and attributes", () => {
      expect(transform('<%= tag.div(class: "container") { "Hello" } %>')).toBe(
        '<div class="container">Hello</div>'
      )
    })

    test("tag.p with inline block and ruby expression", () => {
      expect(transform('<%= tag.p { @user.name } %>')).toBe(
        "<p><%= @user.name %></p>"
      )
    })

    test("tag.div with content argument and block prefers block content", () => {
      expect(transform('<%= tag.div("argument") { "Block" } %>')).toBe(
        "<div>Block</div>"
      )
    })

    test("tag.div with splat attributes", () => {
      const input = dedent`
        <%= tag.div class: "content", **attributes do %>
          Content
        <% end %>
      `

      const expected = dedent`
        <div class="content" <%= tag.attributes({**attributes}) %>>
          Content
        </div>
      `

      expect(transform(input)).toBe(expected)
    })

    test("tag.h3 with variable content argument and attributes", () => {
      expect(transform('<%= tag.h3(title, class: "heading") %>')).toBe(
        '<h3 class="heading"><%= title %></h3>'
      )
    })

    test("tag.p with variable content argument and attributes without parens", () => {
      expect(transform('<%= tag.p message, class: "text" %>')).toBe(
        '<p class="text"><%= message %></p>'
      )
    })

    test("tag.div with render call as content argument and attributes", () => {
      expect(transform('<%= tag.div(render("icons/icon"), class: "icon") %>')).toBe(
        '<div class="icon"><%= render("icons/icon") %></div>'
      )
    })

    test("tag.span with instance variable content argument", () => {
      expect(transform('<%= tag.span @user.name, class: "name" %>')).toBe(
        '<span class="name"><%= @user.name %></span>'
      )
    })

    test("tag.h1 with method call content argument", () => {
      expect(transform('<%= tag.h1 t(".title"), class: "heading" %>')).toBe(
        '<h1 class="heading"><%= t(".title") %></h1>'
      )
    })

    test("tag.div with variable content argument only", () => {
      expect(transform('<%= tag.div content %>')).toBe(
        '<div><%= content %></div>'
      )
    })

    test("tag.h3 with postfix if condition", () => {
      expect(transform('<%= tag.h3(title, class: "heading") if title.present? %>')).toBe(
        '<% if title.present? %><h3 class="heading"><%= title %></h3><% end %>'
      )
    })

    test("tag.p with postfix unless condition", () => {
      expect(transform('<%= tag.p message, class: "text" unless hidden? %>')).toBe(
        '<% unless hidden? %><p class="text"><%= message %></p><% end %>'
      )
    })

    test("tag.div with postfix if condition and string content", () => {
      expect(transform('<%= tag.div "Content", class: "box" if show? %>')).toBe(
        '<% if show? %><div class="box">Content</div><% end %>'
      )
    })

    test("tag.span with postfix if condition and no attributes", () => {
      expect(transform('<%= tag.span @user.name if @user %>')).toBe(
        '<% if @user %><span><%= @user.name %></span><% end %>'
      )
    })

    test("tag.div with nested tag helpers and postfix conditions", () => {
      const input = dedent`
        <%= tag.div(class: wrapper_classes) do %>
          <%= tag.div(render("icons/\#{icon}"), class: icon_classes) if icon.present? %>

          <%= tag.div do %>
            <%= tag.h3(title, class: title_classes) if title.present? %>
            <%= tag.p(message, class: message_classes) %>
          <% end %>
        <% end %>
      `

      const expected = dedent`
        <div class="<%= wrapper_classes %>">
          <% if icon.present? %><div class="<%= icon_classes %>"><%= render("icons/\#{icon}") %></div><% end %>

          <div>
            <% if title.present? %><h3 class="<%= title_classes %>"><%= title %></h3><% end %>
            <p class="<%= message_classes %>"><%= message %></p>
          </div>
        </div>
      `

      expect(transform(input)).toBe(expected)
    })

    test("tag.script with nonce true passes through as literal", () => {
      expect(transform('<%= tag.script(nonce: true) { "alert(1)".html_safe } %>')).toBe(
        '<script nonce="true"><%= "alert(1)".html_safe %></script>'
      )
    })

    test("tag.script with nonce false passes through as literal", () => {
      expect(transform('<%= tag.script(nonce: false) { "alert(1)".html_safe } %>')).toBe(
        '<script nonce="false"><%= "alert(1)".html_safe %></script>'
      )
    })
  })

  describe("content_tag helpers", () => {
    test("content_tag with inline block", () => {
      expect(transform('<%= content_tag(:details) { "Some content" } %>')).toBe(
        "<details>Some content</details>"
      )
    })

    test("content_tag with inline block and attributes", () => {
      expect(transform('<%= content_tag(:div, class: "container") { "Hello" } %>')).toBe(
        '<div class="container">Hello</div>'
      )
    })

    test("content_tag with inline block and ruby expression", () => {
      expect(transform('<%= content_tag(:p) { @user.name } %>')).toBe(
        "<p><%= @user.name %></p>"
      )
    })

    test("content_tag with content argument and block prefers block content", () => {
      expect(transform('<%= content_tag(:div, "argument") { "Block" } %>')).toBe(
        "<div>Block</div>"
      )
    })

    test("content_tag :script with nonce true passes through as literal", () => {
      expect(transform('<%= content_tag(:script, "alert(1)", nonce: true) %>')).toBe(
        '<script nonce="true">alert(1)</script>'
      )
    })

    test("content_tag :script with nonce false passes through as literal", () => {
      expect(transform('<%= content_tag(:script, "alert(1)", nonce: false) %>')).toBe(
        '<script nonce="false">alert(1)</script>'
      )
    })

    test("content_tag with splat attributes", () => {
      const input = dedent`
        <%= content_tag(:div, **attributes) do %>
          Content
        <% end %>
      `

      const expected = dedent`
        <div <%= tag.attributes({**attributes}) %>>
          Content
        </div>
      `

      expect(transform(input)).toBe(expected)
    })

    test("content_tag with splat attributes in data", () => {
      const input = dedent`
        <%= content_tag(:div, data: { controller: "one", **attributes }) do %>
          Content
        <% end %>
      `

      const expected = dedent`
        <div data-controller="one" <%= tag.attributes(data: attributes) %>>
          Content
        </div>
      `

      expect(transform(input)).toBe(expected)
    })

    test("content_tag with splat attributes in aria", () => {
      const input = dedent`
        <%= content_tag(:div, aria: { label: "one", **attributes }) do %>
          Content
        <% end %>
      `

      const expected = dedent`
        <div aria-label="one" <%= tag.attributes(aria: attributes) %>>
          Content
        </div>
      `

      expect(transform(input)).toBe(expected)
    })
  })

  describe("nested helpers", () => {
    test("nested tag helpers are also converted", () => {
      const input = dedent`
        <%= tag.div class: "outer" do %>
          <%= tag.span "Inner" %>
        <% end %>
      `

      const expected = dedent`
        <div class="outer">
          <span>Inner</span>
        </div>
      `

      expect(transform(input)).toBe(expected)
    })
  })

  describe("link_to helpers", () => {
    test("link_to with path only", () => {
      expect(transform("<%= link_to root_path %>")).toBe(
        '<a href="<%= root_path %>"><%= root_path.to_s %></a>'
      )
    })

    test("link_to with model", () => {
      expect(transform("<%= link_to @profile %>")).toBe(
        '<a href="<%= url_for(@profile) %>"><%= @profile.to_s %></a>'
      )
    })

    test("link_to with :back", () => {
      expect(transform('<%= link_to "Back", :back %>')).toBe(
        '<a href="<%= url_for(:back) %>">Back</a>'
      )
    })

    test("link_to with inline block", () => {
      expect(transform('<%= link_to("#") { "Click me" } %>')).toBe(
        '<a href="#">Click me</a>'
      )
    })

    test("link_to with inline block and attributes", () => {
      expect(transform('<%= link_to("/about", class: "btn") { "About" } %>')).toBe(
        '<a class="btn" href="/about">About</a>'
      )
    })

    test("link_to with inline block and ruby expression", () => {
      expect(transform('<%= link_to("#") { @user.name } %>')).toBe(
        '<a href="#"><%= @user.name %></a>'
      )
    })

    test("link_to with content argument and block prefers block content", () => {
      expect(transform('<%= link_to("#", "argument") { "Block" } %>')).toBe(
        `<a href="#">Block</a>`
      )
    })

    test.each([
      '<%= link_to "x", "/a", html_options %>',
      '<%= link_to "x", url, html_options %>',
      '<%= link_to "x", "/a", active ? html_options : nil %>',
      '<%= link_to "x", "/a", **html_options %>',
      '<%= link_to("/a", html_options) { "x" } %>',
      '<%= link_to "/a", html_options do %>x<% end %>',
    ])("keeps the helper when its options are only known at render time in `%s`", (template) => {
      expect(transform(template)).toBe(template)
    })

    test("converts the content of a link_to block with options in a variable", () => {
      expect(transform('<%= link_to "/a", html_options do %><%= tag.b "x" %><% end %>')).toBe(
        '<%= link_to "/a", html_options do %><b>x</b><% end %>'
      )
    })

    test.each([
      ['<%= link_to "x", "/a", nil %>', '<a href="/a">x</a>'],
      ['<%= link_to "x", "/a", { class: "btn" } %>', '<a class="btn" href="/a">x</a>'],
      ['<%= link_to "x", "/a", data: { **attributes } %>', '<a <%= tag.attributes(data: attributes) %> href="/a">x</a>'],
    ])("converts `%s`", (template, expected) => {
      expect(transform(template)).toBe(expected)
    })
  })

  describe("turbo_frame_tag helpers", () => {
    test("turbo_frame_tag with block", () => {
      const input = dedent`
        <%= turbo_frame_tag "tray" do %>
          Content
        <% end %>
      `

      const expected = dedent`
        <turbo-frame id="tray">
          Content
        </turbo-frame>
      `

      expect(transform(input)).toBe(expected)
    })

    test("turbo_frame_tag without block", () => {
      expect(transform('<%= turbo_frame_tag "tray" %>')).toBe(
        '<turbo-frame id="tray"></turbo-frame>'
      )
    })

    test("turbo_frame_tag with src attribute", () => {
      expect(transform('<%= turbo_frame_tag "tray", src: tray_path(tray) %>')).toBe(
        '<turbo-frame id="tray" src="<%= tray_path(tray) %>"></turbo-frame>'
      )
    })

    test("turbo_frame_tag with src and target attributes", () => {
      expect(transform('<%= turbo_frame_tag "tray", src: tray_path(tray), target: "_top" %>')).toBe(
        '<turbo-frame id="tray" src="<%= tray_path(tray) %>" target="_top"></turbo-frame>'
      )
    })

    test("turbo_frame_tag with loading lazy", () => {
      expect(transform('<%= turbo_frame_tag "tray", src: tray_path(tray), loading: "lazy" %>')).toBe(
        '<turbo-frame loading="lazy" id="tray" src="<%= tray_path(tray) %>"></turbo-frame>'
      )
    })

    test("turbo_frame_tag with class attribute and block", () => {
      const input = dedent`
        <%= turbo_frame_tag "tray", class: "frame" do %>
          Content
        <% end %>
      `

      const expected = dedent`
        <turbo-frame class="frame" id="tray">
          Content
        </turbo-frame>
      `

      expect(transform(input)).toBe(expected)
    })

    test("turbo_frame_tag with variable id", () => {
      const input = dedent`
        <%= turbo_frame_tag dom_id(post) do %>
          Content
        <% end %>
      `

      const expected = dedent`
        <turbo-frame id="<%= dom_id(post) %>">
          Content
        </turbo-frame>
      `

      expect(transform(input)).toBe(expected)
    })

    test("turbo_frame_tag with data attributes", () => {
      const input = dedent`
        <%= turbo_frame_tag "tray", data: { controller: "frame" } do %>
          Content
        <% end %>
      `

      const expected = dedent`
        <turbo-frame data-controller="frame" id="tray">
          Content
        </turbo-frame>
      `

      expect(transform(input)).toBe(expected)
    })

    test("turbo_frame_tag with splat attributes", () => {
      const input = dedent`
        <%= turbo_frame_tag "tray", **attributes do %>
          Content
        <% end %>
      `

      const expected = dedent`
        <turbo-frame <%= tag.attributes({**attributes}) %> id="tray">
          Content
        </turbo-frame>
      `

      expect(transform(input)).toBe(expected)
    })
  })

  describe("javascript_tag helpers", () => {
    test("javascript_tag with content as argument", () => {
      expect(transform(`<%= javascript_tag "alert('Hello')" %>`)).toBe(
        `<script>\n//<![CDATA[\nalert('Hello')\n//]]>\n</script>`
      )
    })

    test("javascript_tag with block", () => {
      const input = dedent`
        <%= javascript_tag do %>
          alert('Hello')
        <% end %>
      `

      const expected = dedent`
        <script>
        //<![CDATA[

          alert('Hello')

        //]]>
        </script>
      `

      expect(transform(input)).toBe(expected)
    })

    test("javascript_tag with type attribute", () => {
      expect(transform(`<%= javascript_tag "alert('Hello')", type: "application/javascript" %>`)).toBe(
        `<script type="application/javascript">\n//<![CDATA[\nalert('Hello')\n//]]>\n</script>`
      )
    })

    test("javascript_tag with nonce true resolves to content_security_policy_nonce", () => {
      const input = dedent`
        <%= javascript_tag nonce: true do %>
          alert('Hello')
        <% end %>
      `

      const expected = dedent`
        <script nonce="<%= content_security_policy_nonce %>">
        //<![CDATA[

          alert('Hello')

        //]]>
        </script>
      `

      expect(transform(input)).toBe(expected)
    })

    test("javascript_tag with nonce false omits nonce attribute", () => {
      const input = dedent`
        <%= javascript_tag nonce: false do %>
          alert('Hello')
        <% end %>
      `

      const expected = dedent`
        <script>
        //<![CDATA[

          alert('Hello')

        //]]>
        </script>
      `

      expect(transform(input)).toBe(expected)
    })
  })

  describe("javascript_include_tag helpers", () => {
    test("javascript_include_tag with single source", () => {
      expect(transform(`<%= javascript_include_tag "application" %>`)).toBe(
        `<script src="<%= javascript_path("application") %>"></script>`
      )
    })

    test("javascript_include_tag with defer", () => {
      expect(transform(`<%= javascript_include_tag "application", defer: true %>`)).toBe(
        `<script defer src="<%= javascript_path("application") %>"></script>`
      )
    })

    test("javascript_include_tag with multiple sources", () => {
      expect(transform(`<%= javascript_include_tag "application", "vendor" %>`)).toBe(
        dedent`
          <script src="<%= javascript_path("application") %>"></script>
          <script src="<%= javascript_path("vendor") %>"></script>
        `
      )
    })

    test("javascript_include_tag with nonce true resolves to content_security_policy_nonce", () => {
      expect(transform(`<%= javascript_include_tag "application", nonce: true %>`)).toBe(
        `<script nonce="<%= content_security_policy_nonce %>" src="<%= javascript_path("application") %>"></script>`
      )
    })

    test("javascript_include_tag with nonce false omits nonce attribute", () => {
      expect(transform(`<%= javascript_include_tag "application", nonce: false %>`)).toBe(
        `<script src="<%= javascript_path("application") %>"></script>`
      )
    })

    test("javascript_include_tag with interpolated nonce", () => {
      expect(transform('<%= javascript_include_tag "application", nonce: "static-#{dynamic}" %>')).toBe(
        '<script nonce="static-<%= dynamic %>" src="<%= javascript_path("application") %>"></script>'
      )
    })

    test("javascript_include_tag with data attributes", () => {
      expect(transform(`<%= javascript_include_tag "application", data: { turbo_track: "reload" } %>`)).toBe(
        `<script data-turbo-track="reload" src="<%= javascript_path("application") %>"></script>`
      )
    })

    test("javascript_include_tag with .js extension", () => {
      expect(transform(`<%= javascript_include_tag "xmlhr.js" %>`)).toBe(
        `<script src="<%= javascript_path("xmlhr.js") %>"></script>`
      )
    })

    test("javascript_include_tag with URL", () => {
      expect(transform(`<%= javascript_include_tag "http://www.example.com/xmlhr" %>`)).toBe(
        `<script src="http://www.example.com/xmlhr"></script>`
      )
    })

    test("javascript_include_tag with URL ending in .js", () => {
      expect(transform(`<%= javascript_include_tag "http://www.example.com/xmlhr.js" %>`)).toBe(
        `<script src="http://www.example.com/xmlhr.js"></script>`
      )
    })

    test("javascript_include_tag with protocol-relative URL", () => {
      expect(transform(`<%= javascript_include_tag "//cdn.example.com/app.js" %>`)).toBe(
        `<script src="//cdn.example.com/app.js"></script>`
      )
    })

    test("javascript_include_tag with URL and nonce", () => {
      expect(transform(`<%= javascript_include_tag "http://www.example.com/xmlhr.js", nonce: true %>`)).toBe(
        `<script nonce="<%= content_security_policy_nonce %>" src="http://www.example.com/xmlhr.js"></script>`
      )
    })

    test("javascript_include_tag with URL and async", () => {
      expect(transform(`<%= javascript_include_tag "http://www.example.com/xmlhr.js", async: true %>`)).toBe(
        `<script async src="http://www.example.com/xmlhr.js"></script>`
      )
    })

    test("javascript_include_tag with URL and defer", () => {
      expect(transform(`<%= javascript_include_tag "http://www.example.com/xmlhr.js", defer: true %>`)).toBe(
        `<script defer src="http://www.example.com/xmlhr.js"></script>`
      )
    })

    test("javascript_include_tag with defer as string", () => {
      expect(transform(`<%= javascript_include_tag "application", defer: "true" %>`)).toBe(
        `<script defer="true" src="<%= javascript_path("application") %>"></script>`
      )
    })

    test("javascript_include_tag with extname false forwards to javascript_path", () => {
      expect(transform(`<%= javascript_include_tag "template.jst", extname: false %>`)).toBe(
        `<script src="<%= javascript_path("template.jst", extname: false) %>"></script>`
      )
    })

    test("javascript_include_tag with host and protocol forwards to javascript_path", () => {
      expect(transform(`<%= javascript_include_tag "xmlhr", host: "localhost", protocol: "https" %>`)).toBe(
        `<script src="<%= javascript_path("xmlhr", host: "localhost", protocol: "https") %>"></script>`
      )
    })

    test("javascript_include_tag with multiple sources including path", () => {
      expect(transform(`<%= javascript_include_tag "common.javascript", "/elsewhere/cools" %>`)).toBe(
        dedent`
          <script src="<%= javascript_path("common.javascript") %>"></script>
          <script src="<%= javascript_path("/elsewhere/cools") %>"></script>
        `
      )
    })

    test("javascript_include_tag with asset_path", () => {
      expect(transform(`<%= javascript_include_tag asset_path("application.js") %>`)).toBe(
        `<script src="<%= asset_path("application.js") %>"></script>`
      )
    })

    test("javascript_include_tag with skip_pipeline forwards to javascript_path", () => {
      expect(transform(`<%= javascript_include_tag "application", skip_pipeline: true %>`)).toBe(
        `<script src="<%= javascript_path("application", skip_pipeline: true) %>"></script>`
      )
    })

    test("javascript_include_tag with protocol forwards to javascript_path", () => {
      expect(transform(`<%= javascript_include_tag "application", protocol: "https" %>`)).toBe(
        `<script src="<%= javascript_path("application", protocol: "https") %>"></script>`
      )
    })
  })

  describe("image_tag helpers", () => {
    test("image_tag with string source", () => {
      expect(transform('<%= image_tag "icon.png" %>')).toBe(
        '<img src="<%= image_path("icon.png") %>" />'
      )
    })

    test("image_tag with alt attribute", () => {
      expect(transform('<%= image_tag "icon.png", alt: "Icon" %>')).toBe(
        '<img alt="Icon" src="<%= image_path("icon.png") %>" />'
      )
    })

    test("image_tag with multiple attributes", () => {
      expect(transform('<%= image_tag "photo.jpg", alt: "Photo", class: "avatar" %>')).toBe(
        '<img alt="Photo" class="avatar" src="<%= image_path("photo.jpg") %>" />'
      )
    })

    test("image_tag with URL source", () => {
      expect(transform('<%= image_tag "http://example.com/icon.png" %>')).toBe(
        '<img src="http://example.com/icon.png" />'
      )
    })

    test("image_tag with protocol-relative URL", () => {
      expect(transform('<%= image_tag "//cdn.example.com/icon.png" %>')).toBe(
        '<img src="//cdn.example.com/icon.png" />'
      )
    })

    test("image_tag with ruby expression source wraps in image_path", () => {
      expect(transform('<%= image_tag user.avatar %>')).toBe(
        '<img src="<%= image_path(user.avatar) %>" />'
      )
    })

    test("image_tag with image_path source passes through", () => {
      expect(transform('<%= image_tag image_path("icon.png") %>')).toBe(
        '<img src="<%= image_path("icon.png") %>" />'
      )
    })

    test("image_tag with asset_path source passes through", () => {
      expect(transform('<%= image_tag asset_path("icon.png") %>')).toBe(
        '<img src="<%= asset_path("icon.png") %>" />'
      )
    })

    test("image_tag with image_url source passes through", () => {
      expect(transform('<%= image_tag image_url("icon.png") %>')).toBe(
        '<img src="<%= image_url("icon.png") %>" />'
      )
    })

    test("image_tag with asset_url source passes through", () => {
      expect(transform('<%= image_tag asset_url("icon.png") %>')).toBe(
        '<img src="<%= asset_url("icon.png") %>" />'
      )
    })

    test("image_tag with instance variable method wraps in image_path", () => {
      expect(transform('<%= image_tag @post.cover_image %>')).toBe(
        '<img src="<%= image_path(@post.cover_image) %>" />'
      )
    })

    test("image_tag with data attributes", () => {
      expect(transform('<%= image_tag "icon.png", data: { controller: "image" } %>')).toBe(
        '<img data-controller="image" src="<%= image_path("icon.png") %>" />'
      )
    })

    test("image_tag with splat attributes", () => {
      expect(transform('<%= image_tag "icon.png", **attributes %>')).toBe(
        '<img <%= tag.attributes({**attributes}) %> src="<%= image_path("icon.png") %>" />'
      )
    })

    test("image_tag with skip_pipeline forwards to image_path", () => {
      expect(transform('<%= image_tag "icon.png", skip_pipeline: true %>')).toBe(
        '<img src="<%= image_path("icon.png", skip_pipeline: true) %>" />'
      )
    })

    test("image_tag with size WxH creates width and height attributes", () => {
      expect(transform('<%= image_tag "icon.png", size: "32x32" %>')).toBe(
        '<img width="32" height="32" src="<%= image_path("icon.png") %>" />'
      )
    })

    test("image_tag with size N creates square width and height attributes", () => {
      expect(transform('<%= image_tag "icon.png", size: "32" %>')).toBe(
        '<img width="32" height="32" src="<%= image_path("icon.png") %>" />'
      )
    })

    test("image_tag with size and other attributes", () => {
      expect(transform('<%= image_tag "icon.png", size: "32x32", alt: "Icon", class: "avatar" %>')).toBe(
        '<img alt="Icon" class="avatar" width="32" height="32" src="<%= image_path("icon.png") %>" />'
      )
    })

    test("image_tag with dynamic size expands to width and height", () => {
      expect(transform('<%= image_tag "icon.png", size: some_var %>')).toBe(
        '<img width="<%= some_var.to_s.split("x", 2)[0] %>" height="<%= some_var.to_s.split("x", 2)[-1] %>" src="<%= image_path("icon.png") %>" />'
      )
    })

    test("image_tag with string source does not segfault with path_options signature", () => {
      expect(transform('<%= image_tag "logo.png", alt: "Logo", class: "brand" %>')).toBe(
        '<img alt="Logo" class="brand" src="<%= image_path("logo.png") %>" />'
      )
    })
  })

  describe("stylesheet_link_tag helpers", () => {
    test("stylesheet_link_tag with source", () => {
      expect(transform('<%= stylesheet_link_tag "style" %>')).toBe(
        '<link rel="stylesheet" href="<%= stylesheet_path("style") %>" />'
      )
    })

    test("stylesheet_link_tag with source including extension", () => {
      expect(transform('<%= stylesheet_link_tag "style.css" %>')).toBe(
        '<link rel="stylesheet" href="<%= stylesheet_path("style.css") %>" />'
      )
    })

    test("stylesheet_link_tag with URL", () => {
      expect(transform('<%= stylesheet_link_tag "http://www.example.com/style.css" %>')).toBe(
        '<link rel="stylesheet" href="http://www.example.com/style.css" />'
      )
    })

    test("stylesheet_link_tag with extname false, skip_pipeline and rel", () => {
      expect(transform('<%= stylesheet_link_tag "style.less", extname: false, skip_pipeline: true, rel: "stylesheet/less" %>')).toBe(
        '<link rel="stylesheet/less" href="<%= stylesheet_path("style.less", extname: false, skip_pipeline: true) %>" />'
      )
    })

    test("stylesheet_link_tag with media all", () => {
      expect(transform('<%= stylesheet_link_tag "style", media: "all" %>')).toBe(
        '<link rel="stylesheet" href="<%= stylesheet_path("style") %>" media="all" />'
      )
    })

    test("stylesheet_link_tag with media print", () => {
      expect(transform('<%= stylesheet_link_tag "style", media: "print" %>')).toBe(
        '<link rel="stylesheet" href="<%= stylesheet_path("style") %>" media="print" />'
      )
    })

    test("stylesheet_link_tag with multiple sources", () => {
      expect(transform('<%= stylesheet_link_tag "random.styles", "/css/stylish" %>')).toBe(
        dedent`
          <link rel="stylesheet" href="<%= stylesheet_path("random.styles") %>" />
          <link rel="stylesheet" href="<%= stylesheet_path("/css/stylish") %>" />
        `
      )
    })

    test("stylesheet_link_tag with protocol-relative URL", () => {
      expect(transform('<%= stylesheet_link_tag "//cdn.example.com/style.css" %>')).toBe(
        '<link rel="stylesheet" href="//cdn.example.com/style.css" />'
      )
    })

    test("stylesheet_link_tag with host and protocol forwards to stylesheet_path", () => {
      expect(transform('<%= stylesheet_link_tag "style", host: "localhost", protocol: "https" %>')).toBe(
        '<link rel="stylesheet" href="<%= stylesheet_path("style", host: "localhost", protocol: "https") %>" />'
      )
    })

    test("stylesheet_link_tag with skip_pipeline forwards to stylesheet_path", () => {
      expect(transform('<%= stylesheet_link_tag "application", skip_pipeline: true %>')).toBe(
        '<link rel="stylesheet" href="<%= stylesheet_path("application", skip_pipeline: true) %>" />'
      )
    })

    test("stylesheet_link_tag with rel keeps the explicit value in the leading position", () => {
      expect(transform('<%= stylesheet_link_tag "application", rel: "preload" %>')).toBe(
        '<link rel="preload" href="<%= stylesheet_path("application") %>" />'
      )
    })

    test("stylesheet_link_tag with nonce true resolves to content_security_policy_nonce", () => {
      expect(transform('<%= stylesheet_link_tag "application", nonce: true %>')).toBe(
        '<link rel="stylesheet" href="<%= stylesheet_path("application") %>" nonce="<%= content_security_policy_nonce %>" />'
      )
    })

    test("stylesheet_link_tag with nonce false omits nonce attribute", () => {
      expect(transform('<%= stylesheet_link_tag "application", nonce: false %>')).toBe(
        '<link rel="stylesheet" href="<%= stylesheet_path("application") %>" />'
      )
    })

    test("stylesheet_link_tag with interpolated nonce", () => {
      expect(transform('<%= stylesheet_link_tag "application", nonce: "static-#{dynamic}" %>')).toBe(
        '<link rel="stylesheet" href="<%= stylesheet_path("application") %>" nonce="static-<%= dynamic %>" />'
      )
    })

    test("stylesheet_link_tag with data attributes", () => {
      expect(transform('<%= stylesheet_link_tag "application", data: { turbo_track: "reload" } %>')).toBe(
        '<link rel="stylesheet" href="<%= stylesheet_path("application") %>" data-turbo-track="reload" />'
      )
    })

    test("stylesheet_link_tag with asset_path source passes through", () => {
      expect(transform('<%= stylesheet_link_tag asset_path("application.css") %>')).toBe(
        '<link rel="stylesheet" href="<%= asset_path("application.css") %>" />'
      )
    })

    test("stylesheet_link_tag with ruby expression source wraps in stylesheet_path", () => {
      expect(transform('<%= stylesheet_link_tag stylesheet %>')).toBe(
        '<link rel="stylesheet" href="<%= stylesheet_path(stylesheet) %>" />'
      )
    })

    test("stylesheet_link_tag with splat attributes", () => {
      expect(transform('<%= stylesheet_link_tag "application", **attributes %>')).toBe(
        '<link rel="stylesheet" href="<%= stylesheet_path("application") %>" <%= tag.attributes({**attributes}) %> />'
      )
    })

    test("stylesheet_link_tag with multiple sources and media", () => {
      expect(transform('<%= stylesheet_link_tag "application", "admin", media: "all" %>')).toBe(
        dedent`
          <link rel="stylesheet" href="<%= stylesheet_path("application") %>" media="all" />
          <link rel="stylesheet" href="<%= stylesheet_path("admin") %>" media="all" />
        `
      )
    })
  })

  describe("class attribute handling", () => {
    test("tag.div with conditional class hash wraps in token_list", () => {
      expect(transform('<%= tag.div class: { active: true, hidden: false } %>')).toBe(
        '<div class="<%= token_list({ active: true, hidden: false }) %>"></div>'
      )
    })

    test("tag.div with dynamic conditional class hash wraps in token_list", () => {
      expect(transform('<%= tag.div class: { active: @is_active } %>')).toBe(
        '<div class="<%= token_list({ active: @is_active }) %>"></div>'
      )
    })

    test("tag.div with mixed array class wraps in token_list", () => {
      expect(transform('<%= tag.div class: ["a", variable] %>')).toBe(
        '<div class="<%= token_list(["a", variable]) %>"></div>'
      )
    })

    test("tag.div with static string array class joins with spaces", () => {
      expect(transform('<%= tag.div class: ["kitties", "puppies"] %>')).toBe(
        '<div class="kitties puppies"></div>'
      )
    })

    test("tag.div with %w() class joins with spaces", () => {
      expect(transform('<%= tag.div class: %w( kitties puppies ) %>')).toBe(
        '<div class="kitties puppies"></div>'
      )
    })

    test("content_tag with mixed array and conditional hash class wraps in token_list", () => {
      expect(transform('<%= content_tag(:div, "Hello world!", class: ["strong", { highlight: current_user.admin? }]) %>')).toBe(
        '<div class="<%= token_list(["strong", { highlight: current_user.admin? }]) %>">Hello world!</div>'
      )
    })
  })

  describe("data attribute handling", () => {
    test("tag.div with integer data attribute inlines directly", () => {
      expect(transform('<%= tag.div data: { count: 42 } %>')).toBe(
        '<div data-count="42"></div>'
      )
    })

    test("tag.div with array data attribute wraps in nested_attribute_value", () => {
      expect(transform('<%= tag.div data: { items: ["a", "b"] } %>')).toBe(
        '<div data-items="<%= ::Herb::Engine.nested_attribute_value(["a", "b"]) %>"></div>'
      )
    })

    test("tag.div with nested hash data attribute wraps in nested_attribute_value", () => {
      expect(transform('<%= tag.div data: { config: { nested: "hash" } } %>')).toBe(
        '<div data-config="<%= ::Herb::Engine.nested_attribute_value({ nested: "hash" }) %>"></div>'
      )
    })
  })

  describe("static attribute values", () => {
    test("only dasherizes keys nested in data and aria", () => {
      expect(transform('<%= tag.div(data_raw: "x", data: { menu_open: true }, aria: { described_by: "hint" }) %>')).toBe(
        '<div data_raw="x" data-menu-open="true" aria-described-by="hint"></div>'
      )
    })

    test("keeps underscores for a shorthand key", () => {
      expect(transform('<%= tag.div(data_id:) %>')).toBe('<div data_id="<%= data_id %>"></div>')
    })

    test("escapes quotes, ampersands and opening angle brackets", () => {
      expect(transform('<%= tag.div(title: "a & \\"b\\" <c>") %>')).toBe('<div title="a &amp; &quot;b&quot; &lt;c>"></div>')
    })

    test("escapes the static parts of an interpolated value", () => {
      expect(transform('<%= tag.div(title: "a & #{name} <") %>')).toBe('<div title="a &amp; <%= name %> &lt;"></div>')
    })

    test("escapes a static link_to url", () => {
      expect(transform('<%= link_to "Search", "/search?q=1&page=2" %>')).toBe('<a href="/search?q=1&amp;page=2">Search</a>')
    })

    test("keeps arrows in Stimulus actions readable", () => {
      expect(transform('<%= tag.div(data: { action: "click->menu#open" }) %>')).toBe('<div data-action="click->menu#open"></div>')
    })

    test("only escapes quotes when escaping is turned off", () => {
      expect(transform('<%= tag.div(title: "a &amp; \\"b\\"", escape: false) %>')).toBe('<div title="a &amp; &quot;b&quot;"></div>')
    })

    test.each([
      "escape: false",
      "escape: nil",
      "escape: (false)",
      "escape: ( nil )",
      ":escape => false",
      ":escape=>false",
      '"escape": false',
      "'escape': false",
    ])("turns escaping off for `%s`", (option) => {
      expect(transform(`<%= tag.div(title: "&amp;", ${option}) %>`)).toBe('<div title="&amp;"></div>')
    })

    test.each([
      "escape: true",
      ":escape => true",
      'escape: "yes"',
    ])("keeps escaping on for `%s`", (option) => {
      expect(transform(`<%= tag.div(title: "&amp;", ${option}) %>`)).toBe('<div title="&amp;amp;"></div>')
    })

    test("keeps a string-keyed escape attribute", () => {
      expect(transform('<%= tag.div(title: "&amp;", "escape" => false) %>')).toBe('<div title="&amp;amp;" escape="false"></div>')
      expect(transform('<%= content_tag(:div, "Menu", "escape" => "x") %>')).toBe('<div escape="x">Menu</div>')
      expect(transform('<div <%= tag.attributes("escape" => "x") %>></div>')).toBe('<div escape="x"></div>')
    })

    test("keeps escaping on when an attribute value contains an escape option", () => {
      expect(transform(`<%= tag.div(title: '"escape": false &copy;') %>`)).toBe('<div title="&quot;escape&quot;: false &amp;copy;"></div>')
    })

    test("keeps escaping on when the content contains an escape option", () => {
      expect(transform('<%= tag.div("escape: false", title: "&amp;") %>')).toBe('<div title="&amp;amp;">escape: false</div>')
    })

    test("keeps escaping on for an escape key nested in data", () => {
      expect(transform('<%= tag.div(title: "&amp;", data: { escape: false }) %>')).toBe('<div title="&amp;amp;" data-escape="false"></div>')
    })

    test("turns escaping off for turbo_frame_tag", () => {
      expect(transform('<%= turbo_frame_tag("menu", title: "&amp;", escape: false) do %>Menu<% end %>')).toBe('<turbo-frame title="&amp;" id="menu">Menu</turbo-frame>')
    })

    test("keeps escaping on for turbo_frame_tag with a nil escape option", () => {
      expect(transform('<%= turbo_frame_tag("menu", title: "&amp;", escape: nil) do %>Menu<% end %>')).toBe('<turbo-frame title="&amp;amp;" id="menu">Menu</turbo-frame>')
    })

    test.each([
      '<%= tag.div(title: "&amp;", escape: @escape) %>',
      '<%= tag.div("Menu", title: "&amp;", escape: escape?) %>',
      '<%= tag.div(title: "&amp;", **attributes) %>',
      '<%= tag.div(title: "&amp;", escape: true, **attributes) %>',
      '<%= tag.div(title: "a & #{name}", **attributes) do %>Menu<% end %>',
      '<%= turbo_frame_tag("menu", title: "&amp;", escape: @escape) do %>Menu<% end %>',
    ])("keeps the helper when a runtime escape option changes a static value in `%s`", (template) => {
      expect(transform(template)).toBe(template)
    })

    test("converts helpers around and inside a kept helper", () => {
      expect(transform('<%= tag.main do %><%= tag.div(title: "&amp;", **attributes) do %><%= tag.p("Menu") %><% end %><% end %>')).toBe(
        '<main><%= tag.div(title: "&amp;", **attributes) do %><p>Menu</p><% end %></main>'
      )
    })

    test("converts when a runtime escape option changes no static value", () => {
      expect(transform('<%= tag.div(title: "Menu", escape: @escape) %>')).toBe('<div title="Menu"></div>')
      expect(transform('<%= tag.div(title: "Menu", **attributes) %>')).toBe('<div title="Menu" <%= tag.attributes({**attributes}) %>></div>')
    })

    test("uses a literal escape option after a splat", () => {
      expect(transform('<%= tag.div(**attributes, title: "&amp;", escape: false) %>')).toBe('<%= tag.div(**attributes, title: "&amp;", escape: false) %>')
      expect(transform('<%= tag.div(**attributes, title: "&amp;", escape: true) %>')).toBe('<div <%= tag.attributes({**attributes}) %> title="&amp;amp;"></div>')
    })

    test("keeps escaping on for an attribute name ending in escape", () => {
      expect(transform('<%= tag.div(title: "&amp;", "no-escape": false) %>')).toBe('<div title="&amp;amp;" no-escape="false"></div>')
    })

    test("prints integers in decimal", () => {
      expect(transform('<%= tag.div(tabindex: -1, data: { limit: 1_000, mask: 0x1f }) %>')).toBe(
        '<div tabindex="-1" data-limit="1000" data-mask="31"></div>'
      )
      expect(transform('<%= tag.div(tabindex: -0) %>')).toBe('<div tabindex="0"></div>')
    })

    test("omits nil attributes", () => {
      expect(transform('<%= tag.div(id: "menu", title: nil, data: { controller: nil }) %>')).toBe('<div id="menu"></div>')
    })
  })

  describe("static text", () => {
    test.each([
      ['<%= tag.div "a<b" %>', "<div>a&lt;b</div>"],
      ['<%= tag.div("a &amp; b") %>', "<div>a &amp;amp; b</div>"],
      ['<%= tag.div { "a<b" } %>', "<div>a&lt;b</div>"],
      ['<%= content_tag(:div, "a<b") %>', "<div>a&lt;b</div>"],
      ['<%= link_to "Terms & Conditions", "/terms" %>', '<a href="/terms">Terms &amp; Conditions</a>'],
      ['<%= link_to nil, "/search?a=1&b=2" %>', '<a href="/search?a=1&amp;b=2">/search?a=1&amp;b=2</a>'],
    ])("escapes the text of `%s`", (template, expected) => {
      expect(transform(template)).toBe(expected)
    })

    test("keeps quotes and closing angle brackets readable", () => {
      expect(transform(`<%= tag.p("It's > \\"that\\"") %>`)).toBe(`<p>It's > "that"</p>`)
    })

    test.each(["script", "style"])("escapes every special character inside %s", (tagName) => {
      expect(transform(`<%= content_tag(:${tagName}, "a > 'b' && c < \\"d\\"") %>`)).toBe(
        `<${tagName}>a &gt; &#39;b&#39; &amp;&amp; c &lt; &quot;d&quot;</${tagName}>`
      )
    })

    test("keeps the content of a block", () => {
      const input = dedent`
        <%= tag.div do %>
          a &copy; b <%= tag.b "<" %>
        <% end %>
      `

      const expected = dedent`
        <div>
          a &copy; b <b>&lt;</b>
        </div>
      `

      expect(transform(input)).toBe(expected)
    })

    test("keeps the text of javascript_tag", () => {
      expect(transform('<%= javascript_tag "a < b && c" %>')).toBe("<script>\n//<![CDATA[\na < b && c\n//]]>\n</script>")
    })

    test("keeps the text when escaping is turned off", () => {
      expect(transform('<%= tag.span("&times;", escape: false) %>')).toBe("<span>&times;</span>")
      expect(transform('<%= content_tag(:span, "&times;", { class: "close" }, false) %>')).toBe('<span class="close">&times;</span>')
    })

    test.each([
      '<%= tag.div("a<b", escape: @escape) %>',
      '<%= tag.div("a<b", **attributes) %>',
      '<%= content_tag(:div, "a<b", { title: "a" }, @escape) %>',
    ])("keeps the helper when a runtime escape option changes the text in `%s`", (template) => {
      expect(transform(template)).toBe(template)
    })
  })

  describe("content_tag options", () => {
    test.each([
      ['<%= content_tag(:div, "x", { title: "&copy;" }, false) %>', '<div title="&copy;">x</div>'],
      ['<%= content_tag(:div, "x", { title: "&copy;" }, nil) %>', '<div title="&copy;">x</div>'],
      ['<%= content_tag(:div, "x", { title: "&copy;" }, true) %>', '<div title="&amp;copy;">x</div>'],
      ['<%= content_tag(:div, nil, { title: "&copy;" }, false) do %>x<% end %>', '<div title="&copy;">x</div>'],
      ['<%= content_tag(:div, { title: "a" }, { title: "b" }, false) do %>x<% end %>', '<div title="a">x</div>'],
      ['<%= content_tag(:div, { title: "a" }, nil, true) { "x" } %>', '<div title="a">x</div>'],
      ['<%= content_tag(:div, "x", nil, false) %>', "<div>x</div>"],
    ])("reads the options before a positional escape argument in `%s`", (template, expected) => {
      expect(transform(template)).toBe(expected)
    })

    test.each([
      ['<%= content_tag(:div, "x", attributes) %>', "<div <%= tag.attributes({**(attributes || {})}) %>>x</div>"],
      ['<%= content_tag(:div, "x", attributes, true) %>', "<div <%= tag.attributes({**(attributes || {})}) %>>x</div>"],
      ["<%= content_tag(:div, attributes) do %>x<% end %>", "<div <%= tag.attributes({**(attributes || {})}) %>>x</div>"],
      ['<%= content_tag(:div, "x", active ? nil : attributes) %>', "<div <%= tag.attributes({**((active ? nil : attributes) || {})}) %>>x</div>"],
    ])("keeps options built at render time in `%s`", (template, expected) => {
      expect(transform(template)).toBe(expected)
    })
  })

  describe("escape as an attribute", () => {
    test.each([
      ['<%= content_tag(:div, "x", title: "&copy;", escape: false) %>', '<div title="&amp;copy;" escape="false">x</div>'],
      ['<%= link_to("x", "/a", title: "&copy;", escape: false) %>', '<a title="&amp;copy;" escape="false" href="/a">x</a>'],
      ['<%= link_to("x", "/a", escape: nil) %>', '<a href="/a">x</a>'],
      ['<p <%= tag.attributes(title: "&copy;", escape: false) %>></p>', '<p title="&amp;copy;" escape="false"></p>'],
    ])("renders the escape attribute of `%s`", (template, expected) => {
      expect(transform(template)).toBe(expected)
    })
  })

  describe("runtime values without escaping", () => {
    test.each([
      "<%= tag.div(title: @title, escape: false) %>",
      '<%= tag.div(title: "#{@title}", escape: false) %>',
      "<%= tag.div(@content, escape: false) %>",
      "<%= tag.div(title: @title, escape: @escape) %>",
      '<%= content_tag(:script, data.to_json, { type: "application/json" }, false) %>',
      '<%= content_tag(:div, "x", attributes, false) %>',
      '<%= content_tag(:div, "x", attributes, @escape) %>',
      '<%= content_tag(:div, "x", { **attributes }, @escape) %>',
    ])("keeps the helper in `%s`", (template) => {
      expect(transform(template)).toBe(template)
    })

    test.each([
      '<%= tag.div("x", title: "<% y", escape: false) %>',
      '<%= tag.div("<% x", escape: false) %>',
      '<%= content_tag(:div, "x", { title: "<% y" }, false) %>',
      '<%= content_tag(:div, "<% x", {}, false) %>',
    ])("keeps the helper when the output of `%s` contains an ERB opening", (template) => {
      expect(transform(template)).toBe(template)
    })

    test("converts runtime values next to a splat", () => {
      expect(transform("<%= tag.div(@content, title: @title, **attributes) %>")).toBe(
        '<div title="<%= @title %>" <%= tag.attributes({**attributes}) %>><%= @content %></div>'
      )
    })

    test("converts a runtime block body when escaping is turned off", () => {
      expect(transform('<%= tag.div(title: "a", escape: false) do %><%= @content %><% end %>')).toBe('<div title="a"><%= @content %></div>')
    })
  })

  describe("tag.attributes", () => {
    test("tag.attributes extracts attributes into parent element", () => {
      expect(transform('<input <%= tag.attributes(type: :text, aria: { label: "Search" }) %>>')).toBe(
        '<input type="text" aria-label="Search">'
      )
    })

    test("tag.attributes with attributes after", () => {
      expect(transform('<button <%= tag.attributes(id: "cta", aria: { expanded: false }) %> class="primary">Click</button>')).toBe(
        '<button id="cta" aria-expanded="false" class="primary">Click</button>'
      )
    })

    test("tag.attributes with attributes before", () => {
      expect(transform('<button class="primary" <%= tag.attributes(id: "cta") %>>Click</button>')).toBe(
        '<button class="primary" id="cta">Click</button>'
      )
    })

    test("tag.attributes with a dynamic boolean attribute", () => {
      expect(transform('<option <%= tag.attributes(selected: option == current) %>>One</option>')).toBe(
        '<option <% if (option == current) %>selected<% end %>>One</option>'
      )
    })

    test("tag.attributes with data hash", () => {
      expect(transform('<div <%= tag.attributes(data: { controller: "hello" }) %>></div>')).toBe(
        '<div data-controller="hello"></div>'
      )
    })

    test("tag.attributes escapes its values and keeps handwritten ones", () => {
      expect(transform('<div title="a &amp; b" <%= tag.attributes(id: "c & d") %>></div>')).toBe('<div title="a &amp; b" id="c &amp; d"></div>')
    })

    test("tag.attributes omits nil attributes", () => {
      expect(transform('<div <%= tag.attributes(title: nil) %>></div>')).toBe('<div></div>')
      expect(transform('<div <%= tag.attributes(title: nil, id: "a") %> class="b"></div>')).toBe('<div id="a" class="b"></div>')
      expect(transform('<div <%= tag.attributes(id: "a", title: nil) %> class="b"></div>')).toBe('<div id="a" class="b"></div>')
    })
  })

  describe("splat and block arguments", () => {
    test.each([
      "<%= link_to(*args) %>",
      '<%= link_to("Home", "/", *rest) %>',
      '<%= link_to("/", options, &block) %>',
      "<%= link_to(*args) do %>Home<% end %>",
      '<%= content_tag(:div, *rest, class: "card") %>',
      "<%= content_tag(*args) do %>Content<% end %>",
      '<%= tag.div(class: "card", &block) %>',
      '<%= turbo_frame_tag("tray", *rest) %>',
      '<%= image_tag("logo.png", *rest) %>',
      '<%= javascript_include_tag("application", *rest) %>',
      '<%= stylesheet_link_tag("application", *rest) %>',
    ])("keeps `%s`", (template) => {
      expect(transform(template)).toBe(template)
    })
  })

  describe("non-ActionView elements", () => {
    test("regular HTML elements are not modified", () => {
      expect(transform('<div class="content">Hello</div>')).toBe(
        '<div class="content">Hello</div>'
      )
    })

    test("regular ERB expressions are not modified", () => {
      expect(transform("<%= some_method %>")).toBe(
        "<%= some_method %>"
      )
    })
  })
})
