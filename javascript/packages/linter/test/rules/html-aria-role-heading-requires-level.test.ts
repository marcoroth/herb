import { describe, test } from "vitest"
import { HTMLAriaRoleHeadingRequiresLevelRule } from "../../src/rules/html-aria-role-heading-requires-level.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(HTMLAriaRoleHeadingRequiresLevelRule)

describe("html-aria-role-heading-requires-level", () => {
  test("allows a div with the proper heading", () => {
    assertNoOffenses('<div role="heading" aria-level="2">Section Title</div>')
  })

  test("fails when role=heading is used without aria-level", () => {
    expectOffense(`Element with \`role="heading"\` must have an \`aria-level\` attribute.`)

    assertOffenses('<div role="heading">Section Title</div>')
  })

  describe("ActionView tag helpers", () => {
    test("passes for tag.div with role heading and an aria-level", () => {
      assertNoOffenses('<%= tag.div role: "heading", aria: { level: 2 } %>')
    })

    test("fails for tag.div with role heading and no aria-level", () => {
      expectOffense("Element with `role=\"heading\"` must have an `aria-level` attribute.")

      assertOffenses('<%= tag.div role: "heading" %>')
    })

    test("fails for content_tag with role heading and no aria-level", () => {
      expectOffense("Element with `role=\"heading\"` must have an `aria-level` attribute.")

      assertOffenses('<%= content_tag :div, "Title", role: "heading" %>')
    })

    test("passes for role heading with a dynamic aria-level", () => {
      assertNoOffenses('<%= tag.div role: "heading", aria: { level: level } %>')
    })

    test("passes for role heading with an interpolated aria-level", () => {
      assertNoOffenses('<%= tag.div role: "heading", aria: { level: "#{level}" } %>')
    })

    test("fails for role heading with a nil aria-level, which ActionView omits entirely", () => {
      expectOffense("Element with `role=\"heading\"` must have an `aria-level` attribute.")

      assertOffenses('<%= tag.div role: "heading", aria: { level: nil } %>')
    })
  })
})
