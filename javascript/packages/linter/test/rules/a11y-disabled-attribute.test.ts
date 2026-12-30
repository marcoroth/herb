import { describe, test } from "vitest"
import { A11yDisabledAttributeRule } from "../../src/rules/a11y-disabled-attribute.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(A11yDisabledAttributeRule)

describe("a11y-disabled-attribute", () => {
  describe("valid elements with disabled", () => {
    test("passes for button with disabled", () => {
      assertNoOffenses(`<button disabled>Click me</button>`)
    })

    test("passes for input with disabled", () => {
      assertNoOffenses(`<input type="text" disabled>`)
    })

    test("passes for textarea with disabled", () => {
      assertNoOffenses(`<textarea disabled></textarea>`)
    })

    test("passes for select with disabled", () => {
      assertNoOffenses(`<select disabled><option>A</option></select>`)
    })

    test("passes for option with disabled", () => {
      assertNoOffenses(`<option disabled>A</option>`)
    })

    test("passes for fieldset with disabled", () => {
      assertNoOffenses(`<fieldset disabled><input type="text"></fieldset>`)
    })

    test("passes for optgroup with disabled", () => {
      assertNoOffenses(`<optgroup disabled label="Group"><option>A</option></optgroup>`)
    })
  })

  describe("elements without disabled attribute", () => {
    test("passes for div without disabled", () => {
      assertNoOffenses(`<div>Content</div>`)
    })

    test("passes for anchor without disabled", () => {
      assertNoOffenses(`<a href="https://github.com/">Go to GitHub</a>`)
    })

    test("passes for span without disabled", () => {
      assertNoOffenses(`<span>Text</span>`)
    })
  })

  describe("invalid elements with disabled", () => {
    test("fails for anchor with disabled", () => {
      expectOffense("The `disabled` attribute is only valid on button, fieldset, input, optgroup, option, select, textarea, task-lists.")
      assertOffenses(`<a href="https://github.com/" disabled>Go to GitHub</a>`)
    })

    test("fails for div with disabled", () => {
      expectOffense("The `disabled` attribute is only valid on button, fieldset, input, optgroup, option, select, textarea, task-lists.")
      assertOffenses(`<div disabled>Content</div>`)
    })

    test("fails for span with disabled", () => {
      expectOffense("The `disabled` attribute is only valid on button, fieldset, input, optgroup, option, select, textarea, task-lists.")
      assertOffenses(`<span disabled>Text</span>`)
    })

    test("fails for paragraph with disabled", () => {
      expectOffense("The `disabled` attribute is only valid on button, fieldset, input, optgroup, option, select, textarea, task-lists.")
      assertOffenses(`<p disabled>Text</p>`)
    })

    test("fails for section with disabled", () => {
      expectOffense("The `disabled` attribute is only valid on button, fieldset, input, optgroup, option, select, textarea, task-lists.")
      assertOffenses(`<section disabled>Content</section>`)
    })

    test("fails for multiple invalid elements", () => {
      expectOffense("The `disabled` attribute is only valid on button, fieldset, input, optgroup, option, select, textarea, task-lists.")
      expectOffense("The `disabled` attribute is only valid on button, fieldset, input, optgroup, option, select, textarea, task-lists.")
      assertOffenses(`
        <div disabled>Content</div>
        <a href="#" disabled>Link</a>
      `)
    })
  })
})
