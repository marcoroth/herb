import dedent from "dedent"

import { describe, test } from "vitest"
import { createLinterTest } from "../helpers/linter-test-helper.js"

import { ERBNoExtraNewLineRule } from "../../src/rules/erb-no-extra-newline.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ERBNoExtraNewLineRule)

describe("erb-no-extra-newline", () => {
  describe("text content", () => {
    test("when no new line is present", () => {
      assertNoOffenses(dedent`
        line 1
      `)
    })

    test("when no blank lines are present", () => {
      assertNoOffenses(dedent`
        line 1
        line 2
        line 3
      `)
    })

    test("when a single blank line is present", () => {
      assertNoOffenses(dedent`
        line 1

        line 3
      `)
    })

    test("when two blank lines follow each other", () => {
      assertNoOffenses(dedent`
        line 1


        line 3
      `)
    })

    test("when more than two newlines follow each other", () => {
      expectOffense("Extra blank line detected. Remove 1 blank line to maintain consistent spacing (max 2 allowed).")

      assertOffenses(dedent`
        line 1



        line 3
      `)
    })
  })

  describe("HTML elements", () => {
    test("when no new line is present", () => {
      assertNoOffenses(dedent`
        <div>Hello</div>
      `)
    })

    test("when two blank lines follow each other", () => {
      assertNoOffenses(dedent`
        <div>Hello</div>


        <div>Hello</div>
      `)
    })

    test("when more than two newlines follow each other", () => {
      expectOffense("Extra blank line detected. Remove 1 blank line to maintain consistent spacing (max 2 allowed).")

      assertOffenses(dedent`
        <div>Hello</div>



        <div>Hello</div>
      `)
    })
  })
})
