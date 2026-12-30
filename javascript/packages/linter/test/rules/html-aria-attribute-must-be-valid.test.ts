import dedent from "dedent"
import { describe, test } from "vitest"
import { HTMLAriaAttributeMustBeValid } from "../../src/rules/html-aria-attribute-must-be-valid.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(HTMLAriaAttributeMustBeValid)

describe("html-aria-attribute-must-be-valid", () => {
  test("allows a div with a valid aria attribute", () => {
    const html = '<div aria-label="Section Title"></div>'

    assertNoOffenses(html)
  })

  test("ignores non-aria attributes", () => {
    const html = '<div class="foo"></div>'

    assertNoOffenses(html)
  })

  test("fails when a div has an invalid aria attribute", () => {
    const html = '<div aria-bogus="foo"></div>'

    expectOffense('The attribute `aria-bogus` is not a valid ARIA attribute. ARIA attributes must match the WAI-ARIA specification.')
    assertOffenses(html)
  })

  test("fails for mistyped aria name", () => {
    const html = '<input type="text" aria-lable="Search" />'

    expectOffense('The attribute `aria-lable` is not a valid ARIA attribute. ARIA attributes must match the WAI-ARIA specification.')
    assertOffenses(html)
  })

  test("fails for aria-", () => {
    const html = '<input type="text" aria-="Search" />'

    expectOffense('The attribute `aria-` is not a valid ARIA attribute. ARIA attributes must match the WAI-ARIA specification.')
    assertOffenses(html)
  })

  test("fails for aria-labelled-by", () => {
    const html = dedent`
      <span role="checkbox" aria-checked="false" tabindex="0" aria-labelled-by="tac"></span>
      <span id="tac">I agree to the Terms and Conditions.</span>
    `

    expectOffense('The attribute `aria-labelled-by` is not a valid ARIA attribute. ARIA attributes must match the WAI-ARIA specification.')
    assertOffenses(html)
  })

  test("fails for aria-described-by", () => {
    const html = dedent`
      <input type="password" aria-described-by="pwd-help">
      <div id="pwd-help">Password must be at least 8 characters</div>
    `

    expectOffense('The attribute `aria-described-by` is not a valid ARIA attribute. ARIA attributes must match the WAI-ARIA specification.')
    assertOffenses(html)
  })

  describe("ActionView tag helpers", () => {
    test("passes for tag.div with a valid ARIA attribute", () => {
      assertNoOffenses('<%= tag.div aria: { label: "Close" } %>')
    })

    test("fails for tag.div with an invalid ARIA attribute", () => {
      expectOffense("The attribute `aria-labl` is not a valid ARIA attribute. ARIA attributes must match the WAI-ARIA specification.")

      assertOffenses('<%= tag.div aria: { labl: "Close" } %>')
    })

    test("fails for content_tag with an invalid ARIA attribute", () => {
      expectOffense("The attribute `aria-labl` is not a valid ARIA attribute. ARIA attributes must match the WAI-ARIA specification.")

      assertOffenses('<%= content_tag :div, "content", aria: { labl: "Close" } %>')
    })

    test("passes for a dynamic aria value", () => {
      assertNoOffenses('<%= tag.div aria: { label: label_text } %>')
    })

    test("still fails with a nil value, since the attribute name is what's invalid", () => {
      expectOffense("The attribute `aria-labl` is not a valid ARIA attribute. ARIA attributes must match the WAI-ARIA specification.")

      assertOffenses('<%= tag.div aria: { labl: nil } %>')
    })

    test("still fails with a dynamic value, since the attribute name is what's invalid", () => {
      expectOffense("The attribute `aria-labl` is not a valid ARIA attribute. ARIA attributes must match the WAI-ARIA specification.")

      assertOffenses('<%= tag.div aria: { labl: label_text } %>')
    })
  })
})
