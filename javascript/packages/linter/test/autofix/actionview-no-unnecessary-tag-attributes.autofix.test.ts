import dedent from "dedent"
import { describe, test, expect, beforeAll } from "vitest"
import { Herb } from "@herb-tools/node-wasm"
import { Linter } from "../../src/linter.js"
import { fixabilityFor } from "../../src/fixability.js"
import { ActionViewNoUnnecessaryTagAttributesRule } from "../../src/rules/actionview-no-unnecessary-tag-attributes.js"

describe("actionview-no-unnecessary-tag-attributes autofix", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  test("converts void element with tag.attributes to tag helper", () => {
    const input = `<input <%= tag.attributes(type: :text, aria: { label: "Search" }) %>>`
    const expected = `<%= tag.input(type: :text, aria: { label: "Search" }) %>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("converts img with tag.attributes to tag helper", () => {
    const input = `<img <%= tag.attributes(src: image_path("logo.png"), alt: "Logo") %>>`
    const expected = `<%= tag.img(src: image_path("logo.png"), alt: "Logo") %>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("converts non-void element with tag.attributes to tag helper with do/end", () => {
    const input = dedent`
      <div <%= tag.attributes(id: "container", class: "wrapper") %>>
        Content
      </div>
    `

    const expected = dedent`
      <%= tag.div(id: "container", class: "wrapper") do %>
        Content
      <% end %>
    `

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("converts non-void element with no content to tag helper", () => {
    const input = `<div <%= tag.attributes(id: "container", class: "wrapper") %>></div>`
    const expected = `<%= tag.div(id: "container", class: "wrapper") %>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("converts non-void element with whitespace-only content to tag helper with do/end", () => {
    const input = `<div <%= tag.attributes(id: "container", class: "wrapper") %>>   </div>`
    const expected = `<%= tag.div(id: "container", class: "wrapper") do %>   <% end %>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("converts void element with single attribute to tag helper", () => {
    const input = `<br <%= tag.attributes(class: "spacer") %>>`
    const expected = `<%= tag.br(class: "spacer") %>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("does not autofix when dynamic tag.attributes is mixed with HTML attributes", () => {
    const input = `<button class="primary" <%= tag.attributes(id: @id) %>>Click</button>`
    const expected = `<button class="primary" <%= tag.attributes(id: @id) %>>Click</button>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(0)
    expect(linter.lint(result.source, { framework: "actionview" }).offenses).toHaveLength(0)
  })

  test("inlines static tag.attributes after an HTML attribute", () => {
    const input = `<a href="/pricing" <%= tag.attributes "aria-label": "Learn more about pricing" %>>Learn more</a>`
    const expected = `<a href="/pricing" aria-label="Learn more about pricing">Learn more</a>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
    expect(linter.lint(result.source, { framework: "actionview" }).offenses).toHaveLength(0)
  })

  test("inlines static tag.attributes before an HTML attribute", () => {
    const input = `<button <%= tag.attributes(id: "cta", aria: { expanded: false }) %> class="primary">Click</button>`
    const expected = `<button id="cta" aria-expanded="false" class="primary">Click</button>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
    expect(linter.lint(result.source, { framework: "actionview" }).offenses).toHaveLength(0)
  })

  test("escapes inlined values", () => {
    const input = `<a href="/" <%= tag.attributes(title: "Don't 'mix' <b> & <i>") %>>Home</a>`
    const expected = `<a href="/" title="Don't 'mix' &lt;b> &amp; &lt;i>">Home</a>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
    expect(linter.lint(result.source, { framework: "actionview" }).offenses).toHaveLength(0)
  })

  test("inlines boolean attributes without a value", () => {
    const input = `<input type="text" <%= tag.attributes(required: true, disabled: false) %>/>`
    const expected = `<input type="text" required/>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
    expect(linter.lint(result.source, { framework: "actionview" }).offenses).toHaveLength(0)
  })

  test("removes static tag.attributes that renders nothing", () => {
    const input = `<input type="text" <%= tag.attributes(disabled: false) %> name="query">`
    const expected = `<input type="text" name="query">`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
    expect(linter.lint(result.source, { framework: "actionview" }).offenses).toHaveLength(0)
  })

  test("keeps line breaks around inlined attributes", () => {
    const input = dedent`
      <a
        href="/"
        <%= tag.attributes(id: "home") %>
        title="Home"
      >Home</a>
    `

    const expected = dedent`
      <a
        href="/"
        id="home"
        title="Home"
      >Home</a>
    `

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
    expect(linter.lint(result.source, { framework: "actionview" }).offenses).toHaveLength(0)
  })

  test("does not merge an inlined boolean attribute with the following attribute", () => {
    const input = `<input type="text" <% if required? %><%= tag.attributes(required: true) %><% end %>name="query">`
    const expected = `<input type="text" <% if required? %>required="required"<% end %>name="query">`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
    expect(linter.lint(result.source, { framework: "actionview" }).offenses).toHaveLength(0)
  })

  test("inlines every static tag.attributes inside control flow", () => {
    const input = `<a href="/" <% if active? %><%= tag.attributes("aria-current": "page") %><% else %><%= tag.attributes(tabindex: 0) %><% end %>>Home</a>`
    const expected = `<a href="/" <% if active? %>aria-current="page"<% else %>tabindex="0"<% end %>>Home</a>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(2)
    expect(result.unfixed).toHaveLength(0)
    expect(linter.lint(result.source, { framework: "actionview" }).offenses).toHaveLength(0)
  })

  test("converts tag.attributes without parentheses", () => {
    const input = `<input <%= tag.attributes type: :text, id: @id %>>`
    const expected = `<%= tag.input(type: :text, id: @id) %>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("converts tag.attributes with a hash literal", () => {
    const input = `<div <%= tag.attributes({ id: @id, "title" => "Menu" }) %>>Menu</div>`
    const expected = `<%= tag.div(id: @id, "title" => "Menu") do %>Menu<% end %>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("converts tag.attributes spanning multiple lines", () => {
    const input = dedent`
      <div <%= tag.attributes(
        id: @id,
        title: "Zürich"
      ) %>>Menu</div>
    `

    const expected = dedent`
      <%= tag.div(
        id: @id,
        title: "Zürich"
      ) do %>Menu<% end %>
    `

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("converts nested elements inside control flow", () => {
    const input = `<% if show? %><p <%= tag.attributes id: @id %>><b <%= tag.attributes(id: @name) %>>Menu</b></p><% end %>`
    const expected = `<% if show? %><%= tag.p(id: @id) do %><%= tag.b(id: @name) do %>Menu<% end %><% end %><% end %>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(2)
    expect(result.unfixed).toHaveLength(0)
  })

  test("converts custom elements to underscored tag helpers", () => {
    const input = `<turbo-frame <%= tag.attributes(id: @id) %>>Menu</turbo-frame>`
    const expected = `<%= tag.turbo_frame(id: @id) do %>Menu<% end %>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("does not convert a variable without unsafe fixes", () => {
    const input = `<div <%= tag.attributes(@options) %>>Menu</div>`
    const expected = `<div <%= tag.attributes(@options) %>>Menu</div>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("splats a variable with unsafe fixes", () => {
    const input = `<div <%= tag.attributes(@options) %>>Menu</div>`
    const expected = `<%= tag.div(**@options) do %>Menu<% end %>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" }, undefined, { includeUnsafe: true })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("does not convert a method call without unsafe fixes", () => {
    const input = `<div <%= tag.attributes(menu.options(:main)) %>>Menu</div>`
    const expected = `<div <%= tag.attributes(menu.options(:main)) %>>Menu</div>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("splats a method call with unsafe fixes", () => {
    const input = `<div <%= tag.attributes(menu.options(:main)) %>>Menu</div>`
    const expected = `<%= tag.div(**menu.options(:main)) do %>Menu<% end %>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" }, undefined, { includeUnsafe: true })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("does not convert an expression without unsafe fixes", () => {
    const input = `<div <%= tag.attributes(active? ? one : two) %>>Menu</div>`
    const expected = `<div <%= tag.attributes(active? ? one : two) %>>Menu</div>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("splats an expression with unsafe fixes", () => {
    const input = `<div <%= tag.attributes(active? ? one : two) %>>Menu</div>`
    const expected = `<%= tag.div(**(active? ? one : two)) do %>Menu<% end %>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" }, undefined, { includeUnsafe: true })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("does not convert tag.attributes followed by another expression", () => {
    const input = `<br <%= tag.attributes(id: @id); other(1) %>>`
    const expected = `<br <%= tag.attributes(id: @id); other(1) %>>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("does not convert camel-cased SVG elements", () => {
    const input = `<svg><linearGradient <%= tag.attributes(id: @id) %>></linearGradient></svg>`
    const expected = `<svg><linearGradient <%= tag.attributes(id: @id) %>></linearGradient></svg>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("does not convert multiple tag.attributes calls", () => {
    const input = `<br <%= tag.attributes(id: @id) %> <%= tag.attributes(title: @title) %>>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("does not merge multiple tag.attributes calls next to HTML attributes", () => {
    const input = `<div class="menu" <%= tag.attributes(id: @id) %> <%= tag.attributes(title: @title) %>>Menu</div>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("keeps a trailing comment in a multi-line hash literal", () => {
    const input = dedent`
      <div <%= tag.attributes({
        id: @id # note
      }) %>>Menu</div>
    `

    const expected = dedent`
      <%= tag.div(
        id: @id # note
      ) do %>Menu<% end %>
    `

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("does not convert tag.attributes with an escape key", () => {
    const input = `<div <%= tag.attributes(escape: false, title: "&copy;") %>></div>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("does not convert a hash literal with an escape key", () => {
    const input = `<div <%= tag.attributes({ "escape" => false }) %>></div>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("does not convert attributes called on another tag object", () => {
    const input = `<div <%= user.tag.attributes(id: @id) %>>Menu</div>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(0)
  })

  test("does not merge an inlined boolean attribute with a sibling in the same branch", () => {
    const input = `<input type="text" <% if enabled? %><%= tag.attributes(required: true) %><%= tag.attributes(name: @name) %><% end %>>`
    const expected = `<input type="text" <% if enabled? %>required="required"<%= tag.attributes(name: @name) %><% end %>>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("inlines a boolean attribute without a value at the end of a branch", () => {
    const input = `<input type="text" <% if enabled? %><%= tag.attributes(required: true) %><% else %><%= tag.attributes(disabled: true) %><% end %>>`
    const expected = `<input type="text" <% if enabled? %>required<% else %>disabled<% end %>>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(2)
    expect(result.unfixed).toHaveLength(0)
  })

  test("does not inline tag.attributes with repeated keys", () => {
    const input = `<input type="text" <%= tag.attributes(disabled: true, disabled: false) %>>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(0)
  })

  test("does not inline tag.attributes with repeated nested keys", () => {
    const input = `<div class="menu" <%= tag.attributes(data: { index: 1, index: nil }) %>>Menu</div>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(0)
  })

  test("converts a textarea with text", () => {
    const input = `<textarea <%= tag.attributes(id: @id) %>>Hello</textarea>`
    const expected = `<%= tag.textarea(id: @id) do %>Hello<% end %>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("does not convert a textarea starting with a newline", () => {
    const input = dedent`
      <textarea <%= tag.attributes(id: @id) %>>
      Hello</textarea>
    `

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("does not convert a textarea starting with ERB output", () => {
    const input = `<textarea <%= tag.attributes(id: @id) %>><%= @content %></textarea>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("does not convert a splat without unsafe fixes", () => {
    const input = `<div <%= tag.attributes(class: "menu", **@options) %>>Menu</div>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("converts a splat with unsafe fixes", () => {
    const input = `<div <%= tag.attributes(class: "menu", **@options) %>>Menu</div>`
    const expected = `<%= tag.div(class: "menu", **@options) do %>Menu<% end %>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" }, undefined, { includeUnsafe: true })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("does not convert a splat in a hash literal without unsafe fixes", () => {
    const input = `<div <%= tag.attributes({ **@options }) %>>Menu</div>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("converts a splat in a hash literal with unsafe fixes", () => {
    const input = `<div <%= tag.attributes({ **@options }) %>>Menu</div>`
    const expected = `<%= tag.div(**@options) do %>Menu<% end %>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" }, undefined, { includeUnsafe: true })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("does not convert a dynamic key without unsafe fixes", () => {
    const input = `<div <%= tag.attributes(@name => "menu") %>>Menu</div>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("converts a dynamic key with unsafe fixes", () => {
    const input = `<div <%= tag.attributes(@name => "menu") %>>Menu</div>`
    const expected = `<%= tag.div(@name => "menu") do %>Menu<% end %>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" }, undefined, { includeUnsafe: true })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("does not convert a splat next to an escape key with unsafe fixes", () => {
    const input = `<div <%= tag.attributes(escape: false, **@options) %>>Menu</div>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" }, undefined, { includeUnsafe: true })

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("does not convert an element named attributes", () => {
    const input = `<attributes <%= tag.attributes(id: @id) %>>Menu</attributes>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("keeps the space before a removed tag.attributes followed by another one", () => {
    const input = `<input type=text <%= tag.attributes(disabled: false) %><%= tag.attributes(id: "query") %>>`
    const expected = `<input type=text id="query">`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(2)
    expect(result.unfixed).toHaveLength(0)
  })

  test("keeps the space before a removed tag.attributes at the end of a branch", () => {
    const input = `<input <% if active? %>type=text <%= tag.attributes(disabled: false) %><% end %>id="query">`
    const expected = `<input <% if active? %>type=text <% end %>id="query">`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("only marks offenses with a fix as correctable", () => {
    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])

    const fixability = (source: string) => {
      const [offense] = linter.lint(source, { framework: "actionview" }).offenses

      return fixabilityFor(offense, ActionViewNoUnnecessaryTagAttributesRule)
    }

    expect(fixability(`<a href="/" <%= tag.attributes(id: "home") %>>Home</a>`)).toEqual({ autocorrectable: true, unsafeAutocorrectable: false })
    expect(fixability(`<div <%= tag.attributes(id: @id) %>>Menu</div>`)).toEqual({ autocorrectable: true, unsafeAutocorrectable: false })
    expect(fixability(`<div <%= tag.attributes(@options) %>>Menu</div>`)).toEqual({ autocorrectable: false, unsafeAutocorrectable: true })
    expect(fixability(`<div class="menu" <%= tag.attributes(id: @id) %> <%= tag.attributes(title: @title) %>>Menu</div>`)).toEqual({ autocorrectable: false, unsafeAutocorrectable: false })
    expect(fixability(`<br <%= tag.attributes(id: @id) %> <%= tag.attributes(title: @title) %>>`)).toEqual({ autocorrectable: false, unsafeAutocorrectable: false })
  })

  test("keeps an explicit self receiver", () => {
    const input = `<% tag = nil %><div <%= self.tag.attributes(id: @id) %>>Menu</div>`
    const expected = `<% tag = nil %><%= self.tag.div(id: @id) do %>Menu<% end %>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("keeps the parentheses of a tag call", () => {
    const input = `<% tag = nil %><div <%= tag().attributes(id: @id) %>></div>`
    const expected = `<% tag = nil %><%= tag().div(id: @id) %>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("does not convert elements named like an inherited method", () => {
    const input = `<display <%= tag.attributes(id: @id) %>>Menu</display>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("does not convert hyphenated elements named like an inherited method", () => {
    const input = `<instance-variables <%= tag.attributes(id: @id) %>>Menu</instance-variables>`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("keeps the whitespace before a removed call at the end of a block", () => {
    const input = `<input <% [1, 2].each do |index| %>data-a=<%= index %> <%= tag.attributes(disabled: false) %><% end %> name="query">`
    const expected = `<input <% [1, 2].each do |index| %>data-a=<%= index %> <% end %> name="query">`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("keeps the whitespace before a removed call at the end of a while loop", () => {
    const input = `<input <% while more? %>data-a=<%= index %> <%= tag.attributes(disabled: false) %><% end %> name="query">`
    const expected = `<input <% while more? %>data-a=<%= index %> <% end %> name="query">`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("keeps the whitespace before a removed call at the end of a branch in a block", () => {
    const input = `<input <% [1, 2].each do |index| %>data-a=<%= index %> <% if more? %>data-b=1 <%= tag.attributes(disabled: false) %><% end %><% end %> name="query">`
    const expected = `<input <% [1, 2].each do |index| %>data-a=<%= index %> <% if more? %>data-b=1 <% end %><% end %> name="query">`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("does not merge an inlined boolean attribute with the next iteration of a block", () => {
    const input = `<input <% [1, 2].each do |index| %><%= tag.attributes(disabled: true) %><% end %> name="query">`
    const expected = `<input <% [1, 2].each do |index| %>disabled="disabled"<% end %> name="query">`

    const linter = new Linter(Herb, [ActionViewNoUnnecessaryTagAttributesRule])
    const result = linter.autofix(input, { framework: "actionview" })

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })
})
