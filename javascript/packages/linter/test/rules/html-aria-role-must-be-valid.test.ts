import { describe, test } from "vitest"
import { HTMLAriaRoleMustBeValidRule } from "../../src/rules/html-aria-role-must-be-valid.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(HTMLAriaRoleMustBeValidRule)

describe("html-aria-role-must-be-valid", () => {
  test("should not show an error for valid attributes", () => {
    assertNoOffenses('<div role="button">Click Me</div>')
  })

  test("should not show an error for the meter role", () => {
    assertNoOffenses('<div role="meter" aria-valuenow="3" aria-valuemin="0" aria-valuemax="10" aria-label="Used"></div>')
  })

  test.each([
    "application", "blockquote", "caption", "code", "deletion", "emphasis", "generic", "insertion",
    "meter", "paragraph", "strong", "subscript", "superscript", "time",
  ])("should not show an error for the ARIA 1.2 role %s", (role) => {
    assertNoOffenses(`<div role="${role}"></div>`)
  })

  test.each([
    "comment", "image", "mark", "sectionfooter", "sectionheader", "suggestion",
  ])("should not show an error for the ARIA 1.3 role %s", (role) => {
    assertNoOffenses(`<div role="${role}"></div>`)
  })

  test.each([
    "doc-abstract", "doc-biblioentry", "doc-chapter", "doc-endnote", "doc-noteref", "doc-pagebreak", "doc-toc",
  ])("should not show an error for the DPub role %s", (role) => {
    assertNoOffenses(`<div role="${role}"></div>`)
  })

  test("should not show an error for a fallback role list", () => {
    assertNoOffenses('<div role="generic img"></div>')
  })

  test("should not show an error for a padded role", () => {
    assertNoOffenses('<div role=" button "></div>')
  })

  test("should show an error for an unknown role in a fallback role list", () => {
    expectOffense("The `role` attribute must be a valid ARIA role. Role `foo` is not recognized.")

    assertOffenses('<div role="foo generic"></div>')
  })

  test("should show an error for every unknown role in a fallback role list", () => {
    expectOffense("The `role` attribute must be a valid ARIA role. Role `buton` is not recognized.")
    expectOffense("The `role` attribute must be a valid ARIA role. Role `lnk` is not recognized.")

    assertOffenses('<div role="buton lnk"></div>')
  })

  test("should not show an error for an uppercase role", () => {
    assertNoOffenses('<div role="IMG"></div>')
  })

  test("should show an error for a Kelvin sign in place of the k in role=link", () => {
    expectOffense("The `role` attribute must be a valid ARIA role. Role `lin\u212a` is not recognized.")

    assertOffenses('<div role="lin\u212a"></div>')
  })

  test("should show an error for roles separated by a non-breaking space", () => {
    expectOffense("The `role` attribute must be a valid ARIA role. Role `button\u00a0link` is not recognized.")

    assertOffenses('<div role="button\u00a0link"></div>')
  })

  test("should show an error for an invalid attrbute", () => {
    expectOffense("The `role` attribute must be a valid ARIA role. Role `invalid-role` is not recognized.")

    assertOffenses(`<div role="invalid-role"></div>`)
  })

  test("should not show an error for ERB content", () => {
    assertNoOffenses(`<div role="<%= role %>"></div>`)
  })

  test("should not show an error for static and ERB content", () => {
    assertNoOffenses(`<div role="invalid-role-<%= role %>"></div>`)
  })

  test.each(["&#105;mg", "&#x69;mg", "&#X69;mg", "img&Tab;button"])("should not show an error for character references in %s", (role) => {
    assertNoOffenses(`<div role="${role}"></div>`)
  })

  test("should show the decoded role for an invalid role with a character reference", () => {
    expectOffense("The `role` attribute must be a valid ARIA role. Role `buton` is not recognized.")

    assertOffenses('<div role="&#98;uton"></div>')
  })

  test("should keep an unknown named character reference as written", () => {
    expectOffense("The `role` attribute must be a valid ARIA role. Role `&unknown;` is not recognized.")

    assertOffenses('<div role="&unknown;"></div>')
  })

  describe("ActionView tag helpers", () => {
    test("passes for tag.div with a valid role", () => {
      assertNoOffenses('<%= tag.div role: "button" %>')
    })

    test("fails for tag.div with an invalid role", () => {
      expectOffense("The `role` attribute must be a valid ARIA role. Role `buton` is not recognized.")

      assertOffenses('<%= tag.div role: "buton" %>')
    })

    test("fails for content_tag with an invalid role", () => {
      expectOffense("The `role` attribute must be a valid ARIA role. Role `buton` is not recognized.")

      assertOffenses('<%= content_tag :div, "content", role: "buton" %>')
    })

    test("passes for a dynamic role, which can't be resolved statically", () => {
      assertNoOffenses('<%= tag.div role: role_name %>')
    })

    test("passes for a nil role, which ActionView omits entirely", () => {
      assertNoOffenses('<%= tag.div role: nil %>')
    })

    test("passes for an interpolated role", () => {
      assertNoOffenses('<%= tag.div role: "but#{suffix}" %>')
    })

    test.each([
      '<%= tag.div role: "&#105;mg" %>',
      '<%= tag.div "role" => "&#105;mg" %>',
      '<div <%= tag.attributes role: "&#105;mg" %>></div>',
      '<%= tag.div role: "&#105;" "mg" %>',
      '<div <%= tag.attributes role: "&#105;" "mg" %>></div>',
    ])("does not decode character references in %j", (source) => {
      expectOffense("The `role` attribute must be a valid ARIA role. Role `&#105;mg` is not recognized.")

      assertOffenses(source)
    })
  })
})
