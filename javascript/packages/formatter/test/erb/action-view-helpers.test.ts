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

  test("keeps the helper call of an empty helper element in a run of inline elements", () => {
    const source = `<div class="${"a".repeat(70)}"><b>x</b><%= tag.span(class: "badge") %><b>y</b> words words words words words words</div>`
    const result = formatter.format(source)

    expect(result).toEqual(dedent`
      <div class="${"a".repeat(70)}">
        <b>x</b>
        <%= tag.span(class: "badge") %>
        <b>y</b> words words words words words words
      </div>
    `)
  })
})
