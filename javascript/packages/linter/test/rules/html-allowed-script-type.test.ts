import { describe, test } from "vitest"
import { HTMLAllowedScriptTypeRule } from "../../src/rules/html-allowed-script-type.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(HTMLAllowedScriptTypeRule)

describe("html-allowed-script-type", () => {
  test("passes when type attribute is blank", () => {
    assertNoOffenses('<script></script>')
  })

  test("fails when type attribute has no value", () => {
    expectOffense('Avoid using an empty `type` attribute on the `<script>` tag. Either set a valid type or remove the attribute entirely.')

    assertOffenses('<script type></script>')
  })

  test("fails when type attribute has empty value", () => {
    expectOffense('Avoid using an empty `type` attribute on the `<script>` tag. Either set a valid type or remove the attribute entirely.')

    assertOffenses('<script type=""></script>')
  })

  test("passes when type is text/javascript", () => {
    assertNoOffenses('<script type="text/javascript"></script>')
  })

  test("passes when type is module", () => {
    assertNoOffenses('<script type="module"></script>')
  })

  test("passes when type is importmap", () => {
    assertNoOffenses('<script type="importmap"></script>')
  })

  test("passes when type is speculationrules", () => {
    assertNoOffenses('<script type="speculationrules"></script>')
  })

  test("passes when type is application/ld+json", () => {
    assertNoOffenses('<script type="application/ld+json"></script>')
  })

  test("passes for script tag with ERB in type attribute", () => {
    assertNoOffenses('<script type="<%= script_type %>"></script>')
  })

  test("fails when type is not allowed", () => {
    expectOffense('Avoid using `text/yavascript` as the `type` attribute for the `<script>` tag. Must be one of: `text/javascript`, `module`, `importmap`, `speculationrules`, `application/ld+json` or blank.')

    assertOffenses('<script type="text/yavascript"></script>')
  })

  test("ignores non-script tags", () => {
    assertNoOffenses('<input type="text">')
  })
})
