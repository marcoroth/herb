import dedent from "dedent"
import { describe, test, expect, beforeAll } from "vitest"

import { Herb } from "@herb-tools/node-wasm"
import { Linter } from "../../src/linter.js"
import { HerbDirectiveSyntaxRule } from "../../src/rules/herb-directive-syntax.js"

describe("herb-directive-syntax autofix", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  const autofix = (input: string, includeUnsafe = false) => {
    const linter = new Linter(Herb, [HerbDirectiveSyntaxRule])

    return linter.autofix(input, { fileName: "test.html.erb" }, undefined, { includeUnsafe })
  }

  const expectFix = (input: string, expected: string, count = 1) => {
    const result = autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(count)
    expect(result.unfixed).toHaveLength(0)
  }

  test("adds missing spaces", () => {
    expectFix(`<%#herb:slots client%>`, `<%# herb:slots client %>`)
  })

  test("collapses extra spaces and keeps the arguments as written", () => {
    expectFix(`<%#  herb:key   [item.id,  item.kind]  %>`, `<%# herb:key [item.id,  item.kind] %>`)
  })

  test("fixes a directive without arguments", () => {
    expectFix(`<%# herb:slots   %>`, `<%# herb:slots %>`)
  })

  test("joins a directive on several lines", () => {
    expectFix(`<%#\n  herb:disable\n  html-tag-name-lowercase\n%>`, `<%# herb:disable html-tag-name-lowercase %>`)
  })

  test("removes an opening trim marker", () => {
    expectFix(`<%#- herb:slots client %>`, `<%# herb:slots client %>`)
  })

  test("fixes several directives in nested positions", () => {
    expectFix(dedent`
      <%#herb:slots client %>
      <% @items.each do |item| %>
        <%# herb:key  item.id %>
        <td><%= item.name %><%#herb:debug disable%></td>
      <% end %>
    `, dedent`
      <%# herb:slots client %>
      <% @items.each do |item| %>
        <%# herb:key item.id %>
        <td><%= item.name %><%# herb:debug disable %></td>
      <% end %>
    `, 3)
  })

  test("only removes a closing trim marker with --fix-unsafely", () => {
    const input = `<%= @name %><%# herb:debug disable -%>\n<p>Text</p>`

    expect(autofix(input).source).toBe(input)
    expect(autofix(input, true).source).toBe(`<%= @name %><%# herb:debug disable %>\n<p>Text</p>`)
  })

  test("only fixes herb:linter ignore with --fix-unsafely, because the fix turns off linting for the file", () => {
    const input = `<%# herb:linter  ignore %>\n<DIV></DIV>`

    expect(autofix(input).source).toBe(input)
    expect(autofix(input, true).source).toBe(`<%# herb:linter ignore %>\n<DIV></DIV>`)
  })

  test("does not change a canonical directive", () => {
    const result = autofix(`<%# herb:slots client %>`)

    expect(result.source).toBe(`<%# herb:slots client %>`)
    expect(result.fixed).toHaveLength(0)
  })
})
