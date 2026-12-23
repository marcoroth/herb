import { describe, test } from "vitest"

import { A11yAvoidGenericLinkTextRule } from "../../../src/rules/a11y-avoid-generic-link-text.js"
import { createBrowserRuleTest } from "../support/browser-rule-test.js"

const config = { linter: { rules: { "a11y-avoid-generic-link-text": { environments: ["browser"] } } } } as any
const { expectNoOffenses, expectWarning, assertOffenses } = createBrowserRuleTest(A11yAvoidGenericLinkTextRule, { config })

describe.each([
  ["without a source location", ""],
  ["with a source location", ' data-herb-source="app/views/posts/_card.html.erb:8:3"'],
])("a11y-avoid-generic-link-text in the browser %s", (_name, source) => {
  test("fails for a link with generic text", () => {
    expectWarning('Avoid using generic link text such as "Learn more". Screen reader users often navigate by links, and generic text like "Read more", "Learn more", "Click here", "More", "Link", or "Here" is not meaningful out of context.')

    assertOffenses(`<a href="/pricing"${source}>Learn more</a>`)
  })

  test("passes for an aria-label containing the visible text", () => {
    expectNoOffenses(`<a href="/pricing"${source} aria-label="Learn&nbsp;more about pricing">Learn&nbsp;more</a>`)
  })

  test("fails for a mismatched aria-label", () => {
    expectWarning('The `aria-label` of a link with generic text such as "Learn more" should contain that text. Speech input users activate links by saying the visible text, so WCAG 2.5.3 (Label in Name) requires the accessible name to include it.')

    assertOffenses(`<a href="/pricing"${source} aria-label="Documentation">Learn more</a>`)
  })

  test("does not decode an aria-label the browser already decoded", () => {
    expectWarning('The `aria-label` of a link with generic text such as "Learn more" should contain that text. Speech input users activate links by saying the visible text, so WCAG 2.5.3 (Label in Name) requires the accessible name to include it.')

    assertOffenses(`<a href="/pricing"${source} aria-label="Learn&amp;nbsp;more about pricing">Learn more</a>`)
  })

  test.each([
    `<a href="/pricing"${source}>Learn&amp;nbsp;more</a>`,
    `<a href="/pricing"${source}><span>Learn&amp;nbsp;more</span></a>`,
    `<a href="/pricing"${source} aria-label="Learn&amp;nbsp;more about pricing">Learn&amp;nbsp;more</a>`,
  ])("does not decode link text the browser already decoded %j", (markup) => {
    expectNoOffenses(markup)
  })
})
