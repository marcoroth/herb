import { describe, test } from "vitest"
import { A11yAvoidGenericLinkTextRule } from "../../src/rules/a11y-avoid-generic-link-text.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectWarning, assertOffenses } = createLinterTest(A11yAvoidGenericLinkTextRule)

describe("a11y-avoid-generic-link-text", () => {
  test("passes for link with descriptive text", () => {
    expectNoOffenses('<a href="github.com/about">Learn more about GitHub</a>')
  })

  test("passes for link with aria-label", () => {
    expectNoOffenses('<a aria-label="Learn more about GitHub" href="github.com/about">Learn more</a>')
  })

  test("passes for link with aria-label containing normalized visible text", () => {
    expectNoOffenses('<a aria-label="GitHub: LEARN MORE!" href="github.com/about">  Learn more  </a>')
  })

  test.each([
    'aria-label="Learn&nbsp;more about pricing"',
    'aria-label="Learn&#x20;more about pricing"',
    'aria-label="Learn&#X20;more about pricing"',
    'aria-label="Learn&#32;more about pricing"',
  ])("passes for link with %s", (attribute) => {
    expectNoOffenses(`<a ${attribute} href="/pricing">Learn more</a>`)
  })

  test.each([
    'aria-label="Learn more 关于价格"',
    'aria-label="Learn more о ценах"',
  ])("passes for link with non-Latin descriptive %s", (attribute) => {
    expectNoOffenses(`<a ${attribute} href="/pricing">Learn more</a>`)
  })

  test("fails for link with mismatched aria-label", () => {
    expectWarning('The `aria-label` of a link with generic text such as "Learn more" should contain that text. Speech input users activate links by saying the visible text, so WCAG 2.5.3 (Label in Name) requires the accessible name to include it.')

    assertOffenses('<a href="/guide" aria-label="Documentation">Learn more</a>')
  })

  test.each([
    ["Where to find us", "Here"],
    ["LinkedIn profile", "Link"],
    ["Baltimore office", "More"],
    ["Spread more joy", "Read more"],
    ["Linkö profile", "Link"],
  ])("fails for aria-label %j that only contains %j inside another word", (label, text) => {
    expectWarning(`The \`aria-label\` of a link with generic text such as "${text}" should contain that text. Speech input users activate links by saying the visible text, so WCAG 2.5.3 (Label in Name) requires the accessible name to include it.`)

    assertOffenses(`<a href="/guide" aria-label="${label}">${text}</a>`)
  })

  test.each(['aria-label=""', 'aria-label="   "', 'aria-label="&nbsp;"', "aria-label"])("fails for link with empty %s", (attribute) => {
    expectWarning('Avoid using generic link text such as "Learn more". Screen reader users often navigate by links, and generic text like "Read more", "Learn more", "Click here", "More", "Link", or "Here" is not meaningful out of context.')

    assertOffenses(`<a href="/guide" ${attribute}>Learn more</a>`)
  })

  test.each([
    ["Learn more", "Learn more"],
    ["Click here!", "Click here"],
    ["Read more", "More"],
  ])("fails for generic aria-label %j on link with %j", (label, text) => {
    expectWarning(`Avoid using generic link text such as "${text}". Screen reader users often navigate by links, and generic text like "Read more", "Learn more", "Click here", "More", "Link", or "Here" is not meaningful out of context.`)

    assertOffenses(`<a href="/guide" aria-label="${label}">${text}</a>`)
  })

  test("passes for link with dynamic aria-label", () => {
    expectNoOffenses('<a aria-label="<%= label_text %>" href="github.com/about">Learn more</a>')
  })

  test("passes for link with partially dynamic aria-label", () => {
    expectNoOffenses('<a aria-label="Documentation for <%= project %>" href="/guide">Learn more</a>')
  })

  test("passes for link with aria-labelledby", () => {
    expectNoOffenses('<a aria-labelledby="desc" href="github.com/about">Learn more</a>')
  })

  test("passes for link with dynamic aria-labelledby", () => {
    expectNoOffenses('<a aria-labelledby="<%= description_id %>" href="github.com/about">Learn more</a>')
  })

  test.each(['aria-labelledby=""', 'aria-labelledby="  "', "aria-labelledby"])("fails for link with empty %s", (attribute) => {
    expectWarning('Avoid using generic link text such as "Learn more". Screen reader users often navigate by links, and generic text like "Read more", "Learn more", "Click here", "More", "Link", or "Here" is not meaningful out of context.')

    assertOffenses(`<a href="/guide" ${attribute}>Learn more</a>`)
  })

  test("passes for link with ERB content", () => {
    expectNoOffenses('<a href="github.com/about"><%= link_text %></a>')
  })

  test("passes for link with ERB content inside a nested element", () => {
    expectNoOffenses('<a href="github.com/about"><span><%= link_text %></span></a>')
  })

  test("passes for generic text completed by a nested element", () => {
    expectNoOffenses('<a href="/pricing">Read more<span class="sr-only"> about pricing</span></a>')
  })

  test("fails for generic text inside a nested element", () => {
    expectWarning('Avoid using generic link text such as "Learn more". Screen reader users often navigate by links, and generic text like "Read more", "Learn more", "Click here", "More", "Link", or "Here" is not meaningful out of context.')

    assertOffenses('<a href="/guide"><span>Learn more</span></a>')
  })

  test("fails for generic text inside a nested element with mismatched aria-label", () => {
    expectWarning('The `aria-label` of a link with generic text such as "Learn more" should contain that text. Speech input users activate links by saying the visible text, so WCAG 2.5.3 (Label in Name) requires the accessible name to include it.')

    assertOffenses('<a href="/guide" aria-label="Documentation"><span>Learn more</span></a>')
  })

  test("fails for generic text written with character references", () => {
    expectWarning('Avoid using generic link text such as "Learn&nbsp;more". Screen reader users often navigate by links, and generic text like "Read more", "Learn more", "Click here", "More", "Link", or "Here" is not meaningful out of context.')

    assertOffenses('<a href="/guide">Learn&nbsp;more</a>')
  })

  test.each([
    '<a href="/pricing">Learn more<% if show_topic %> about pricing<% end %></a>',
    '<a href="/pricing"><span>Learn more</span><% if show_topic %> about pricing<% end %></a>',
    '<a href="/pricing">Learn more<% topics.each do |topic| %> about <%= topic %><% end %></a>',
  ])("passes for link with ERB control flow in its text %j", (source) => {
    expectNoOffenses(source)
  })

  test("fails for generic text next to an ERB comment", () => {
    expectWarning('Avoid using generic link text such as "Learn more". Screen reader users often navigate by links, and generic text like "Read more", "Learn more", "Click here", "More", "Link", or "Here" is not meaningful out of context.')

    assertOffenses('<a href="/guide">Learn more<%# TODO: name the guide %></a>')
  })

  test.each([
    '<a href="/pricing">Learn more<span hidden> about pricing</span></a>',
    '<a href="/pricing">Learn more<span hidden="until-found"> about pricing</span></a>',
    '<a href="/pricing">Learn more<span aria-hidden="true"> about pricing</span></a>',
    '<a href="/pricing">Learn more<span aria-hidden="TRUE"> about pricing</span></a>',
    '<a href="/pricing">Learn more<span hidden><%= topic %></span></a>',
    '<a href="/pricing">Learn more<%= tag.span " about pricing", hidden: true %></a>',
  ])("fails for generic text followed by hidden text %j", (source) => {
    expectWarning('Avoid using generic link text such as "Learn more". Screen reader users often navigate by links, and generic text like "Read more", "Learn more", "Click here", "More", "Link", or "Here" is not meaningful out of context.')

    assertOffenses(source)
  })

  test.each([
    '<a href="/pricing">Learn more<script type="application/json">{"topic":"pricing"}</script></a>',
    '<a href="/pricing">Learn more<script><%= topic.to_json %></script></a>',
    '<a href="/pricing">Learn more<style>.pricing { color: red }</style></a>',
    '<a href="/pricing">Learn more<template> about pricing</template></a>',
    '<a href="/pricing">Learn more<%= javascript_tag "track(\'pricing\')" %></a>',
  ])("fails for generic text followed by non-rendered content %j", (source) => {
    expectWarning('Avoid using generic link text such as "Learn more". Screen reader users often navigate by links, and generic text like "Read more", "Learn more", "Click here", "More", "Link", or "Here" is not meaningful out of context.')

    assertOffenses(source)
  })

  test.each([
    '<a href="/pricing">Learn more<span aria-hidden="false"> about pricing</span></a>',
    '<a href="/pricing">Learn more<%= tag.span " about pricing", hidden: false %></a>',
  ])("passes for generic text followed by visible text %j", (source) => {
    expectNoOffenses(source)
  })

  test("passes for link with no text", () => {
    expectNoOffenses('<a href="github.com/about"></a>')
  })

  test("passes for non-link element with banned text", () => {
    expectNoOffenses('<span>Click here</span>')
  })

  test("fails for link with 'Learn more'", () => {
    expectWarning('Avoid using generic link text such as "Learn more". Screen reader users often navigate by links, and generic text like "Read more", "Learn more", "Click here", "More", "Link", or "Here" is not meaningful out of context.')

    assertOffenses('<a href="github.com/about">Learn more</a>')
  })

  test("fails for link with 'Read more'", () => {
    expectWarning('Avoid using generic link text such as "Read more". Screen reader users often navigate by links, and generic text like "Read more", "Learn more", "Click here", "More", "Link", or "Here" is not meaningful out of context.')

    assertOffenses('<a href="github.com/about">Read more</a>')
  })

  test("fails for link with 'Click here'", () => {
    expectWarning('Avoid using generic link text such as "Click here". Screen reader users often navigate by links, and generic text like "Read more", "Learn more", "Click here", "More", "Link", or "Here" is not meaningful out of context.')

    assertOffenses('<a href="github.com/new">Click here</a>')
  })

  test("fails for link with 'More'", () => {
    expectWarning('Avoid using generic link text such as "More". Screen reader users often navigate by links, and generic text like "Read more", "Learn more", "Click here", "More", "Link", or "Here" is not meaningful out of context.')

    assertOffenses('<a href="github.com">More</a>')
  })

  test("fails for link with 'Link'", () => {
    expectWarning('Avoid using generic link text such as "Link". Screen reader users often navigate by links, and generic text like "Read more", "Learn more", "Click here", "More", "Link", or "Here" is not meaningful out of context.')

    assertOffenses('<a href="github.com">Link</a>')
  })

  test("fails for link with 'Here'", () => {
    expectWarning('Avoid using generic link text such as "Here". Screen reader users often navigate by links, and generic text like "Read more", "Learn more", "Click here", "More", "Link", or "Here" is not meaningful out of context.')

    assertOffenses('<a href="github.com">Here</a>')
  })

  test("fails for link with case-insensitive banned text", () => {
    expectWarning('Avoid using generic link text such as "CLICK HERE". Screen reader users often navigate by links, and generic text like "Read more", "Learn more", "Click here", "More", "Link", or "Here" is not meaningful out of context.')

    assertOffenses('<a href="github.com/new">CLICK HERE</a>')
  })

  test("fails for link with extra whitespace in banned text", () => {
    expectWarning('Avoid using generic link text such as "Learn more". Screen reader users often navigate by links, and generic text like "Read more", "Learn more", "Click here", "More", "Link", or "Here" is not meaningful out of context.')

    assertOffenses('<a href="github.com/about">  Learn more  </a>')
  })

  test("fails for link_to with generic text", () => {
    expectWarning('Avoid using generic link text such as "More". Screen reader users often navigate by links, and generic text like "Read more", "Learn more", "Click here", "More", "Link", or "Here" is not meaningful out of context.')

    assertOffenses('<%= link_to "More", root_path %>')
  })

  test("fails for link_to with 'Click here'", () => {
    expectWarning('Avoid using generic link text such as "Click here". Screen reader users often navigate by links, and generic text like "Read more", "Learn more", "Click here", "More", "Link", or "Here" is not meaningful out of context.')

    assertOffenses('<%= link_to "Click here", "#" %>')
  })

  test("passes for link_to with descriptive text", () => {
    expectNoOffenses('<%= link_to "Learn more about GitHub", root_path %>')
  })

  test.each([
    '<a href="/pricing" <%= tag.attributes "aria-label": "Learn&nbsp;more about pricing" %>>Learn more</a>',
    '<a href="/pricing" <%= tag.attributes "aria-label": "Learn&nbsp;" "more about pricing" %>>Learn more</a>',
    '<a href="/pricing" <%= tag.attributes aria: { label: "Learn&nbsp;more about pricing" } %>>Learn more</a>',
    '<a href="/pricing" <%= tag.attributes aria: { label: "Learn&nbsp;" "more about pricing" } %>>Learn more</a>',
  ])("does not decode character references in a tag.attributes aria-label %j", (source) => {
    expectWarning('The `aria-label` of a link with generic text such as "Learn more" should contain that text. Speech input users activate links by saying the visible text, so WCAG 2.5.3 (Label in Name) requires the accessible name to include it.')

    assertOffenses(source)
  })

  test("passes for tag.attributes with an aria-label containing the visible text", () => {
    expectNoOffenses('<a href="/pricing" <%= tag.attributes "aria-label": "Learn more about pricing" %>>Learn more</a>')
  })

  test("passes for link_to with aria-label string key", () => {
    expectNoOffenses('<%= link_to "More", root_path, "aria-label": "Learn more about GitHub" %>')
  })

  test("passes for link_to with aria hash label", () => {
    expectNoOffenses('<%= link_to "More", root_path, aria: { label: "Learn more about GitHub" } %>')
  })

  test("passes for link_to with dynamic aria-label", () => {
    expectNoOffenses('<%= link_to "More", root_path, aria: { label: label_text } %>')
  })

  describe.each([
    ["aria hash", (value: string) => `aria: { label: ${value} }`],
    ["string key", (value: string) => `"aria-label": ${value}`],
  ] as const)("link_to with %s", (_name, attribute) => {
    test("fails for a mismatched static aria-label", () => {
      expectWarning('The `aria-label` of a link with generic text such as "Learn more" should contain that text. Speech input users activate links by saying the visible text, so WCAG 2.5.3 (Label in Name) requires the accessible name to include it.')

      assertOffenses(`<%= link_to "Learn more", root_path, ${attribute('"Documentation"')} %>`)
    })

    test("fails for a static aria-label that is itself generic", () => {
      expectWarning('Avoid using generic link text such as "Click here". Screen reader users often navigate by links, and generic text like "Read more", "Learn more", "Click here", "More", "Link", or "Here" is not meaningful out of context.')

      assertOffenses(`<%= link_to "Click here", root_path, ${attribute('"Click here"')} %>`)
    })

    test("does not decode character references in a static aria-label", () => {
      expectWarning('The `aria-label` of a link with generic text such as "Learn more" should contain that text. Speech input users activate links by saying the visible text, so WCAG 2.5.3 (Label in Name) requires the accessible name to include it.')

      assertOffenses(`<%= link_to "Learn more", root_path, ${attribute('"Learn&nbsp;more about pricing"')} %>`)
    })

    test("passes for a static aria-label containing the visible text", () => {
      expectNoOffenses(`<%= link_to "Learn more", root_path, ${attribute('"LEARN MORE about GitHub"')} %>`)
    })

    test.each(["label_text", '"Documentation for #{project}"'])("passes for dynamic aria-label %s", (value) => {
      expectNoOffenses(`<%= link_to "Learn more", root_path, ${attribute(value)} %>`)
    })
  })

  test.each(['aria: { labelledby: "desc" }', '"aria-labelledby": "desc"'])("passes for link_to with %s", (attribute) => {
    expectNoOffenses(`<%= link_to "Learn more", root_path, ${attribute} %>`)
  })

  test("fails for link_to block form with generic text", () => {
    expectWarning('Avoid using generic link text such as "Read more". Screen reader users often navigate by links, and generic text like "Read more", "Learn more", "Click here", "More", "Link", or "Here" is not meaningful out of context.')

    assertOffenses('<%= link_to root_path do %>Read more<% end %>')
  })

  test("passes for link_to block form with descriptive text", () => {
    expectNoOffenses('<%= link_to root_path do %>Read more about GitHub<% end %>')
  })

  test.each([
    '<%= link_to "Learn&nbsp;more", root_path %>',
    '<a href="/guide"><%= tag.span "Learn&nbsp;more" %></a>',
  ])("does not decode character references in a Ruby string %j", (source) => {
    expectNoOffenses(source)
  })

  test.each([
    '<%= link_to root_path do %>Learn&nbsp;more<% end %>',
    '<a href="/guide"><%= content_tag :span do %>Learn&nbsp;more<% end %></a>',
  ])("decodes character references in a block body %j", (source) => {
    expectWarning('Avoid using generic link text such as "Learn&nbsp;more". Screen reader users often navigate by links, and generic text like "Read more", "Learn more", "Click here", "More", "Link", or "Here" is not meaningful out of context.')

    assertOffenses(source)
  })
})
