import dedent from "dedent"

import { beforeAll, describe, expect, test } from "vitest"
import { Herb } from "@herb-tools/node-wasm"

import { Linter } from "../../src/linter.js"
import { fixabilityFor } from "../../src/fixability.js"
import { ERBRequireTrailingNewlineRule } from "../../src/rules/erb-require-trailing-newline.js"
import { HerbDisableCommentValidRuleNameRule } from "../../src/rules/herb-disable-comment-valid-rule-name.js"

class RenamedTwiceRule extends ERBRequireTrailingNewlineRule {
  static formerNames = ["erb-requires-trailing-newline", "erb-require-trailing-newlines"]
}

describe("herb-disable-comment-valid-rule-name autofix", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  function autofix(source: string) {
    const linter = new Linter(Herb, [HerbDisableCommentValidRuleNameRule], undefined, [HerbDisableCommentValidRuleNameRule, ERBRequireTrailingNewlineRule])
    const result = linter.autofix(source, { fileName: "test.html.erb" })

    return { source: result.source, fixed: result.fixed.length, unfixed: result.unfixed.length }
  }

  function renameOffenses(source: string) {
    const linter = new Linter(Herb, [HerbDisableCommentValidRuleNameRule], undefined, [HerbDisableCommentValidRuleNameRule, RenamedTwiceRule])

    return { linter, offenses: linter.lint(source).offenses }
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
      <p>🎉</p> <%# herb:disable erb-requires-trailing-newline %>
    `).source).toBe(dedent`
      <%#herb:disable  html-img-require-alt 2,erb-require-trailing-newline  3 , erb-require-trailing-newline -%>
      <p>🎉</p> <%# herb:disable erb-require-trailing-newline %>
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

  test.each([
    ["a later count has the current name", `<%# herb:disable erb-requires-trailing-newline all, erb-require-trailing-newline 0 %>`],
    ["a later comment has a count for the current name", `<%# herb:disable erb-requires-trailing-newline all %>\n<%# herb:disable erb-require-trailing-newline 0 %>`],
    ["an earlier count with a former name is used", `<%# herb:disable erb-require-trailing-newlines all, erb-requires-trailing-newline 0 %>`],
  ])("is unsafe when it would change the count that is used because %s", (_description, source) => {
    const { linter, offenses } = renameOffenses(source)
    const offense = offenses.at(source.includes("newlines") ? 1 : 0)!

    expect(linter.autofix(source, { fileName: "test.html.erb" }, [offense])).toEqual({ source, fixed: [], unfixed: [offense] })
    expect(linter.autofix(source, { fileName: "test.html.erb" }, [offense], { includeUnsafe: true }).fixed).toEqual([offense])
  })

  test.each([
    ["the current name has an earlier count", `<%# herb:disable erb-require-trailing-newline 0, erb-requires-trailing-newline all %>`, `<%# herb:disable erb-require-trailing-newline 0, erb-require-trailing-newline all %>`],
    ["the current name has no count", `<%# herb:disable erb-requires-trailing-newline all, erb-require-trailing-newline %>`, `<%# herb:disable erb-require-trailing-newline all, erb-require-trailing-newline %>`],
    ["the former name has no count", `<%# herb:disable erb-requires-trailing-newline, erb-require-trailing-newline 0 %>`, `<%# herb:disable erb-require-trailing-newline, erb-require-trailing-newline 0 %>`],
  ])("is safe when %s", (_description, source, expected) => {
    expect(autofix(source)).toEqual({ source: expected, fixed: 1, unfixed: 0 })
  })

  test("is unsafe when the count with the current name is in a comment that isn't read", () => {
    const source = dedent`
      <%# herb:disable herb-disable-comment-valid-rule-name 0 %><%# herb:disable erb-require-trailing-newline 0 %>
      <%# herb:disable erb-require-trailing-newlines all %>
      <%# herb:disable erb-requires-trailing-newline 0 %>
    `

    const { linter, offenses } = renameOffenses(source)
    const offense = offenses.find(offense => offense.location.start.line === 3)!

    expect(linter.autofix(source, { fileName: "test.html.erb" }, [offense])).toEqual({ source, fixed: [], unfixed: [offense] })
  })

  test("is safe when the count is in a comment that isn't read", () => {
    const source = dedent`
      <%# herb:disable erb-require-trailing-newlines all %>
      <p>🎉</p> <%# herb:disable herb-disable-comment-valid-rule-name 0 %><%# herb:disable erb-requires-trailing-newline 0 %>
    `

    const { linter, offenses } = renameOffenses(source)
    const offense = offenses.find(offense => offense.location.start.line === 2)!

    expect(linter.autofix(source, { fileName: "test.html.erb" }, [offense]).source).toBe(dedent`
      <%# herb:disable erb-require-trailing-newlines all %>
      <p>🎉</p> <%# herb:disable herb-disable-comment-valid-rule-name 0 %><%# herb:disable erb-require-trailing-newline 0 %>
    `)
  })

  test("replaces a second count once the first one has the current name", () => {
    const first = autofix(`<%# herb:disable erb-requires-trailing-newline 1, erb-requires-trailing-newline 2 %>`)
    const second = autofix(first.source)

    expect([first, second]).toEqual([
      { source: `<%# herb:disable erb-require-trailing-newline 1, erb-requires-trailing-newline 2 %>`, fixed: 1, unfixed: 1 },
      { source: `<%# herb:disable erb-require-trailing-newline 1, erb-require-trailing-newline 2 %>`, fixed: 1, unfixed: 0 },
    ])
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
