import dedent from "dedent"
import { describe, test } from "vitest"

import { HTMLNoEmptyCSSRuleRule } from "../../src/rules/html-no-empty-css-rule.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(HTMLNoEmptyCSSRuleRule)

describe("html-no-empty-css-rule", () => {
  test("passes when every rule has declarations", () => {
    assertNoOffenses(dedent`
      <style>
        .card { color: red; }
      </style>
    `)
  })

  test("passes with no style block", () => {
    assertNoOffenses("<div>Hi</div>")
  })

  test("passes for a rule holding a comment", () => {
    assertNoOffenses(dedent`
      <style>
        .card { /* todo */ }
      </style>
    `)
  })

  test("flags an empty rule", () => {
    expectOffense("The `.card` rule in this `<style>` block has no declarations, so it does nothing. Give it the styles it should apply, or remove it.", [2, 2])

    assertOffenses(dedent`
      <style>
        .card { }
      </style>
    `)
  })

  test("flags an empty rule in a scoped block", () => {
    expectOffense("The `.card` rule in this `<style>` block has no declarations, so it does nothing. Give it the styles it should apply, or remove it.", [2, 2])

    assertOffenses(dedent`
      <style scoped>
        .card { }
      </style>

      <div class="card">Hi</div>
    `)
  })

  test("flags each empty rule", () => {
    expectOffense("The `.a` rule in this `<style>` block has no declarations, so it does nothing. Give it the styles it should apply, or remove it.", [2, 2])
    expectOffense("The `.b` rule in this `<style>` block has no declarations, so it does nothing. Give it the styles it should apply, or remove it.", [4, 2])

    assertOffenses(dedent`
      <style>
        .a { }
        .used { color: red; }
        .b {
        }
      </style>
    `)
  })

  test("passes when the rule body is built with ERB", () => {
    assertNoOffenses(dedent`
      <style>
        .card {
          <% if dark %>color: white;<% end %>
        }
      </style>
    `)
  })

  test("spans the whole rule, including its braces", () => {
    expectOffense("The `.card` rule in this `<style>` block has no declarations, so it does nothing. Give it the styles it should apply, or remove it.", { line: 2, column: 2, endLine: 3, endColumn: 3 })

    assertOffenses(dedent`
      <style>
        .card {
        }
      </style>
    `)
  })
})
