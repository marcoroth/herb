import { describe, test } from "vitest"

import { HTMLAnchorRequireHrefRule } from "../../../src/rules/html-anchor-require-href.js"
import { createBrowserRuleTest } from "../support/browser-rule-test.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createBrowserRuleTest(HTMLAnchorRequireHrefRule)

describe("html-anchor-require-href in the browser", () => {
  test("passes for an anchor the page rendered with an href", () => {
    assertNoOffenses(`<a href="/">Home</a>`)
  })

  test("fails for an anchor that rendered without one", () => {
    expectOffense(`Add an \`href\` attribute to \`<a>\` so it is exposed as a link. Links should navigate somewhere. If you need a clickable element without navigation, use a \`<button>\` instead.`)

    assertOffenses(`<a>Home</a>`)
  })
})
