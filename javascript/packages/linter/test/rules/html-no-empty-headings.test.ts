import { describe, test } from "vitest"
import { HTMLNoEmptyHeadingsRule } from "../../src/rules/html-no-empty-headings.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(HTMLNoEmptyHeadingsRule)

describe("html-no-empty-headings", () => {
  test("passes for heading with text content", () => {
    assertNoOffenses('<h1>Heading Content</h1>')
  })

  test("passes for heading with nested elements", () => {
    assertNoOffenses('<h2><span>Text</span></h2>')
  })

  test("passes for heading with ERB content", () => {
    assertNoOffenses('<h3><%= title %></h3>')
  })

  test("fails for empty heading", () => {
    expectOffense("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1></h1>')
  })

  test("fails for heading with only whitespace", () => {
    expectOffense("Heading element `<h2>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h2>   \n\t  </h2>')
  })

  test("fails for self-closing heading", () => {
    expectOffense("Heading element `<h3>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h3 />')
  })

  test("handles all heading levels h1-h6", () => {
    expectOffense("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")
    expectOffense("Heading element `<h2>` must not be empty. Provide accessible text content for screen readers and SEO.")
    expectOffense("Heading element `<h3>` must not be empty. Provide accessible text content for screen readers and SEO.")
    expectOffense("Heading element `<h4>` must not be empty. Provide accessible text content for screen readers and SEO.")
    expectOffense("Heading element `<h5>` must not be empty. Provide accessible text content for screen readers and SEO.")
    expectOffense("Heading element `<h6>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1></h1><h2></h2><h3></h3><h4></h4><h5></h5><h6></h6>')
  })

  test("handles mixed case heading tags", () => {
    expectOffense("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<H1></H1>')
  })

  test("ignores non-heading tags", () => {
    assertNoOffenses('<div></div><p></p>')
  })

  test("passes for headings with mixed content", () => {
    assertNoOffenses('<h1>Welcome <%= user.name %>!</h1>')
  })

  test("passes for heading with only ERB", () => {
    assertNoOffenses('<h1><%= page.title %></h1>')
  })

  test("handles multiple empty headings", () => {
    expectOffense("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")
    expectOffense("Heading element `<h3>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1></h1><h2>Valid</h2><h3></h3>')
  })

  test("passes for div with role='heading' and content", () => {
    assertNoOffenses('<div role="heading" aria-level="1">Heading Content</div>')
  })

  test("fails for empty div with role='heading'", () => {
    expectOffense('Heading element `<div role="heading">` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<div role="heading" aria-level="1"></div>')
  })

  test("fails for div with role='heading' containing only whitespace", () => {
    expectOffense('Heading element `<div role="heading">` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<div role="heading" aria-level="2">   </div>')
  })

  test("fails for self-closing div with role='heading'", () => {
    expectOffense('Heading element `<div role="heading">` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<div role="heading" aria-level="3" />')
  })

  test("ignores div without role='heading'", () => {
    assertNoOffenses('<div></div><div role="button">Button</div>')
  })

  test("handles mixed standard headings and ARIA headings", () => {
    expectOffense("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")
    expectOffense('Heading element `<div role="heading">` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1></h1><div role="heading">Valid</div><h2>Valid</h2><div role="heading"></div>')
  })

  test("fails for heading with only aria-hidden content", () => {
    expectOffense("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1><span aria-hidden="true">Inaccessible text</span></h1>')
  })

  test("fails for heading with mixed accessible and inaccessible content", () => {
    expectOffense("Heading element `<h2>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h2><span aria-hidden="true">Hidden</span><span aria-hidden="true">Also hidden</span></h2>')
  })

  test("passes for heading with mix of accessible and inaccessible content", () => {
    assertNoOffenses('<h3>Visible text<span aria-hidden="true">Hidden text</span></h3>')
  })

  test("passes for heading itself with aria-hidden='true' but has content", () => {
    assertNoOffenses('<h1 aria-hidden="true">Heading Content</h1>')
  })

  test("passes for heading itself with hidden attribute but has content", () => {
    assertNoOffenses('<h2 hidden>Heading Content</h2>')
  })

  test("passes for heading with nested span containing text", () => {
    assertNoOffenses('<h3><span>Text</span></h3>')
  })

  test("passes for heading with nested span containing text", () => {
    assertNoOffenses('<h2 class="class" data-turbo-temporary><%= content %></h2>')
  })

  test("passes for empty heading inside template tag", () => {
    assertNoOffenses('<template><h1></h1></template>')
  })

  test("passes for heading with only whitespace inside template tag", () => {
    assertNoOffenses('<template><h2>   </h2></template>')
  })

  test("passes for deeply nested empty heading inside template tag", () => {
    assertNoOffenses('<template><div><section><h3></h3></section></div></template>')
  })

  test("passes for multiple empty headings inside template tag", () => {
    assertNoOffenses('<template><h1></h1><h2></h2><h3></h3></template>')
  })

  test("fails for empty heading outside template tag", () => {
    expectOffense("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<div><h1></h1></div><template><h2></h2></template>')
  })

  test("passes for empty ARIA heading inside template tag", () => {
    assertNoOffenses('<template><div role="heading"></div></template>')
  })

  test("fails for heading with only non-output ERB (issue #847)", () => {
    expectOffense("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1><% title %></h1>')
  })

  test("fails for heading with non-output ERB and whitespace", () => {
    expectOffense("Heading element `<h2>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h2> <% some_method %> </h2>')
  })

  test("passes for heading with ERB if containing output ERB", () => {
    assertNoOffenses('<h1><% if show_title %><%= title %><% end %></h1>')
  })

  test("fails for heading with ERB if not containing any ERB output", () => {
    expectOffense("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1><% if show_title %><% title %><% end %></h1>')
  })

  test("passes for heading with ERB block containing output", () => {
    assertNoOffenses('<h1><% items.each do |item| %><%= item.name %><% end %></h1>')
  })

  test("fails for heading with only ERB comment", () => {
    expectOffense("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1><%# this is a comment %></h1>')
  })

  test("passes for heading with an image that has alt text", () => {
    assertNoOffenses('<h1><img src="logo.svg" alt="Acme"></h1>')
    assertNoOffenses('<h1><a href="/"><img src="logo.svg" alt="<%= name %>"></a></h1>')
  })

  test("fails for heading with an image that has blank alt text", () => {
    expectOffense("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1><img src="logo.svg" alt=""></h1>')
  })

  test("fails for heading with an image without alt text", () => {
    expectOffense("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1><img src="logo.svg"></h1>')
  })

  test("fails for heading with a hidden image that has alt text", () => {
    expectOffense("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1><img src="logo.svg" alt="Acme" aria-hidden="true"></h1>')
  })

  test("passes for heading with an aria-label", () => {
    assertNoOffenses('<h1 aria-label="Acme"><svg></svg></h1>')
    assertNoOffenses('<h1 aria-label="<%= name %>"></h1>')
    assertNoOffenses('<div role="heading" aria-level="1" aria-label="Acme"></div>')
  })

  test("passes for heading with aria-labelledby", () => {
    assertNoOffenses('<h1 aria-labelledby="name"><svg></svg></h1>')
  })

  test("fails for heading with a blank aria-label", () => {
    expectOffense("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1 aria-label=" "><svg></svg></h1>')
  })

  test("fails for heading with a blank aria-labelledby", () => {
    expectOffense("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1 aria-labelledby=""><svg></svg></h1>')
  })

  test("passes for heading with a labelled child element", () => {
    assertNoOffenses('<h1><a href="/" aria-label="Home"><svg></svg></a></h1>')
    assertNoOffenses('<h1><svg role="img" aria-labelledby="name"></svg></h1>')
  })

  test("passes for heading with text in case branches", () => {
    assertNoOffenses('<h1><% case kind %><% when 1 %>One<% end %></h1>')
    assertNoOffenses('<h1><% case kind %><% when 1 %><% else %>Other<% end %></h1>')
    assertNoOffenses('<h1><% case kind %><% in 1 %>One<% end %></h1>')
  })

  test("passes for heading with text in an unless else branch", () => {
    assertNoOffenses('<h1><% unless hidden %><% else %>Text<% end %></h1>')
  })

  test("passes for heading with text in rescue and ensure branches", () => {
    assertNoOffenses('<h1><% begin %><% rescue %>Text<% end %></h1>')
    assertNoOffenses('<h1><% begin %><% ensure %>Text<% end %></h1>')
  })

  test("fails for heading with case branches that have no output", () => {
    expectOffense("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1><% case kind %><% when 1 %><% one %><% else %><% other %><% end %></h1>')
  })

  test("passes for heading with a labelled conditionally wrapped element", () => {
    assertNoOffenses('<h1><% if link %><a href="/" aria-label="Home"><% end %><svg></svg><% if link %></a><% end %></h1>')
  })

  test("fails for heading with an empty conditionally wrapped element", () => {
    expectOffense("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1><% if link %><a href="/"><% end %><svg></svg><% if link %></a><% end %></h1>')
  })

  test("fails for heading with an empty element that has conditional open tags", () => {
    expectOffense("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1><% if link %><a href="/"><% else %><a class="plain"><% end %><svg></svg></a></h1>')
  })

  test("fails for heading with only hidden content", () => {
    expectOffense("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1><span hidden>Text</span></h1>')
  })

  test("fails for heading with only a non-breaking space", () => {
    expectOffense("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1>&nbsp;</h1>')
  })

  test("fails for empty heading with an aria-labelledby that only references itself", () => {
    expectOffense('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1 id="title" aria-labelledby="title"></h1>')
  })

  test("fails for heading with an empty child that only references itself", () => {
    expectOffense('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1><span id="title" aria-labelledby="title title"></span></h1>')
  })

  test("passes for heading that references itself and another element", () => {
    assertNoOffenses('<h1 id="title" aria-labelledby="title count"></h1>')
  })

  test("passes for heading with content that references itself", () => {
    assertNoOffenses('<h1 id="title" aria-labelledby="title">Title</h1>')
  })

  test("passes for heading with a dynamic id or aria-labelledby", () => {
    assertNoOffenses('<h1 id="<%= id %>" aria-labelledby="title"></h1>')
    assertNoOffenses('<h1 id="title" aria-labelledby="<%= id %>"></h1>')
  })

  test("fails for heading with only a presentational image", () => {
    expectOffense('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1><img src="logo.svg" alt="Logo" role="presentation"></h1>')
  })

  test("fails for heading with only an image that has a none role", () => {
    expectOffense('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1><img src="logo.svg" alt="Logo" role="none"></h1>')
  })

  test("passes for heading with an image that ignores its presentational role", () => {
    assertNoOffenses('<h1><img src="logo.svg" alt="Logo" role="presentation" tabindex="0"></h1>')
    assertNoOffenses('<h1><img src="logo.svg" alt="Logo" role="presentation" aria-describedby="hint"></h1>')
  })

  test("passes for heading with an image that has an image role", () => {
    assertNoOffenses('<h1><img src="logo.svg" alt="Logo" role="img"></h1>')
  })

  test("fails for empty heading role in a different case", () => {
    expectOffense('Heading element `<div role="heading">` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<div role="HEADING" aria-level="1"></div>')
  })

  test("fails for empty heading role after an unknown role", () => {
    expectOffense('Heading element `<div role="heading">` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<div role="unknown heading" aria-level="1"></div>')
  })

  test("passes when heading is not the effective role", () => {
    assertNoOffenses('<div role="button heading"></div>')
  })

  test("fails for heading with content hidden by an encoded aria-hidden value", () => {
    expectOffense('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1><span aria-hidden="&#116;rue">Text</span></h1>')
  })

  test("fails for heading with a presentational image that has a role-specific ARIA attribute", () => {
    expectOffense('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1><img src="logo.svg" alt="Logo" role="presentation" aria-expanded="true"></h1>')
  })

  test("passes for heading with a presentational image that has conditional attributes", () => {
    assertNoOffenses('<h1><img src="logo.svg" alt="Logo" role="presentation" <% if link %>tabindex="0"<% end %>></h1>')
    assertNoOffenses('<h1><img src="logo.svg" alt="Logo" role="presentation" <%= attributes %>></h1>')
  })

  test("passes for heading with a label in every conditional open tag", () => {
    assertNoOffenses('<% if compact %><h1 aria-label="A"><% else %><h1 aria-label="B"><% end %><svg></svg></h1>')
  })

  test("fails for empty heading with a label in only one conditional open tag", () => {
    expectOffense('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<% if compact %><h1 aria-label="A"><% else %><h1><% end %><svg></svg></h1>')
  })

  test("passes for heading with a labelled child that has a conditional open tag", () => {
    assertNoOffenses('<h1><% if link %><a href="/" aria-label="A"><% else %><a aria-label="B"><% end %><svg></svg></a></h1>')
  })

  test("passes for labelled conditional open tags with nested content", () => {
    assertNoOffenses('<% if compact %><h1 aria-label="A"><span>Text</span><% else %><h1 aria-label="B"><% end %></h1>')
  })

  test("passes for conditional open tags with content in every branch", () => {
    assertNoOffenses('<% if compact %><h1>Short<% else %><h1 class="large">Full title<% end %></h1>')
    assertNoOffenses('<% if compact %><h1><img src="logo.svg" alt="Logo"><% else %><h1 aria-label="B"><% end %></h1>')
  })

  test("fails for conditional open tags with content in only one branch", () => {
    expectOffense('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<% if compact %><h1>Text<% else %><h1><% end %></h1>')
  })

  test("fails for conditional open tags with only hidden content in a branch", () => {
    expectOffense('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<% if compact %><h1><span aria-hidden="true">Text</span><% else %><h1 aria-label="B"><% end %></h1>')
  })

  test("fails for empty heading with a label on a hidden conditional open tag", () => {
    expectOffense('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1><% if compact %><a hidden aria-label="Hidden"><% else %><a><% end %></a></h1>')
  })

  test("passes for heading with a label on a visible conditional open tag", () => {
    assertNoOffenses('<h1><% if compact %><a hidden><% else %><a aria-label="Home"><% end %></a></h1>')
  })

  test("passes for heading with ERB output before a conditional open tag", () => {
    assertNoOffenses('<h1><% if compact %><%= title %><span><% else %><span><% end %></span></h1>')
    assertNoOffenses('<h1><% if compact %><span><% else %><%= content_tag :b, "Title" %><span><% end %></span></h1>')
    assertNoOffenses('<h1><% if compact %><%= title %><span hidden><% else %><span hidden><% end %></span></h1>')
  })

  test("fails for heading with only whitespace before a conditional open tag", () => {
    expectOffense('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1><% if compact %>  <span><% else %><span><% end %></span></h1>')
  })

  test("fails for empty heading role in conditional open tags", () => {
    expectOffense('Heading element `<div role="heading">` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<% if compact %><div role="heading"><% else %><div role="heading" class="a"><% end %></div>')
  })

  test("fails for empty heading role in one conditional open tag", () => {
    expectOffense('Heading element `<div role="heading">` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<% if compact %><div role="heading"><% else %><div><% end %></div>')
  })

  test("passes for conditional open tags when only the branch without a heading role is empty", () => {
    assertNoOffenses('<% if compact %><div role="heading">Title<% else %><div><% end %></div>')
    assertNoOffenses('<% if compact %><div role="heading"><% else %><div><% end %>Title</div>')
  })

  test("fails for heading with only content stored by `content_for`", () => {
    expectOffense('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1><% content_for :head do %><%= title %><% end %></h1>')
  })

  test("fails for heading with only content stored by `content_for` in an output tag", () => {
    expectOffense('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1><%= content_for :head do %>Title<% end %></h1>')
  })

  test("fails for heading with only content stored by `content_for` with braces", () => {
    expectOffense('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1><% content_for(:head) { %>Title<% } %></h1>')
  })

  test("fails for heading with only content stored by `provide`", () => {
    expectOffense('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1><% provide :head do %>Title<% end %></h1>')
  })

  test("fails for heading with only content stored by `capture`", () => {
    expectOffense('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1><% label = capture do %>Title<% end %></h1>')
  })

  test("fails for heading with only content stored before a conditional open tag", () => {
    expectOffense('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1><% if compact %><% content_for :head do %><%= title %><% end %><span><% else %><span><% end %></span></h1>')
  })

  test("passes for heading with content next to or inside a block that renders in place", () => {
    assertNoOffenses('<h1><%= capture do %>Title<% end %></h1>')
    assertNoOffenses('<h1><% cache title do %>Title<% end %></h1>')
    assertNoOffenses('<h1><% helper.content_for :head do %>Title<% end %></h1>')
    assertNoOffenses('<h1><% content_for :head do %>Other<% end %>Title</h1>')
    assertNoOffenses('<h1><% label = capture do %>Title<% end %><%= label %></h1>')
    assertNoOffenses('<h1><%= content_for :title %></h1>')
  })

  test("fails for heading with only default values in block parameters", () => {
    expectOffense('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')
    expectOffense('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses(`
      <h1><% items.each do |item = nil| %><% end %></h1>
      <h1><% items.each do |item, label: "Title"| %><% end %></h1>
    `)
  })

  test("passes for heading with content in a block with default values in its parameters", () => {
    assertNoOffenses('<h1><% items.each do |item = nil| %>Title<% end %></h1>')
    assertNoOffenses('<h1><% items.each do |item = nil| %><%= item %><% end %></h1>')
  })
})
