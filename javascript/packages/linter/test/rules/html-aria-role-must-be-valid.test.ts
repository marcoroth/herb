import { describe, it } from "vitest"
import { HTMLAriaRoleMustBeValidRule } from "../../src/rules/html-aria-role-must-be-valid.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectWarning, assertOffenses } = createLinterTest(HTMLAriaRoleMustBeValidRule)

describe("html-aria-role-must-be-valid", () => {
  it("should not show an error for valid attributes", () => {
    expectNoOffenses('<div role="button">Click Me</div>')
  })

  it("should not show an error for the meter role", () => {
    expectNoOffenses('<div role="meter" aria-valuenow="3" aria-valuemin="0" aria-valuemax="10" aria-label="Used"></div>')
  })

  it.each([
    "application", "blockquote", "caption", "code", "deletion", "emphasis", "generic", "insertion",
    "meter", "paragraph", "strong", "subscript", "superscript", "time",
  ])("should not show an error for the ARIA 1.2 role %s", (role) => {
    expectNoOffenses(`<div role="${role}"></div>`)
  })

  it.each([
    "comment", "image", "mark", "sectionfooter", "sectionheader", "suggestion",
  ])("should not show an error for the ARIA 1.3 role %s", (role) => {
    expectNoOffenses(`<div role="${role}"></div>`)
  })

  it.each([
    "doc-abstract", "doc-biblioentry", "doc-chapter", "doc-endnote", "doc-noteref", "doc-pagebreak", "doc-toc",
  ])("should not show an error for the DPub role %s", (role) => {
    expectNoOffenses(`<div role="${role}"></div>`)
  })

  it("should not show an error for a fallback role list", () => {
    expectNoOffenses('<div role="generic img"></div>')
  })

  it("should not show an error for a padded role", () => {
    expectNoOffenses('<div role=" button "></div>')
  })

  it("should show an error for an unknown role in a fallback role list", () => {
    expectWarning("The `role` attribute must be a valid ARIA role. Role `foo` is not recognized.")

    assertOffenses('<div role="foo generic"></div>')
  })

  it("should show an error for every unknown role in a fallback role list", () => {
    expectWarning("The `role` attribute must be a valid ARIA role. Role `buton` is not recognized.")
    expectWarning("The `role` attribute must be a valid ARIA role. Role `lnk` is not recognized.")

    assertOffenses('<div role="buton lnk"></div>')
  })

  it("should not show an error for an uppercase role", () => {
    expectNoOffenses('<div role="IMG"></div>')
  })

  it("should show an error for a Kelvin sign in place of the k in role=link", () => {
    expectWarning("The `role` attribute must be a valid ARIA role. Role `lin\u212a` is not recognized.")

    assertOffenses('<div role="lin\u212a"></div>')
  })

  it("should show an error for roles separated by a non-breaking space", () => {
    expectWarning("The `role` attribute must be a valid ARIA role. Role `button\u00a0link` is not recognized.")

    assertOffenses('<div role="button\u00a0link"></div>')
  })

  it("should show an error for an invalid attrbute", () => {
    expectWarning("The `role` attribute must be a valid ARIA role. Role `invalid-role` is not recognized.")

    assertOffenses(`<div role="invalid-role"></div>`)
  })

  it("should not show an error for ERB content", () => {
    expectNoOffenses(`<div role="<%= role %>"></div>`)
  })

  it("should not show an error for static and ERB content", () => {
    expectNoOffenses(`<div role="invalid-role-<%= role %>"></div>`)
  })

  it.each(["&#105;mg", "&#x69;mg", "&#X69;mg", "img&Tab;button"])("should not show an error for character references in %s", (role) => {
    expectNoOffenses(`<div role="${role}"></div>`)
  })

  it("should show the decoded role for an invalid role with a character reference", () => {
    expectWarning("The `role` attribute must be a valid ARIA role. Role `buton` is not recognized.")

    assertOffenses('<div role="&#98;uton"></div>')
  })

  it("should keep an unknown named character reference as written", () => {
    expectWarning("The `role` attribute must be a valid ARIA role. Role `&unknown;` is not recognized.")

    assertOffenses('<div role="&unknown;"></div>')
  })

  describe("ActionView tag helpers", () => {
    it("passes for tag.div with a valid role", () => {
      expectNoOffenses('<%= tag.div role: "button" %>')
    })

    it("fails for tag.div with an invalid role", () => {
      expectWarning("The `role` attribute must be a valid ARIA role. Role `buton` is not recognized.")

      assertOffenses('<%= tag.div role: "buton" %>')
    })

    it("fails for content_tag with an invalid role", () => {
      expectWarning("The `role` attribute must be a valid ARIA role. Role `buton` is not recognized.")

      assertOffenses('<%= content_tag :div, "content", role: "buton" %>')
    })

    it("passes for a dynamic role, which can't be resolved statically", () => {
      expectNoOffenses('<%= tag.div role: role_name %>')
    })

    it("passes for a nil role, which ActionView omits entirely", () => {
      expectNoOffenses('<%= tag.div role: nil %>')
    })

    it("passes for an interpolated role", () => {
      expectNoOffenses('<%= tag.div role: "but#{suffix}" %>')
    })

    it.each([
      '<%= tag.div role: "&#105;mg" %>',
      '<%= tag.div "role" => "&#105;mg" %>',
      '<div <%= tag.attributes role: "&#105;mg" %>></div>',
      '<%= tag.div role: "&#105;" "mg" %>',
      '<div <%= tag.attributes role: "&#105;" "mg" %>></div>',
    ])("does not decode character references in %j", (source) => {
      expectWarning("The `role` attribute must be a valid ARIA role. Role `&#105;mg` is not recognized.")

      assertOffenses(source)
    })
  })
})
