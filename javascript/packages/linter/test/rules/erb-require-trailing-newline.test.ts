import dedent from "dedent"

import { describe, test } from "vitest"

import { ERBRequireTrailingNewlineRule } from "../../src/rules/erb-require-trailing-newline.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ERBRequireTrailingNewlineRule)

describe("ERBRequireTrailingNewlineRule", () => {
  test("should not report errors for files ending with a trailing newline", () => {
    const html = dedent`
      <h1>
        <%= title %>
      </h1>
    ` + '\n'

    assertNoOffenses(html)
  })

  test("should not report errors for single newline files", () => {
    const html = "\n"

    assertNoOffenses(html)
  })

  test("should not report errors for files with multiple lines ending with newline", () => {
    const html = dedent`
      <%= render partial: "header" %>
      <%= render partial: "footer" %>
    ` + '\n'

    assertNoOffenses(html)
  })

  test("should report errors for files without trailing newline", () => {
    const html = dedent`
      <h1>
        <%= title %>
      </h1>
    `

    expectOffense("File must end with trailing newline.")
    assertOffenses(html, { fileName: "test.html.erb" })
  })

  test("should report errors for single line files without newline", () => {
    const html = `<%= render partial: "header" %>`

    expectOffense("File must end with trailing newline.")
    assertOffenses(html, { fileName: "test.html.erb" })
  })

  test("should handle files with mixed content without trailing newline", () => {
    const html = dedent`
      <div>
        <h1><%= @title %></h1>
        <% @items.each do |item| %>
          <p><%= item.name %></p>
        <% end %>
      </div>
    `

    expectOffense("File must end with trailing newline.")
    assertOffenses(html, { fileName: "test.html.erb" })
  })

  test("should handle files with mixed content with trailing newline", () => {
    const html = dedent`
      <div>
        <h1><%= @title %></h1>
        <% @items.each do |item| %>
          <p><%= item.name %></p>
        <% end %>
      </div>
    ` + '\n'

    assertNoOffenses(html)
  })

  test("should handle ERB-only template without trailing newline", () => {
    const html = `<%= hello world %>`

    expectOffense("File must end with trailing newline.")
    assertOffenses(html, { fileName: "test.html.erb" })
  })

  test("should handle ERB-only template with trailing newline", () => {
    const html = `<%= hello world %>` + '\n'

    assertNoOffenses(html)
  })

  test("should not flag empty file", () => {
    const html = ``

    assertNoOffenses(html)
  })

  test("should flag empty file with whitespace", () => {
    const html = ` `

    expectOffense("File must end with trailing newline.")
    assertOffenses(html, { fileName: "test.html.erb" })
  })

  test("should not flag snippets without trailing newline (fileName: null)", () => {
    const html = dedent`
      <h1>
        <%= title %>
      </h1>
    `

    assertNoOffenses(html, { fileName: null })
  })

  test("should not flag single line snippets without trailing newline (fileName: null)", () => {
    const html = `<%= render partial: "header" %>`

    assertNoOffenses(html, { fileName: null })
  })

  test("should not flag single line snippets without trailing newline (fileName: undefined)", () => {
    const html = `<%= render partial: "header" %>`

    assertNoOffenses(html, { fileName: undefined })
  })

  test("should not flag single line snippets without trailing newline with no context", () => {
    const html = `<%= render partial: "header" %>`

    assertNoOffenses(html)
  })

  test("should flag files without trailing newline when fileName is provided", () => {
    const html = dedent`
      <h1>
        <%= title %>
      </h1>
    `

    expectOffense("File must end with trailing newline.")
    assertOffenses(html, { fileName: "template.html.erb" })
  })

  test("", () => {
    expectOffense("File must end with exactly one trailing newline.")

    assertOffenses(`<div>Hello</div>\n\n`, { fileName: "template.html.erb" })
  })

  test("", () => {
    expectOffense("File must end with exactly one trailing newline.")

    assertOffenses(`<div>Hello</div>\n\n\n\n\n\n`, { fileName: "template.html.erb" })
  })
})
