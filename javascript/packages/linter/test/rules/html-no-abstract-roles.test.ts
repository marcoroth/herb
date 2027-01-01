import { describe, test } from "vitest"
import { HTMLNoAbstractRolesRule } from "../../src/rules/html-no-abstract-roles.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectWarning, assertOffenses } = createLinterTest(HTMLNoAbstractRolesRule)

describe("html-no-abstract-roles", () => {
  test("passes for valid role attribute", () => {
    expectNoOffenses('<div role="button">Push it</div>')
  })

  test("passes for valid landmark role", () => {
    expectNoOffenses('<nav role="navigation">Menu</nav>')
  })

  test("passes for multiple valid roles", () => {
    expectNoOffenses('<div role="button"></div><div role="alert"></div>')
  })

  test("passes for element without role", () => {
    expectNoOffenses('<div>Hello</div>')
  })

  test("passes for a fallback role list without abstract roles", () => {
    expectNoOffenses('<div role="region navigation">Content</div>')
  })

  test("fails for an abstract role in a fallback role list", () => {
    expectWarning('The `role` attribute must not use abstract ARIA role `section`. Abstract roles are not meant to be used directly.')

    assertOffenses('<div role="section region">Content</div>')
  })

  test("fails for a padded abstract role", () => {
    expectWarning('The `role` attribute must not use abstract ARIA role `command`. Abstract roles are not meant to be used directly.')

    assertOffenses('<div role=" command ">Content</div>')
  })

  test("fails for abstract role: command", () => {
    expectWarning('The `role` attribute must not use abstract ARIA role `command`. Abstract roles are not meant to be used directly.')

    assertOffenses('<div role="command">Content</div>')
  })

  test("fails for abstract role: composite", () => {
    expectWarning('The `role` attribute must not use abstract ARIA role `composite`. Abstract roles are not meant to be used directly.')

    assertOffenses('<div role="composite">Content</div>')
  })

  test("fails for abstract role: input", () => {
    expectWarning('The `role` attribute must not use abstract ARIA role `input`. Abstract roles are not meant to be used directly.')

    assertOffenses('<div role="input">Content</div>')
  })

  test("fails for abstract role: landmark", () => {
    expectWarning('The `role` attribute must not use abstract ARIA role `landmark`. Abstract roles are not meant to be used directly.')

    assertOffenses('<div role="landmark">Content</div>')
  })

  test("fails for abstract role: range", () => {
    expectWarning('The `role` attribute must not use abstract ARIA role `range`. Abstract roles are not meant to be used directly.')

    assertOffenses('<div role="range">Content</div>')
  })

  test("fails for abstract role: roletype", () => {
    expectWarning('The `role` attribute must not use abstract ARIA role `roletype`. Abstract roles are not meant to be used directly.')

    assertOffenses('<div role="roletype">Content</div>')
  })

  test("fails for abstract role: section", () => {
    expectWarning('The `role` attribute must not use abstract ARIA role `section`. Abstract roles are not meant to be used directly.')

    assertOffenses('<div role="section">Content</div>')
  })

  test("fails for abstract role: sectionhead", () => {
    expectWarning('The `role` attribute must not use abstract ARIA role `sectionhead`. Abstract roles are not meant to be used directly.')

    assertOffenses('<div role="sectionhead">Content</div>')
  })

  test("fails for abstract role: select", () => {
    expectWarning('The `role` attribute must not use abstract ARIA role `select`. Abstract roles are not meant to be used directly.')

    assertOffenses('<div role="select">Content</div>')
  })

  test("fails for abstract role: structure", () => {
    expectWarning('The `role` attribute must not use abstract ARIA role `structure`. Abstract roles are not meant to be used directly.')

    assertOffenses('<div role="structure">Content</div>')
  })

  test("fails for abstract role: widget", () => {
    expectWarning('The `role` attribute must not use abstract ARIA role `widget`. Abstract roles are not meant to be used directly.')

    assertOffenses('<div role="widget">Content</div>')
  })

  test("fails for abstract role: window", () => {
    expectWarning('The `role` attribute must not use abstract ARIA role `window`. Abstract roles are not meant to be used directly.')

    assertOffenses('<div role="window">Hello, world!</div>')
  })

  test("handles uppercase abstract role", () => {
    expectWarning('The `role` attribute must not use abstract ARIA role `WINDOW`. Abstract roles are not meant to be used directly.')

    assertOffenses('<div role="WINDOW">Content</div>')
  })

  test("handles mixed case abstract role", () => {
    expectWarning('The `role` attribute must not use abstract ARIA role `Widget`. Abstract roles are not meant to be used directly.')

    assertOffenses('<div role="Widget">Content</div>')
  })

  test.each(["&#119;idget", "&#x77;idget", "&#X77;idget", "button&Tab;widget"])("fails for an abstract role with character references in %s", (role) => {
    expectWarning("The `role` attribute must not use abstract ARIA role `widget`. Abstract roles are not meant to be used directly.")

    assertOffenses(`<div role="${role}">Content</div>`)
  })

  describe("ActionView tag helpers", () => {
    test("passes for tag.div with a concrete role", () => {
      expectNoOffenses('<%= tag.div role: "button" %>')
    })

    test("fails for tag.div with an abstract role", () => {
      expectWarning("The `role` attribute must not use abstract ARIA role `widget`. Abstract roles are not meant to be used directly.")

      assertOffenses('<%= tag.div role: "widget" %>')
    })

    test("fails for content_tag with an abstract role", () => {
      expectWarning("The `role` attribute must not use abstract ARIA role `widget`. Abstract roles are not meant to be used directly.")

      assertOffenses('<%= content_tag :div, "content", role: "widget" %>')
    })

    test("passes for a dynamic role, which can't be resolved statically", () => {
      expectNoOffenses('<%= tag.div role: role_name %>')
    })

    test("passes for a nil role, which ActionView omits entirely", () => {
      expectNoOffenses('<%= tag.div role: nil %>')
    })

    test("passes for an interpolated role", () => {
      expectNoOffenses('<%= tag.div role: "widg#{suffix}" %>')
    })

    test.each([
      '<%= tag.div role: "&#119;idget" %>',
      '<%= tag.div "role" => "&#119;idget" %>',
      '<div <%= tag.attributes role: "&#119;idget" %>></div>',
      '<%= tag.div role: "&#119;" "idget" %>',
      '<div <%= tag.attributes role: "&#119;" "idget" %>></div>',
    ])("does not decode character references in %j", (source) => {
      expectNoOffenses(source)
    })
  })
})
