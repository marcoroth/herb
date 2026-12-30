import dedent from "dedent"
import { describe, test } from "vitest"
import { HerbDisableCommentNoDuplicateRulesRule } from "../../src/rules/herb-disable-comment-no-duplicate-rules.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(HerbDisableCommentNoDuplicateRulesRule)

describe("HerbDisableCommentNoDuplicateRulesRule", () => {
  test("allows unique rule names", () => {
    assertNoOffenses(dedent`
      <div>test</div> <%# herb:disable html-tag-name-lowercase, html-attribute-double-quotes %>
    `)
  })

  test("allows single rule name", () => {
    assertNoOffenses(dedent`
      <div>test</div> <%# herb:disable html-tag-name-lowercase %>
    `)
  })

  test("allows 'all' by itself", () => {
    assertNoOffenses(dedent`
      <div>test</div> <%# herb:disable all %>
    `)
  })

  test("warns on duplicate rule names", () => {
    expectOffense("Duplicate rule `html-tag-name-lowercase` in `herb:disable` comment. Remove the duplicate.", { line: 1, column: 58 })

    assertOffenses(dedent`
      <div>test</div> <%# herb:disable html-tag-name-lowercase, html-tag-name-lowercase %>
    `)
  })

  test("warns on duplicate with multiple rules", () => {
    expectOffense("Duplicate rule `html-tag-name-lowercase` in `herb:disable` comment. Remove the duplicate.", { line: 1, column: 88 })

    assertOffenses(dedent`
      <div>test</div> <%# herb:disable html-attribute-double-quotes, html-tag-name-lowercase, html-tag-name-lowercase %>
    `)
  })

  test("warns on multiple duplicates", () => {
    expectOffense("Duplicate rule `html-tag-name-lowercase` in `herb:disable` comment. Remove the duplicate.", { line: 1, column: 58 })
    expectOffense("Duplicate rule `html-attribute-double-quotes` in `herb:disable` comment. Remove the duplicate.", { line: 1, column: 113 })

    assertOffenses(dedent`
      <div>test</div> <%# herb:disable html-tag-name-lowercase, html-tag-name-lowercase, html-attribute-double-quotes, html-attribute-double-quotes %>
    `)
  })

  test("warns on triple duplicate", () => {
    expectOffense("Duplicate rule `html-tag-name-lowercase` in `herb:disable` comment. Remove the duplicate.", { line: 1, column: 58 })
    expectOffense("Duplicate rule `html-tag-name-lowercase` in `herb:disable` comment. Remove the duplicate.", { line: 1, column: 83 })

    assertOffenses(dedent`
      <div>test</div> <%# herb:disable html-tag-name-lowercase, html-tag-name-lowercase, html-tag-name-lowercase %>
    `)
  })

  test("warns on duplicate 'all'", () => {
    expectOffense("Duplicate rule `all` in `herb:disable` comment. Remove the duplicate.", { line: 1, column: 38 })

    assertOffenses(`<div>test</div> <%# herb:disable all, all %>`)
  })

  test("ignores non-herb:disable comments", () => {
    assertNoOffenses(dedent`
      <div>test</div> <%# This is just a regular comment %>
    `)
  })

  test("handles whitespace variations", () => {
    expectOffense("Duplicate rule `html-tag-name-lowercase` in `herb:disable` comment. Remove the duplicate.")

    assertOffenses(dedent`
      <div>test</div> <%# herb:disable html-tag-name-lowercase,html-tag-name-lowercase %>
    `)
  })
})
