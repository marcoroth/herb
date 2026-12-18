import dedent from "dedent"

import { describe, test, expect, beforeAll } from "vitest"

import { Herb } from "@herb-tools/node-wasm"
import { Linter } from "../../src/linter.js"

import { ERBNoTrailingCommentRule } from "../../src/rules/erb-no-trailing-comment.js"

function autofix(input: string, includeUnsafe = true) {
  const linter = new Linter(Herb, [ERBNoTrailingCommentRule])

  return linter.autofix(input, { fileName: "test.html.erb" }, undefined, { includeUnsafe })
}

describe("erb-no-trailing-comment autofix", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  test("fixes a tag that breaks rendering without --fix-unsafely", () => {
    const result = autofix(`<%= I18n.t("Hello") # comment %>`, false)

    expect(result.source).toBe(`<%= I18n.t("Hello") %><%# comment %>`)
    expect(result.fixed).toHaveLength(1)
  })

  test("moves a herb:debug disable comment into its own tag after an output tag", () => {
    const result = autofix(`<%= tag.td "Ada" # herb:debug disable %>`)

    expect(result.source).toBe(`<%= tag.td "Ada" %><%# herb:debug disable %>`)
    expect(result.fixed).toHaveLength(1)
  })

  test("moves a herb:debug disable comment to the start of the block", () => {
    const result = autofix(`<%= content_for :head do # herb:debug disable %>\n  <%= title %>\n<% end %>`)

    expect(result.source).toBe(`<%= content_for :head do %><%# herb:debug disable %>\n  <%= title %>\n<% end %>`)
    expect(result.fixed).toHaveLength(1)
  })

  test("does not fix a tag on its own line without --fix-unsafely", () => {
    const input = dedent`
      <% if some_method %>
        Hello
      <% end # if some_method %>
    `

    const result = autofix(input, false)

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test("moves the comment of an output tag into an ERB comment tag", () => {
    const result = autofix(`<%= I18n.t("Hello") # comment %>`)

    expect(result.source).toBe(`<%= I18n.t("Hello") %><%# comment %>`)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("moves the comment of a silent tag into an ERB comment tag", () => {
    const result = autofix(`<% name = "World" # comment %>Hello, <%= name %>!`)

    expect(result.source).toBe(`<% name = "World" %><%# comment %>Hello, <%= name %>!`)
    expect(result.fixed).toHaveLength(1)
  })

  test("moves the comment of a control flow tag into an ERB comment tag", () => {
    const input = dedent`
      <% if some_method # comment %>
        Hello
      <% end %>
    `

    const expected = dedent`
      <% if some_method %><%# comment %>
        Hello
      <% end %>
    `

    const result = autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
  })

  test("fixes a trailing comment before a same-line end tag", () => {
    const result = autofix(`<% if some_method # comment %><% end %>`)

    expect(result.source).toBe(`<% if some_method %><%# comment %><% end %>`)
    expect(result.fixed).toHaveLength(1)
  })

  test("does not fix a template with parse errors", () => {
    const input = `<%= foo # comment %><% if some_method %>`
    const result = autofix(input)

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed.filter(offense => offense.rule === "erb-no-trailing-comment")).toHaveLength(1)
  })

  test("moves the comment of an end tag into an ERB comment tag", () => {
    const input = dedent`
      <% if some_method %>
        Hello
      <% end # if some_method %>
    `

    const expected = dedent`
      <% if some_method %>
        Hello
      <% end %><%# if some_method %>
    `

    const result = autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
  })

  test("keeps the trim markers on the outer ends of the tags", () => {
    const result = autofix(`<%- foo # comment -%>`)

    expect(result.source).toBe(`<%- foo %><%# comment -%>`)
  })

  test("keeps raw output tags", () => {
    const result = autofix(`<%== foo # comment %>`)

    expect(result.source).toBe(`<%== foo %><%# comment %>`)
  })

  test("keeps the whitespace of the comment when the original has none", () => {
    const result = autofix(`<%= foo #comment%>`)

    expect(result.source).toBe(`<%= foo %><%#comment%>`)
  })

  test("only moves the trailing comment of a multi-line tag", () => {
    const input = dedent`
      <%
        foo # first
        bar # second %>
    `

    const expected = dedent`
      <%
        foo # first
        bar %><%# second %>
    `

    expect(autofix(input).source).toBe(expected)
  })

  test("keeps the line break before a comment on its own line", () => {
    const input = dedent`
      <% foo
         # comment %>
    `

    const expected = dedent`
      <% foo
         %><%# comment %>
    `

    expect(autofix(input).source).toBe(expected)
  })

  test("keeps a heredoc terminator alone on its line", () => {
    const input = dedent`
      <%= <<~TEXT
        hello
      TEXT
      # comment %>
    `

    const expected = dedent`
      <%= <<~TEXT
        hello
      TEXT
      %><%# comment %>
    `

    expect(autofix(input).source).toBe(expected)
  })

  test("keeps whitespace other than spaces and tabs before the comment", () => {
    const result = autofix(`<%= foo　# comment %>`)

    expect(result.source).toBe(`<%= foo　 %><%# comment %>`)
  })

  test("fixes every tag with a trailing comment", () => {
    const input = dedent`
      <%= foo # one %>
      <%= bar # two %>
    `

    const expected = dedent`
      <%= foo %><%# one %>
      <%= bar %><%# two %>
    `

    const result = autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(2)
  })

  test("does not fix a tag that contains only a comment", () => {
    const input = `<%\n  # comment %>Hello`
    const result = autofix(input)

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
    expect(result.unfixed).toHaveLength(1)
  })

  test.each([
    ["text", `<% name = "World" # comment %> Hello`, `<% name = "World" %><%# comment %> Hello`],
    ["text and a newline", `<p><% foo # comment %></p>\n`, `<p><% foo %><%# comment %></p>\n`],
    ["another ERB tag", `<%- foo # comment -%><% bar\n baz %>`, `<%- foo %><%# comment -%><% bar\n baz %>`],
    ["trailing whitespace at the end of the file", `a <% foo # comment %>  `, `a <% foo %><%# comment %>  `],
  ])("only fixes a silent tag followed by %s with --fix-unsafely", (_name, input, expected) => {
    const safe = autofix(input, false)

    expect(safe.source).toBe(input)
    expect(safe.fixed).toHaveLength(0)
    expect(safe.unfixed).toHaveLength(1)

    const unsafe = autofix(input)

    expect(unsafe.source).toBe(expected)
    expect(unsafe.fixed).toHaveLength(1)
    expect(unsafe.unfixed).toHaveLength(0)
  })

  test.each([
    ["an output tag followed by text", `<%= foo # comment %> Hello`, `<%= foo %><%# comment %> Hello`],
    ["a raw output tag followed by text", `<%== foo # comment %> Hello`, `<%== foo %><%# comment %> Hello`],
    ["a silent tag that ends its line", `a <% foo # comment %>\nb`, `a <% foo %><%# comment %>\nb`],
    ["a silent tag that ends the file", `a <% foo # comment %>`, `a <% foo %><%# comment %>`],
  ])("fixes %s without --fix-unsafely", (_name, input, expected) => {
    const result = autofix(input, false)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("fixes a silent tag followed by text without --fix-unsafely when the template engine is herb", () => {
    const linter = new Linter(Herb, [ERBNoTrailingCommentRule])
    const result = linter.autofix(`<% foo # comment %> Hello`, { fileName: "test.html.erb", templateEngine: "herb" })

    expect(result.source).toBe(`<% foo %><%# comment %> Hello`)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("only fixes a silent tag that ends its line with --fix-unsafely when the template engine is erb", () => {
    const input = `a <% foo # comment %>\nb`
    const context = { fileName: "test.html.erb", templateEngine: "erb" as const }
    const linter = new Linter(Herb, [ERBNoTrailingCommentRule])
    const safe = linter.autofix(input, context)

    expect(safe.source).toBe(input)
    expect(safe.fixed).toHaveLength(0)
    expect(safe.unfixed).toHaveLength(1)

    const unsafe = linter.autofix(input, context, undefined, { includeUnsafe: true })

    expect(unsafe.source).toBe(`a <% foo %><%# comment %>\nb`)
    expect(unsafe.fixed).toHaveLength(1)
    expect(unsafe.unfixed).toHaveLength(0)
  })

  test("fixes an output tag without --fix-unsafely when the template engine is erb", () => {
    const linter = new Linter(Herb, [ERBNoTrailingCommentRule])
    const result = linter.autofix(`<%= foo # comment %>\nb`, { fileName: "test.html.erb", templateEngine: "erb" })

    expect(result.source).toBe(`<%= foo %><%# comment %>\nb`)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })
})
