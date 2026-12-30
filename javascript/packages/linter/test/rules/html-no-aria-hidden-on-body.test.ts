import { describe, test } from "vitest"
import { HTMLNoAriaHiddenOnBodyRule } from "../../src/rules/html-no-aria-hidden-on-body.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(HTMLNoAriaHiddenOnBodyRule)

describe("html-no-aria-hidden-on-body", () => {
  test("passes for body without aria-hidden", () => {
    assertNoOffenses('<body></body>')
  })

  test("passes for body with other attributes", () => {
    assertNoOffenses('<body class="main" id="app"></body>')
  })

  test("fails for body with aria-hidden boolean attribute", () => {
    expectOffense("The `aria-hidden` attribute should never be present on the `<body>` element, as it hides the entire document from assistive technology users.")

    assertOffenses('<body aria-hidden></body>')
  })

  test("fails for body with aria-hidden=\"true\"", () => {
    expectOffense("The `aria-hidden` attribute should never be present on the `<body>` element, as it hides the entire document from assistive technology users.")

    assertOffenses('<body aria-hidden="true"></body>')
  })

  test("passes for body with aria-hidden=\"false\"", () => {
    assertNoOffenses('<body aria-hidden="false"></body>')
  })

  test("fails for body with aria-hidden empty value", () => {
    expectOffense("The `aria-hidden` attribute should never be present on the `<body>` element, as it hides the entire document from assistive technology users.")

    assertOffenses('<body aria-hidden=""></body>')
  })

  test("passes for other elements with aria-hidden", () => {
    assertNoOffenses('<div aria-hidden="true"></div>')
  })

  test("handles uppercase BODY tag", () => {
    expectOffense("The `aria-hidden` attribute should never be present on the `<body>` element, as it hides the entire document from assistive technology users.")

    assertOffenses('<BODY aria-hidden="true"></BODY>')
  })

})
