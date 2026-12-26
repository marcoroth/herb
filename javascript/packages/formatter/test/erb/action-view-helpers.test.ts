import { describe, test, expect, beforeAll } from "vitest"
import { Herb } from "@herb-tools/node-wasm"
import { ActionViewTagHelperToHTMLRewriter } from "@herb-tools/rewriter"
import { Formatter } from "../../src"

import dedent from "dedent"

let formatter: Formatter

describe("@herb-tools/formatter - ActionView Helpers", () => {
  beforeAll(async () => {
    await Herb.load()

    formatter = new Formatter(Herb, {
      indentWidth: 2,
      maxLineLength: 80,
    }, {
      action_view_helpers: true,
    })
  })

  test.each(["pre", "textarea", "script"])("content_tag :%s keeps its body as written", (tagName) => {
    const block = `<%= content_tag :${tagName} do %>  a\n   b<% end %>`

    expect(formatter.format(block)).toEqual(block)
  })

  test("content_tag :pre between inline elements keeps its body as written", () => {
    const source = "<p><b>a</b><%= content_tag :pre do %>  a\n   b<% end %><b>b</b></p>"
    const formatted = "<p>\n  <b>a</b>\n\n  <%= content_tag :pre do %>  a\n   b<% end %>\n\n  <b>b</b>\n</p>"

    expect(formatter.format(source)).toEqual(formatted)
    expect(formatter.format(formatted)).toEqual(formatted)
  })

  test("content_tag :pre with its closing tag on its own line is unchanged", () => {
    const source = "<div>\n  <%= content_tag :pre do %>\n    a\n  <% end %>\n</div>"

    expect(formatter.format(source)).toEqual(source)
  })

  test("tag.div with multiline data hash preserves original source", () => {
    const source = dedent`
      <%= tag.div(
        data: {
          controller: "hello",
          action: "click->hello#greet"
        }
      ) do %>
        <div>Hello</div>
      <% end %>
    `
    const result = formatter.format(source)
    expect(result).toEqual(source)
  })

  test("tag.div with simple attributes preserves original source", () => {
    const source = dedent`
      <%= tag.div class: "content" do %>
        Content
      <% end %>
    `
    const result = formatter.format(source)
    expect(result).toEqual(source)
  })

  test("tag.div without block preserves original source", () => {
    const source = `<%= tag.div class: "content" %>`
    const result = formatter.format(source)
    expect(result).toEqual(source)
  })

  test("renders a marked body when a rewriter synthesizes the HTML tags", () => {
    const directive = "<%# herb:formatter ignore:content %>"
    const source = `<%= tag.div do %>${directive}\nA\nB\n<% end %>`
    const result = formatter.format(source, { preRewriters: [new ActionViewTagHelperToHTMLRewriter()] })

    expect(result).toMatch(/^<div>\s*<%# herb:formatter ignore:content %>\s*A\s+B\s*<\/div>$/)
  })

  test("content_tag with attributes preserves original source", () => {
    const source = dedent`
      <%= content_tag :div, class: "content" do %>
        Content
      <% end %>
    `
    const result = formatter.format(source)
    expect(result).toEqual(source)
  })

  test("tag.div with data and aria splats preserves original source", () => {
    const source = dedent`
      <%= tag.div(
        data: { controller: "hello", **data_attrs },
        aria: { label: "greeting", **aria_attrs }
      ) do %>
        <div>Hello</div>
      <% end %>
    `
    const result = formatter.format(source)
    expect(result).toEqual(source)
  })

  test.each([
    ["glued on one line", `<p><b>x</b><%= tag.span(class: "badge") %><b>y</b></p>`, `<p><b>x</b><%= tag.span(class: "badge") %><b>y</b></p>`],
    [
      "glued on a broken line",
      `<div class="${"a".repeat(70)}"><b>x</b><%= tag.span(class: "badge") %><b>y</b> words words words words words words</div>`,
      dedent`
        <div class="${"a".repeat(70)}">
          <b>x</b><%= tag.span(class: "badge") %><b>y</b>
          words words words words words words
        </div>
      `,
    ],
    [
      "glued with the end of its block on a broken line",
      `<div class="${"a".repeat(70)}"><b>x</b><%= tag.span do %><% end %><b>y</b> words words words words words words</div>`,
      dedent`
        <div class="${"a".repeat(70)}">
          <b>x</b><%= tag.span do %><% end %><b>y</b>
          words words words words words words
        </div>
      `,
    ],
    [
      "glued with the end of its block and attributes on a broken line",
      `<div class="${"a".repeat(70)}"><b>x</b><%= tag.span(class: "badge") do %><% end %><b>y</b> words words words words</div>`,
      dedent`
        <div class="${"a".repeat(70)}">
          <b>x</b><%= tag.span(class: "badge") do %><% end %><b>y</b>
          words words words words
        </div>
      `,
    ],
    [
      "on its own line when the call spans several lines",
      `<div class="${"a".repeat(70)}"><b>x</b><%= tag.span(\n  class: "badge"\n) %><b>y</b> words</div>`,
      `<div class="${"a".repeat(70)}">\n  <b>x</b>\n  <%= tag.span(\n  class: "badge"\n) %>\n  <b>y</b> words\n</div>`,
    ],
  ])("keeps an empty helper element in a run of inline elements %s", (_name, source, expected) => {
    const result = formatter.format(source)

    expect(result).toEqual(expected)
    expect(formatter.format(result)).toEqual(expected)
  })

  test.each([
    [
      "with an empty content argument in a run on a broken line",
      `<div class="${"a".repeat(70)}"><b>x</b><%= content_tag(:span, "", class: "badge") %><b>y</b> words words words</div>`,
      dedent`
        <div class="${"a".repeat(70)}">
          <b>x</b><%= content_tag(:span, "", class: "badge") %><b>y</b>
          words words words
        </div>
      `,
    ],
    [
      "with a content argument in a run",
      `<div><b>x</b><%= content_tag(:span, "hi", class: "badge") %><b>y</b> words</div>`,
      `<div><b>x</b><%= content_tag(:span, "hi", class: "badge") %><b>y</b> words</div>`,
    ],
    [
      "as the only child of an inline element",
      `<span><%= content_tag :b, "x" %></span>`,
      `<span><%= content_tag :b, "x" %></span>`,
    ],
    [
      "between words",
      `<p>Hello <%= content_tag(:strong, "world") %> and <%= tag.em("x") %> more</p>`,
      `<p>Hello <%= content_tag(:strong, "world") %> and <%= tag.em("x") %> more</p>`,
    ],
    [
      "in wrapped text",
      `<p>Hello <%= link_to "Home", root_path, class: "nav" %> and words words words words words words words words words words words words</p>`,
      dedent`
        <p>
          Hello <%= link_to "Home", root_path, class: "nav" %> and words words words
          words words words words words words words words words
        </p>
      `,
    ],
    [
      "spanning several lines in a run",
      `<div class="${"a".repeat(70)}"><b>x</b><%= content_tag(:span,\n  "", class: "badge") %><b>y</b> words words words</div>`,
      `<div class="${"a".repeat(70)}">\n  <b>x</b>\n  <%= content_tag(:span,\n  "", class: "badge") %>\n  <b>y</b> words words words\n</div>`,
    ],
  ])("keeps a helper call without a block %s", (_name, source, expected) => {
    const result = formatter.format(source)

    expect(result).toEqual(expected)
    expect(formatter.format(result)).toEqual(expected)
  })

  test.each([
    [
      "in a run on a broken line",
      `<div class="${"a".repeat(70)}"><b>x</b><%= content_tag :i do %>x<% end %><b>y</b> words words</div>`,
      dedent`
        <div class="${"a".repeat(70)}">
          <b>x</b><%= content_tag :i do %>x<% end %><b>y</b>
          words words
        </div>
      `,
    ],
    [
      "with a block element body in a run",
      `<div class="${"a".repeat(70)}"><b>x</b><%= content_tag :i do %>\n  <div>x</div>\n<% end %><b>y</b> words</div>`,
      dedent`
        <div class="${"a".repeat(70)}">
          <b>x</b>
          <%= content_tag :i do %>
            <div>x</div>
          <% end %>
          <b>y</b> words
        </div>
      `,
    ],
  ])("keeps a helper call with a block %s", (_name, source, expected) => {
    const result = formatter.format(source)

    expect(result).toEqual(expected)
    expect(formatter.format(result)).toEqual(expected)
  })
})
