import dedent from "dedent"

import { beforeAll, describe, expect, test } from "vitest"
import { Herb } from "@herb-tools/node-wasm"

import { Linter } from "../../src/linter.js"
import { fixabilityFor } from "../../src/fixability.js"
import { ERBRequireTrailingNewlineRule } from "../../src/rules/erb-require-trailing-newline.js"
import { HerbDisableCommentValidRuleNameRule } from "../../src/rules/herb-disable-comment-valid-rule-name.js"

describe("herb-disable-comment-valid-rule-name autofix", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  function autofix(source: string) {
    const linter = new Linter(Herb, [HerbDisableCommentValidRuleNameRule], undefined, [HerbDisableCommentValidRuleNameRule, ERBRequireTrailingNewlineRule])
    const result = linter.autofix(source, { fileName: "test.html.erb" })

    return { source: result.source, fixed: result.fixed.length, unfixed: result.unfixed.length }
  }

  test("replaces the former name of a renamed rule", () => {
    expect(autofix(`<div></div> <%# herb:disable erb-requires-trailing-newline %>`)).toEqual({
      source: `<div></div> <%# herb:disable erb-require-trailing-newline %>`,
      fixed: 1,
      unfixed: 0,
    })
  })

  test("keeps the other rules, the counts and the formatting", () => {
    expect(autofix(dedent`
      <%#herb:disable  html-img-require-alt 2,erb-requires-trailing-newline  3 , erb-requires-trailing-newline -%>
      <p>🎉</p> <%# herb:disable erb-requires-trailing-newline all %>
    `).source).toBe(dedent`
      <%#herb:disable  html-img-require-alt 2,erb-require-trailing-newline  3 , erb-require-trailing-newline -%>
      <p>🎉</p> <%# herb:disable erb-require-trailing-newline all %>
    `)
  })

  test("replaces the occurrence that the offense points to", () => {
    const linter = new Linter(Herb, [HerbDisableCommentValidRuleNameRule], undefined, [HerbDisableCommentValidRuleNameRule, ERBRequireTrailingNewlineRule])
    const source = `<div></div> <%# herb:disable erb-requires-trailing-newline 2, erb-requires-trailing-newline, erb-requires-trailing-newline %>`

    const sources = linter.lint(source).offenses
      .sort((first, second) => first.location.start.column - second.location.start.column)
      .map(offense => linter.autofix(source, { fileName: "test.html.erb" }, [offense]).source)

    expect(sources).toEqual([
      `<div></div> <%# herb:disable erb-require-trailing-newline 2, erb-requires-trailing-newline, erb-requires-trailing-newline %>`,
      `<div></div> <%# herb:disable erb-requires-trailing-newline 2, erb-require-trailing-newline, erb-requires-trailing-newline %>`,
      `<div></div> <%# herb:disable erb-requires-trailing-newline 2, erb-requires-trailing-newline, erb-require-trailing-newline %>`,
    ])

    expect(autofix(source)).toEqual({
      source: `<div></div> <%# herb:disable erb-require-trailing-newline 2, erb-require-trailing-newline, erb-require-trailing-newline %>`,
      fixed: 3,
      unfixed: 0,
    })
  })

  test("doesn't change unknown or retired rules", () => {
    const source = `<div></div> <%# herb:disable erb-unknown, html-no-block-inside-inline %>`

    expect(autofix(source)).toEqual({ source, fixed: 0, unfixed: 2 })
  })

  test("only marks renamed rules as correctable", () => {
    const linter = new Linter(Herb, [HerbDisableCommentValidRuleNameRule], undefined, [HerbDisableCommentValidRuleNameRule, ERBRequireTrailingNewlineRule])
    const { offenses } = linter.lint(`<div></div> <%# herb:disable erb-unknown, erb-requires-trailing-newline %>`)

    expect(offenses.map(offense => fixabilityFor(offense, HerbDisableCommentValidRuleNameRule).autocorrectable)).toEqual([false, true])
  })
})
