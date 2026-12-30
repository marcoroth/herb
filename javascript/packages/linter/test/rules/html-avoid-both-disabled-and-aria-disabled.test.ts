import { describe, test } from "vitest"
import { HTMLAvoidBothDisabledAndAriaDisabledRule } from "../../src/rules/html-avoid-both-disabled-and-aria-disabled.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(HTMLAvoidBothDisabledAndAriaDisabledRule)

describe("html-avoid-both-disabled-and-aria-disabled", () => {
  test("passes for button with only disabled", () => {
    assertNoOffenses(`<button disabled>Click me</button>`)
  })

  test("passes for button with only aria-disabled", () => {
    assertNoOffenses(`<button aria-disabled="true">Click me</button>`)
  })

  test("passes for button with neither attribute", () => {
    assertNoOffenses(`<button>Click me</button>`)
  })

  test("fails for button with both disabled and aria-disabled", () => {
    expectOffense("aria-disabled may be used in place of native HTML disabled to allow tab-focus on an otherwise ignored element. Setting both attributes is contradictory and confusing. Choose either disabled or aria-disabled, not both.")
    assertOffenses(`<button disabled aria-disabled="true">Click me</button>`)
  })

  test("fails for input with both attributes", () => {
    expectOffense("aria-disabled may be used in place of native HTML disabled to allow tab-focus on an otherwise ignored element. Setting both attributes is contradictory and confusing. Choose either disabled or aria-disabled, not both.")
    assertOffenses(`<input type="text" disabled aria-disabled="false">`)
  })

  test("fails for textarea with both attributes", () => {
    expectOffense("aria-disabled may be used in place of native HTML disabled to allow tab-focus on an otherwise ignored element. Setting both attributes is contradictory and confusing. Choose either disabled or aria-disabled, not both.")
    assertOffenses(`<textarea disabled aria-disabled="true"></textarea>`)
  })

  test("fails for select with both attributes", () => {
    expectOffense("aria-disabled may be used in place of native HTML disabled to allow tab-focus on an otherwise ignored element. Setting both attributes is contradictory and confusing. Choose either disabled or aria-disabled, not both.")
    assertOffenses(`<select disabled aria-disabled="true"><option>Test</option></select>`)
  })

  test("fails for fieldset with both attributes", () => {
    expectOffense("aria-disabled may be used in place of native HTML disabled to allow tab-focus on an otherwise ignored element. Setting both attributes is contradictory and confusing. Choose either disabled or aria-disabled, not both.")
    assertOffenses(`<fieldset disabled aria-disabled="true"><input type="text"></fieldset>`)
  })

  test("fails for option with both attributes", () => {
    expectOffense("aria-disabled may be used in place of native HTML disabled to allow tab-focus on an otherwise ignored element. Setting both attributes is contradictory and confusing. Choose either disabled or aria-disabled, not both.")
    assertOffenses(`<option disabled aria-disabled="true">Test option</option>`)
  })

  test("fails for optgroup with both attributes", () => {
    expectOffense("aria-disabled may be used in place of native HTML disabled to allow tab-focus on an otherwise ignored element. Setting both attributes is contradictory and confusing. Choose either disabled or aria-disabled, not both.")
    assertOffenses(`<optgroup disabled aria-disabled="true" label="Test"><option>Test</option></optgroup>`)
  })

  test("ignores elements that don't support disabled attribute", () => {
    assertNoOffenses(`<div disabled aria-disabled="true">Not a form element</div>`)
  })

  test("ignores anchor elements with both attributes", () => {
    assertNoOffenses(`<a href="#" disabled aria-disabled="true">Link</a>`)
  })

  test("handles mixed case attribute names", () => {
    expectOffense("aria-disabled may be used in place of native HTML disabled to allow tab-focus on an otherwise ignored element. Setting both attributes is contradictory and confusing. Choose either disabled or aria-disabled, not both.")
    assertOffenses(`<button DISABLED ARIA-DISABLED="true">Mixed case</button>`)
  })

  test("handles boolean disabled attribute", () => {
    expectOffense("aria-disabled may be used in place of native HTML disabled to allow tab-focus on an otherwise ignored element. Setting both attributes is contradictory and confusing. Choose either disabled or aria-disabled, not both.")
    assertOffenses(`<button disabled="disabled" aria-disabled="true">Boolean disabled</button>`)
  })

  test("handles multiple form elements", () => {
    expectOffense("aria-disabled may be used in place of native HTML disabled to allow tab-focus on an otherwise ignored element. Setting both attributes is contradictory and confusing. Choose either disabled or aria-disabled, not both.")
    expectOffense("aria-disabled may be used in place of native HTML disabled to allow tab-focus on an otherwise ignored element. Setting both attributes is contradictory and confusing. Choose either disabled or aria-disabled, not both.")
    assertOffenses(`
      <button disabled>OK</button>
      <input type="text" disabled aria-disabled="true">
      <select aria-disabled="true"><option>Test</option></select>
      <textarea disabled aria-disabled="false"></textarea>
    `)
  })

  test("passes when attributes have ERB content", () => {
    assertNoOffenses(`<button disabled="<%= is_disabled %>" aria-disabled="<%= aria_disabled %>">Dynamic</button>`)
  })
})
