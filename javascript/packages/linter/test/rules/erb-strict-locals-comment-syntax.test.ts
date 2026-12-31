import dedent from "dedent"
import { describe, expect, test } from "vitest"
import { Herb } from "@herb-tools/node-wasm"
import { ERBStrictLocalsCommentSyntaxRule } from "../../src/rules/erb-strict-locals-comment-syntax.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ERBStrictLocalsCommentSyntaxRule)

describe("ERBStrictLocalsCommentSyntaxRule", () => {
  test("allows valid strict locals comments", () => {
    assertNoOffenses(dedent`
      <%# locals: (user:, admin: false) %>
      <p><%= user.name %></p>
    `)

    assertNoOffenses(dedent`
      <%# locals: (title:) %>
      <h1><%= title %></h1>
    `)
  })

  test("allows empty locals", () => {
    assertNoOffenses(dedent`
      <%# locals: () %>
    `)
  })

  test("allows complex default values", () => {
    assertNoOffenses(`<%# locals: (items: [], config: {}) %>`)
    assertNoOffenses(`<%# locals: (name: "default", count: 0) %>`)
    assertNoOffenses(`<%# locals: (callback: -> { nil }) %>`)
  })

  test("allows i18n method calls with parentheses as default values", () => {
    assertNoOffenses(`<%# locals: (title: t("translation_key_for.title"), message:) %>`)
    assertNoOffenses(`<%# locals: (label: I18n.t("key"), value:) %>`)
    assertNoOffenses(`<%# locals: (a: foo(bar(baz())), b:) %>`)
  })

  test("allows double-splat for optional keyword arguments", () => {
    assertNoOffenses(`<%# locals: (message: "Hello", **attributes) %>`)
    assertNoOffenses(`<%# locals: (**options) %>`)
  })

  test("ignores non-locals comments", () => {
    assertNoOffenses(dedent`
      <%# just a regular comment %>
    `)
  })

  test("ignores regular Ruby comments in execution tags", () => {
    assertNoOffenses(dedent`
      <% # this is just a regular comment %>
      <% # nothing to see here %>
    `)
  })

  test("flags locals() without colon", () => {
    expectOffense("Use `locals:` with a colon, not `locals()`. Correct format: `<%# locals: (...) %>`.", [1, 4],)

    assertOffenses(dedent`
      <%# locals() %>
    `)
  })

  test("flags local: (singular) instead of locals:", () => {
    expectOffense("Use `locals:` (plural), not `local:`.", [1, 4])

    assertOffenses(dedent`
      <%# local: (user:) %>
    `)
  })

  test("flags missing colon before parentheses", () => {
    expectOffense("Use `locals:` with a colon before the parentheses, not `locals (`.", [1, 4])

    assertOffenses(dedent`
      <%# locals (user:) %>
    `)
  })

  test("flags missing space after colon", () => {
    expectOffense("Missing space after `locals:`. Rails Strict Locals require a space after the colon: `<%# locals: (...) %>`.", [1, 11])

    assertOffenses(dedent`
      <%# locals:() %>
    `)
  })

  test("flags missing space after colon with locals", () => {
    expectOffense("Missing space after `locals:`. Rails Strict Locals require a space after the colon: `<%# locals: (...) %>`.", [1, 11])

    assertOffenses(dedent`
      <%# locals:(title:) %>
    `)
  })

  test("flags parameters that are not wrapped in parentheses", () => {
    expectOffense("Strict locals parameters must be wrapped in parentheses. Use `<%# locals: (user:) %>`.", [1, 12])

    assertOffenses(`<%# locals: user %>`)
  })

  test("flags parameters without parentheses and keeps the keyword arguments in the suggestion", () => {
    expectOffense("Strict locals parameters must be wrapped in parentheses. Use `<%# locals: (user:, admin: false) %>`.", [1, 12])

    assertOffenses(`<%# locals: user:, admin: false %>`)
  })

  test("flags an empty declaration without parentheses", () => {
    expectOffense("Strict locals declarations always need parentheses. Use `<%# locals: () %>` for a partial without locals.", [1, 12])

    assertOffenses(`<%# locals: %>`)
  })

  test("flags unbalanced parentheses", () => {
    expectOffense("Unbalanced parentheses in the strict locals declaration. Add the missing closing `)`.", [1, 12])

    assertOffenses(`<%# locals: (user: %>`)
  })

  test("flags positional arguments", () => {
    expectOffense("Strict locals only support keyword arguments. Use `user:` instead of the positional argument `user`.", [1, 13])

    assertOffenses(`<%# locals: (user) %>`)
  })

  test("flags every positional argument", () => {
    expectOffense("Strict locals only support keyword arguments. Use `user:` instead of the positional argument `user`.", [1, 13])
    expectOffense("Strict locals only support keyword arguments. Use `admin:` instead of the positional argument `admin`.", [1, 19])

    assertOffenses(`<%# locals: (user, admin) %>`)
  })

  test("flags block arguments", () => {
    expectOffense("Strict locals only support keyword arguments. The block argument `&block` is not supported.", [1, 13])

    assertOffenses(`<%# locals: (&block) %>`)
  })

  test("flags splat arguments", () => {
    expectOffense("Strict locals only support keyword arguments. The splat argument `*args` is not supported. Use `**args` to accept arbitrary keyword arguments.", [1, 13])

    assertOffenses(`<%# locals: (*args) %>`)
  })

  test("flags a trailing comma", () => {
    expectOffense("Remove the extra comma from the strict locals parameters.", [1, 18])

    assertOffenses(`<%# locals: (user:,) %>`)
  })

  test("flags a leading comma", () => {
    expectOffense("Remove the extra comma from the strict locals parameters.", [1, 13])

    assertOffenses(`<%# locals: (, user:) %>`)
  })

  test("flags a double comma", () => {
    expectOffense("Remove the extra comma from the strict locals parameters.", [1, 19])

    assertOffenses(`<%# locals: (user:,, admin:) %>`)
  })

  test("flags duplicate declarations", () => {
    expectOffense("Duplicate strict locals declaration. Rails only uses the first `<%# locals: (...) %>` declaration in a partial.", [3, 4])

    assertOffenses(dedent`
      <%# locals: (user:) %>
      <p>Content</p>
      <%# locals: (admin:) %>
    `)
  })

  test("flags Ruby comment syntax for strict locals in execution tags", () => {
    expectOffense("Use `<%#` instead of `<% #` for strict locals comments. Only ERB comment syntax is recognized.", [1, 0])
    expectOffense("Use `<%#` instead of `<%- #` for strict locals comments. Only ERB comment syntax is recognized.", [2, 0])

    assertOffenses(dedent`
      <% # locals: (user:) %>
      <%- # locals: (admin: false) %>
    `)
  })

  test("points invalid Ruby syntax at the parser error", () => {
    expectOffense("Invalid Ruby syntax in the strict locals declaration: '@' without identifiers is not allowed as an instance variable name.", [1, 19])

    assertOffenses(`<%# locals: (user: @) %>`)
  })

  test("uses precise ranges for every offense type", () => {
    const cases: Array<{
      source: string
      start: [line: number, column: number]
      end: [line: number, column: number]
    }> = [
      { source: "<%# locals() %>", start: [1, 4], end: [1, 10] },
      { source: "<%# local: (user:) %>", start: [1, 4], end: [1, 10] },
      { source: "<%# locals (user:) %>", start: [1, 4], end: [1, 10] },
      { source: "<%# locals:() %>", start: [1, 11], end: [1, 12] },
      { source: "<%# locals: user %>", start: [1, 12], end: [1, 16] },
      { source: "<%# locals: %>", start: [1, 12], end: [1, 12] },
      { source: "<%# locals: (user: %>", start: [1, 12], end: [1, 13] },
      { source: "<%# locals: (user) %>", start: [1, 13], end: [1, 17] },
      { source: "<%# locals: (*args) %>", start: [1, 13], end: [1, 18] },
      { source: "<%# locals: (&block) %>", start: [1, 13], end: [1, 19] },
      { source: "<%# locals: (user:,) %>", start: [1, 18], end: [1, 19] },
      { source: "<%# locals: (, user:) %>", start: [1, 13], end: [1, 14] },
      {
        source: "<%# locals: (user:,, admin:) %>",
        start: [1, 19],
        end: [1, 20],
      },
      {
        source: "<%# locals: (user:) %>\n<%# locals: (admin:) %>",
        start: [2, 4],
        end: [2, 11],
      },
      { source: "<% # locals: (user:) %>", start: [1, 0], end: [1, 2] },
      { source: "<%# locals: (user: @) %>", start: [1, 19], end: [1, 20] },
    ]

    const rule = new ERBStrictLocalsCommentSyntaxRule()

    for (const { source, start, end } of cases) {
      const result = Herb.parse(source, rule.parserOptions)
      const offenses = rule.check(result)

      expect(offenses, source).toHaveLength(1)
      expect([offenses[0].location.start.line, offenses[0].location.start.column], source).toEqual(start)
      expect([offenses[0].location.end.line, offenses[0].location.end.column], source).toEqual(end)
    }
  })

  test("allows single strict locals comment anywhere in partial", () => {
    assertNoOffenses(dedent`
      <p>Some content before</p>
      <%# locals: (user:) %>
      <p>Content after</p>
    `)
  })

  test("allows strict locals in partial files (filename starts with _)", () => {
    assertNoOffenses(`<%# locals: (user:) %>`, { fileName: "app/views/users/_user.html.erb" })
    assertNoOffenses(`<%# locals: (user:) %>`, { fileName: "_partial.html.erb" })
  })

  test("leaves non-partial enforcement to the Action View rule", () => {
    assertNoOffenses(`<%# locals: (user:) %>`, { fileName: "app/views/users/show.html.erb" })
  })

  test("leaves layout enforcement to the Action View rule", () => {
    assertNoOffenses(`<%# locals: (user:) %>`, { fileName: "app/views/layouts/application.html.erb" })
  })

  test("does not warn when filename is not provided (unknown context)", () => {
    assertNoOffenses(`<%# locals: (user:) %>`, { fileName: undefined })
  })
})
