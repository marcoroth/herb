import dedent from "dedent"
import { describe, expect, test } from "vitest"

import { Herb } from "@herb-tools/node-wasm"
import { Linter } from "../../src/linter.js"
import { A11yNoAriaLabelMisuseRule } from "../../src/rules/a11y-no-aria-label-misuse.js"
import { A11yNoHeadingLabelOverrideRule } from "../../src/rules/a11y-no-heading-label-override.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(A11yNoHeadingLabelOverrideRule)

function expectOverride(source: string, attribute = "aria-label", element = "<h1>"): void {
  expectOffense(`The \`${attribute}\` attribute on \`${element}\` replaces the heading's content for assistive technologies. Use visible text content instead.`)
  assertOffenses(source, { framework: "actionview" })
}

describe("a11y-no-heading-label-override", () => {
  test("passes for headings without a label", () => {
    assertNoOffenses("<h1>Page title</h1>")
    assertNoOffenses('<h1 id="title" class="large">Page title</h1>')
    assertNoOffenses('<div role="heading" aria-level="2">Section</div>')
  })

  test.each(["h1", "h2", "h3", "h4", "h5", "h6"])("fails for %s with aria-label and content", (tagName) => {
    expectOverride(`<${tagName} aria-label="Other title">Page title</${tagName}>`, "aria-label", `<${tagName}>`)
  })

  test("fails for uppercase tag and attribute names", () => {
    expectOverride('<H1 ARIA-LABEL="Other title">Page title</H1>')
  })

  test("reports the location of the attribute", () => {
    expectOffense("The `aria-label` attribute on `<h1>` replaces the heading's content for assistive technologies. Use visible text content instead.", { line: 2, column: 2 })

    assertOffenses(dedent`
      <h1
        aria-label="Other title"
      >Page title</h1>
    `)
  })

  test("fails for aria-labelledby that references another element", () => {
    expectOverride('<h1 aria-labelledby="other">Page title</h1>', "aria-labelledby")
    expectOverride('<h1 id="title" aria-labelledby="other">Page title</h1>', "aria-labelledby")
    expectOverride('<h1 id="title" aria-labelledby="title-suffix">Page title</h1>', "aria-labelledby")
  })

  test("fails for a dynamic aria-labelledby on a heading without an id", () => {
    expectOverride('<h1 aria-labelledby="<%= other_id %>">Page title</h1>', "aria-labelledby")
  })

  test("passes for aria-labelledby that includes the heading itself", () => {
    assertNoOffenses('<h1 id="title" aria-labelledby="title">Page title</h1>')
    assertNoOffenses('<h1 id="title" aria-labelledby="title status">Page title</h1>')
    assertNoOffenses('<h1 id="title" aria-labelledby="status\n title">Page title</h1>')
  })

  test("passes when aria-labelledby may reference the heading itself", () => {
    assertNoOffenses('<h1 id="<%= title_id %>" aria-labelledby="<%= title_id %> status">Page title</h1>')
    assertNoOffenses('<h1 id="title" aria-labelledby="<%= ids %>">Page title</h1>')
    assertNoOffenses('<h1 id="<%= title_id %>" aria-labelledby="status">Page title</h1>')
  })

  test("fails for aria-label next to an aria-labelledby that includes the heading itself", () => {
    expectOverride('<h1 id="title" aria-label="Other title" aria-labelledby="title status">Page title</h1>')
  })

  test("reports both attributes", () => {
    expectOffense("The `aria-label` attribute on `<h1>` replaces the heading's content for assistive technologies. Use visible text content instead.")
    expectOffense("The `aria-labelledby` attribute on `<h1>` replaces the heading's content for assistive technologies. Use visible text content instead.")

    assertOffenses('<h1 aria-label="Other title" aria-labelledby="other">Page title</h1>')
  })

  test("fails for a dynamic aria-label", () => {
    expectOverride('<h1 aria-label="<%= label %>">Page title</h1>')
  })

  test("passes for labels without a value", () => {
    assertNoOffenses("<h1 aria-label>Page title</h1>")
    assertNoOffenses('<h1 aria-label="">Page title</h1>')
    assertNoOffenses('<h1 aria-label="  ">Page title</h1>')
    assertNoOffenses('<h1 aria-labelledby="">Page title</h1>')
  })

  test("fails for elements with the heading role", () => {
    expectOverride('<div role="heading" aria-level="2" aria-label="Other">Section</div>', "aria-label", '<div role="heading">')
    expectOverride('<div role="HEADING" aria-label="Other">Section</div>', "aria-label", '<div role="heading">')
    expectOverride('<div role="unknown heading button" aria-label="Other">Section</div>', "aria-label", '<div role="heading">')
    expectOverride('<h2 role="heading" aria-label="Other">Section</h2>', "aria-label", "<h2>")
  })

  test("fails for headings without a recognized role", () => {
    expectOverride('<h1 role="" aria-label="Other title">Page title</h1>')
    expectOverride('<h1 role="unknown" aria-label="Other title">Page title</h1>')
  })

  test("passes when another role replaces the heading role", () => {
    assertNoOffenses('<h2 role="tab" aria-label="Other">Section</h2>')
    assertNoOffenses('<h2 role="doc-subtitle" aria-label="Other">Section</h2>')
    assertNoOffenses('<h2 role="tab heading" aria-label="Other">Section</h2>')
    assertNoOffenses('<div role="button heading" aria-label="Other">Section</div>')
  })

  test("decodes character references in the role", () => {
    assertNoOffenses('<h2 role="&#116;ab" aria-label="Other">Section</h2>')
    expectOverride('<div role="&#104;eading" aria-label="Other">Section</div>', "aria-label", '<div role="heading">')
  })

  test("passes for a dynamic role", () => {
    assertNoOffenses('<h2 role="<%= role %>" aria-label="Other">Section</h2>')
    assertNoOffenses('<div role="<%= role %>" aria-label="Other">Section</div>')
  })

  test("passes for elements that are not headings", () => {
    assertNoOffenses('<button aria-label="Close">X</button>')
    assertNoOffenses('<section aria-label="News"><h2>Latest</h2></section>')
  })

  test.each(["none", "presentation"])("leaves role %s to a11y-no-aria-label-misuse", (role) => {
    const linter = new Linter(Herb, [A11yNoAriaLabelMisuseRule, A11yNoHeadingLabelOverrideRule])
    const { offenses } = linter.lint(`<h1 role="${role}" aria-label="Other title">Page title</h1>`)

    expect(offenses.map(offense => offense.rule)).toEqual(["a11y-no-aria-label-misuse"])
  })

  test("passes for headings without accessible content", () => {
    assertNoOffenses('<h1 aria-label="Acme"></h1>')
    assertNoOffenses('<h1 aria-label="Acme">   </h1>')
    assertNoOffenses('<h1 aria-label="Acme">&nbsp;</h1>')
    assertNoOffenses('<h1 aria-label="Acme">&#160;&#xA0;</h1>')
    assertNoOffenses('<h1 aria-label="Acme"><svg><path d="M0 0"></path></svg></h1>')
    assertNoOffenses('<h1 aria-label="Acme"><img src="logo.svg"></h1>')
    assertNoOffenses('<h1 aria-label="Acme"><img src="logo.svg" alt=""></h1>')
    assertNoOffenses('<h1 aria-label="Acme"><!-- Logo --></h1>')
    assertNoOffenses('<h1 aria-label="Acme"><%# Logo %></h1>')
    assertNoOffenses('<h1 aria-label="Acme"><% track_view %></h1>')
  })

  test("passes when the content is hidden from assistive technologies", () => {
    assertNoOffenses('<h1 aria-label="Hello"><span aria-hidden="true">H</span><span aria-hidden="true">ello</span></h1>')
    assertNoOffenses('<h1 aria-label="Hello"><span hidden>Hello</span></h1>')
    assertNoOffenses('<h1 aria-label="Hello"><style>.title { color: red }</style></h1>')
    assertNoOffenses('<h1 aria-hidden="true" aria-label="Hello">Page title</h1>')
    assertNoOffenses('<h1 hidden aria-label="Hello">Page title</h1>')
  })

  test("fails when only part of the content is hidden", () => {
    expectOverride('<h1 aria-label="Hello"><span aria-hidden="true">*</span> Page title</h1>')
    expectOverride('<h1 aria-label="Hello"><span aria-hidden="false">Page title</span></h1>')
  })

  test("fails for nested content", () => {
    expectOverride('<h1 aria-label="Other title"><a href="/"><span>Page title</span></a></h1>')
    expectOverride('<h1 aria-label="Other title"><svg><title>Acme</title></svg></h1>')
  })

  test("fails for nested content that is named by an attribute", () => {
    expectOverride('<h1 aria-label="Other title"><img src="logo.svg" alt="Acme"></h1>')
    expectOverride('<h1 aria-label="Other title"><img src="logo.svg" alt="<%= name %>"></h1>')
    expectOverride('<h1 aria-label="Other title"><svg aria-label="Acme"></svg></h1>')
  })

  test("fails for ERB output", () => {
    expectOverride('<h1 aria-label="Other title"><%= @post.title %></h1>')
    expectOverride('<h1 aria-label="Other title"><%== @post.title %></h1>')
  })

  test("fails for content in any control flow branch", () => {
    expectOverride('<h1 aria-label="Other"><% if a? %><% elsif b? %><% else %>Title<% end %></h1>')
    expectOverride('<h1 aria-label="Other"><% unless a? %><% else %>Title<% end %></h1>')
    expectOverride('<h1 aria-label="Other"><% case a %><% when 1 %>Title<% end %></h1>')
    expectOverride('<h1 aria-label="Other"><% case a %><% when 1 %><% else %>Title<% end %></h1>')
    expectOverride('<h1 aria-label="Other"><% words.each do |word| %><%= word %><% end %></h1>')
    expectOverride('<h1 aria-label="Other"><% begin %><% rescue %>Title<% end %></h1>')
  })

  test("passes for control flow without content", () => {
    assertNoOffenses('<h1 aria-label="Acme"><% if logo? %><svg></svg><% end %></h1>')
  })

  test("supports Action View tag helpers", () => {
    expectOverride('<%= tag.h1 "Page title", aria: { label: "Other title" } %>')
    expectOverride('<%= content_tag :h1, @title, "aria-label": "Other title" %>')
    expectOverride('<h1 aria-label="Other title"><%= link_to "Home", root_path %></h1>')
    expectOverride('<h1 aria-label="Other title"><%= image_tag "logo.svg", alt: "Acme" %></h1>')
  })

  test("passes when only a conditionally wrapped element without content is present", () => {
    assertNoOffenses('<h1 aria-label="Acme"><% if link %><a href="/"><% end %><svg></svg><% if link %></a><% end %></h1>')
  })

  test("passes for headings inside hidden elements", () => {
    assertNoOffenses('<div hidden><h1 aria-label="Other">Title</h1></div>')
    assertNoOffenses('<div aria-hidden="true"><section><h1 aria-label="Other">Title</h1></section></div>')
    assertNoOffenses('<template><h1 aria-label="Other">Title</h1></template>')
  })

  test("fails for headings after a hidden element", () => {
    expectOverride('<div hidden>Text</div><h1 aria-label="Other">Title</h1>')
  })

  test("passes for headings with an encoded aria-hidden value", () => {
    assertNoOffenses('<h1 aria-hidden="&#116;rue" aria-label="Other">Title</h1>')
  })

  test("passes when the only content is a presentational image", () => {
    assertNoOffenses('<h1 aria-label="Acme"><img src="logo.svg" alt="Logo" role="presentation"></h1>')
  })

  test("fails when a non-breaking space joins the heading id to another id", () => {
    expectOverride('<h1 id="title" aria-labelledby="title&#160;status">Title</h1>', "aria-labelledby")
  })

  test("fails for every labelled branch of a conditional open tag", () => {
    expectOffense("The `aria-label` attribute on `<h1>` replaces the heading's content for assistive technologies. Use visible text content instead.")
    expectOffense("The `aria-label` attribute on `<h1>` replaces the heading's content for assistive technologies. Use visible text content instead.")

    assertOffenses('<% if compact %><h1 aria-label="A"><% else %><h1 aria-label="B"><% end %>Title</h1>')
  })

  test("fails for a label in one branch of a conditional open tag", () => {
    expectOverride('<% if compact %><h1><% else %><h1 aria-label="B"><% end %>Title</h1>')
    expectOverride('<% if compact %><h1 id="a" aria-labelledby="a"><% else %><h1 aria-label="B"><% end %>Title</h1>')
    expectOverride('<% if compact %><h1 hidden aria-label="A"><% else %><h1 aria-label="B"><% end %>Title</h1>')
    expectOverride('<% unless compact %><h1 aria-label="A"><% else %><h1><% end %>Title</h1>')
  })

  test("passes for conditional open tags without an overriding label", () => {
    assertNoOffenses('<% if compact %><h1 class="a"><% else %><h1 class="b"><% end %>Title</h1>')
    assertNoOffenses('<% if compact %><h1 role="tab" aria-label="A"><% else %><h1><% end %>Title</h1>')
    assertNoOffenses('<% if compact %><h1 aria-label="A"><% else %><h1 aria-label="B"><% end %><svg></svg></h1>')
  })

  test("fails when a presentational image may be exposed by conditional attributes", () => {
    expectOverride('<h1 aria-label="Acme"><img src="logo.svg" alt="Logo" role="presentation" <% if link %>tabindex="0"<% end %>></h1>')
  })

  test("fails for a conditional open tag with content in the labelled branch", () => {
    expectOverride('<% if compact %><h1 aria-label="A"><span>Title</span><% else %><h1><% end %></h1>')
  })

  test("passes when a labelled branch only has content in the other branch", () => {
    assertNoOffenses('<% if compact %><h1>Title<% else %><h1 aria-label="B"><% end %></h1>')
  })

  test("passes when a labelled branch only has hidden content", () => {
    assertNoOffenses('<% if compact %><h1 aria-label="A"><span aria-hidden="true">Title</span><% else %><h1><% end %></h1>')
  })

  test("passes when the only content is a label on a hidden conditional open tag", () => {
    assertNoOffenses('<h1 aria-label="Outer"><% if compact %><a hidden aria-label="Hidden"><% else %><a><% end %></a></h1>')
  })

  test("fails when the content is before a conditional open tag", () => {
    expectOverride('<h1 aria-label="Other"><% if compact %><%= title %><span><% else %><span><% end %></span></h1>')
    expectOverride('<h1 aria-label="Other"><% if compact %><span><% else %><%= content_tag :b, "Title" %><span><% end %></span></h1>')
    expectOverride('<h1 aria-label="Other"><% if compact %><%= title %><span hidden><% else %><span hidden><% end %></span></h1>')
  })

  test("passes when the only content before a conditional open tag is hidden", () => {
    assertNoOffenses('<h1 aria-label="Other"><% if compact %><%= content_tag :b, "Title", hidden: true %><span><% else %><span><% end %></span></h1>')
  })

  test("fails for headings nested in a branch of a conditional open tag", () => {
    expectOverride('<% if compact %><div><h1 aria-label="Other">Title</h1><% else %><div><% end %>Outside</div>')
    expectOverride('<% if compact %><div><% else %><div><section><h1 aria-label="Other">Title</h1></section><% end %>Outside</div>')
    expectOverride('<% unless compact %><div><h1 aria-label="Other">Title</h1><% else %><div><% end %>Outside</div>')
    expectOverride('<% if compact %><div><% if title %><h1 aria-label="Other">Title</h1><% end %><% else %><div><% end %>Outside</div>')
    expectOverride('<% if compact %><div><% items.each do |item| %><h1 aria-label="Other">Title</h1><% end %><% else %><div><% end %>Outside</div>')
  })

  test("reports a helper heading nested in a branch of a conditional open tag once", () => {
    expectOverride('<% if compact %><div><%= content_tag :h1, "Title", "aria-label": "Other" %><% else %><div><% end %>Outside</div>')
  })

  test("fails for a heading inside a helper element nested in a branch of a conditional open tag", () => {
    expectOverride('<% if compact %><div><%= content_tag :section do %><h1 aria-label="Other">Title</h1><% end %><% else %><div><% end %>Outside</div>')
  })

  test("fails for a helper heading before the wrapper in a branch of a conditional open tag", () => {
    expectOverride('<% if compact %><%= content_tag :h1, "Title", "aria-label": "Other" %><div><% else %><div><% end %>Outside</div>')
    expectOverride('<% if compact %><div><% else %><%= content_tag :h1, "Title", "aria-label": "Other" %><div><% end %>Outside</div>')
    expectOverride('<% if compact %><%= content_tag :section do %><%= content_tag :h1, "Title", "aria-label": "Other" %><% end %><div><% else %><div><% end %>Outside</div>')
  })

  test("fails for a helper heading before a hidden wrapper in a branch of a conditional open tag", () => {
    expectOverride('<% if compact %><%= content_tag :h1, "Title", "aria-label": "Other" %><div hidden><% else %><div><% end %>Outside</div>')
    expectOverride('<% if compact %><%= content_tag :h1, "Title", "aria-label": "Other" %><div hidden><% else %><div hidden><% end %>Outside</div>')
  })

  test("passes for a hidden helper heading before the wrapper in a branch of a conditional open tag", () => {
    assertNoOffenses('<% if compact %><%= content_tag :section, hidden: true do %><%= content_tag :h1, "Title", "aria-label": "Other" %><% end %><div><% else %><div><% end %>Outside</div>')
  })

  test("passes for hidden helper headings nested in a branch of a conditional open tag", () => {
    assertNoOffenses('<% if compact %><div hidden><%= content_tag :h1, "Title", "aria-label": "Other" %><% else %><div><% end %>Outside</div>')
    assertNoOffenses('<% if compact %><div><section hidden>Text <%= content_tag :h1, "Title", "aria-label": "Other" %></section><% else %><div><% end %>Outside</div>')
    assertNoOffenses('<% if compact %><div><%= content_tag :h1, "Title", hidden: true, "aria-label": "Other" %><% else %><div><% end %>Outside</div>')
    assertNoOffenses('<% if compact %><div><%= content_tag :section, hidden: true do %><h1 aria-label="Other">Title</h1><% end %><% else %><div><% end %>Outside</div>')
  })

  test("passes for nested headings without content of their own", () => {
    assertNoOffenses('<% if compact %><div><h1 aria-label="Other"><span aria-hidden="true">Title</span></h1><% else %><div><% end %>Outside</div>')
  })

  test("passes for hidden headings nested in a branch of a conditional open tag", () => {
    assertNoOffenses('<% if compact %><div hidden><h1 aria-label="Other">Title</h1><% else %><div><% end %>Outside</div>')
    assertNoOffenses('<% if compact %><div><section hidden><h1 aria-label="Other">Title</h1></section><% else %><div><% end %>Outside</div>')
    assertNoOffenses('<% if compact %><div><h1 hidden aria-label="Other">Title</h1><% else %><div><% end %>Outside</div>')
  })

  test("passes for headings with only stored content", () => {
    assertNoOffenses('<h1 aria-label="Other"><% content_for :head do %><%= title %><% end %></h1>')
    assertNoOffenses('<h1 aria-label="Other"><%= content_for :head do %>Title<% end %></h1>')
    assertNoOffenses('<h1 aria-label="Other"><% content_for(:head) { %>Title<% } %></h1>')
    assertNoOffenses('<h1 aria-label="Other"><% provide :head do %>Title<% end %></h1>')
    assertNoOffenses('<h1 aria-label="Other"><% label = capture do %>Title<% end %></h1>')
    assertNoOffenses('<h1 aria-label="Other"><% if compact %><% content_for :head do %><%= title %><% end %><span><% else %><span><% end %></span></h1>')
  })

  test("fails for headings with content next to or inside a block that renders in place", () => {
    expectOverride('<h1 aria-label="Other"><%= capture do %>Title<% end %></h1>')
    expectOverride('<h1 aria-label="Other"><% cache title do %>Title<% end %></h1>')
    expectOverride('<h1 aria-label="Other"><% helper.content_for :head do %>Title<% end %></h1>')
    expectOverride('<h1 aria-label="Other"><% content_for :head do %>Other<% end %>Title</h1>')
    expectOverride('<h1 aria-label="Other"><% label = capture do %>Title<% end %><%= label %></h1>')
    expectOverride('<h1 aria-label="Other"><%= content_for :title %></h1>')
  })

  test("passes for headings with only default values in block parameters", () => {
    assertNoOffenses('<h1 aria-label="Other"><% items.each do |item = nil| %><% end %></h1>')
    assertNoOffenses('<h1 aria-label="Other"><% items.each do |item, label: "Title"| %><% end %></h1>')
  })

  test("fails for headings with content in a block with default values in its parameters", () => {
    expectOverride('<h1 aria-label="Other"><% items.each do |item = nil| %>Title<% end %></h1>')
    expectOverride('<h1 aria-label="Other"><% items.each do |item = nil| %><%= item %><% end %></h1>')
  })
})
