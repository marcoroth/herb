import dedent from "dedent"
import { describe, test } from "vitest"
import { HerbDisableCommentMissingRulesRule } from "../../src/rules/herb-disable-comment-missing-rules.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(HerbDisableCommentMissingRulesRule)

describe("HerbDisableCommentMissingRulesRule", () => {
  test("flags herb:disable with no rules", () => {
    expectOffense("`herb:disable` comment is missing rule names. Specify `all` or list specific rules to disable.")

    assertOffenses(dedent`
      <div>test</div> <%# herb:disable %>
    `)
  })

  test("flags herb:disable with only whitespace", () => {
    expectOffense("`herb:disable` comment is missing rule names. Specify `all` or list specific rules to disable.")

    assertOffenses(dedent`
      <div>test</div> <%# herb:disable   %>
    `)
  })

  test("allows herb:disable with 'all'", () => {
    assertNoOffenses(dedent`
      <div>test</div> <%# herb:disable all %>
    `)
  })

  test("allows herb:disable with specific rule name", () => {
    assertNoOffenses(dedent`
      <div>test</div> <%# herb:disable html-tag-name-lowercase %>
    `)
  })

  test("allows herb:disable with multiple rule names", () => {
    assertNoOffenses(dedent`
      <div>test</div> <%# herb:disable html-tag-name-lowercase, html-attribute-double-quotes %>
    `)
  })

  test("ignores regular ERB comments", () => {
    assertNoOffenses(dedent`
      <div>test</div> <%# This is just a regular comment %>
    `)
  })

  test("ignores ERB comments that start with herb:disable but have content after", () => {
    assertNoOffenses(dedent`
      <div>test</div> <%# herb:disable-like comment %>
    `)
  })
})
