import dedent from "dedent"

import { describe, test } from "vitest"

import { ERBNoOutputInAttributeNameRule } from "../../src/rules/erb-no-output-in-attribute-name.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ERBNoOutputInAttributeNameRule)

describe("ERBNoOutputInAttributeNameRule", () => {
  describe("not allowed", () => {
    test("ERB output in attribute name", () => {
      expectOffense("Avoid ERB output in attribute names. Use static attribute names with dynamic values instead.")

      assertOffenses(dedent`
        <div data-<%= key %>="value"></div>
      `)
    })

    // Parser rejects this: else/end cross the HTML scope boundary
    test.fails("ERB output if in attribute name is not allowed", () => {
      expectOffense("Avoid ERB output in attribute names. Use static attribute names with dynamic values instead.")

      assertOffenses(dedent`
        <div data-<%= if true? %>abc<% else %>def<% end %>="value"></div>
      `)
    })

    test("multiple ERB outputs in attribute names across elements", () => {
      expectOffense("Avoid ERB output in attribute names. Use static attribute names with dynamic values instead.")
      expectOffense("Avoid ERB output in attribute names. Use static attribute names with dynamic values instead.")

      assertOffenses(dedent`
        <div data-<%= key1 %>="value1"></div>
        <span data-<%= key2 %>="value2"></span>
      `)
    })
  })

  describe("allowed", () => {
    test("static attribute names", () => {
      assertNoOffenses(dedent`
        <div class="container"></div>
        <input type="text" data-target="value">
      `)
    })

    test("ERB silent tag in attribute name is allowed", () => {
      assertNoOffenses(dedent`
        <div data-<% key %>-target="value"></div>
      `)
    })
  })
})
