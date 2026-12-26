import { describe, test } from "vitest"
import { HTMLNoEmptyHeadingsRule } from "../../src/rules/html-no-empty-headings.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectWarning, assertOffenses } = createLinterTest(HTMLNoEmptyHeadingsRule)

describe("html-no-empty-headings", () => {
  test("passes for heading with text content", () => {
    expectNoOffenses('<h1>Heading Content</h1>')
  })

  test("passes for heading with nested elements", () => {
    expectNoOffenses('<h2><span>Text</span></h2>')
  })

  test("passes for heading with ERB content", () => {
    expectNoOffenses('<h3><%= title %></h3>')
  })

  test("fails for empty heading", () => {
    expectWarning("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1></h1>')
  })

  test("fails for heading with only whitespace", () => {
    expectWarning("Heading element `<h2>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h2>   \n\t  </h2>')
  })

  test("fails for self-closing heading", () => {
    expectWarning("Heading element `<h3>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h3 />')
  })

  test("handles all heading levels h1-h6", () => {
    expectWarning("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")
    expectWarning("Heading element `<h2>` must not be empty. Provide accessible text content for screen readers and SEO.")
    expectWarning("Heading element `<h3>` must not be empty. Provide accessible text content for screen readers and SEO.")
    expectWarning("Heading element `<h4>` must not be empty. Provide accessible text content for screen readers and SEO.")
    expectWarning("Heading element `<h5>` must not be empty. Provide accessible text content for screen readers and SEO.")
    expectWarning("Heading element `<h6>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1></h1><h2></h2><h3></h3><h4></h4><h5></h5><h6></h6>')
  })

  test("handles mixed case heading tags", () => {
    expectWarning("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<H1></H1>')
  })

  test("ignores non-heading tags", () => {
    expectNoOffenses('<div></div><p></p>')
  })

  test("passes for headings with mixed content", () => {
    expectNoOffenses('<h1>Welcome <%= user.name %>!</h1>')
  })

  test("passes for heading with only ERB", () => {
    expectNoOffenses('<h1><%= page.title %></h1>')
  })

  test("handles multiple empty headings", () => {
    expectWarning("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")
    expectWarning("Heading element `<h3>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1></h1><h2>Valid</h2><h3></h3>')
  })

  test("passes for div with role='heading' and content", () => {
    expectNoOffenses('<div role="heading" aria-level="1">Heading Content</div>')
  })

  test("fails for empty div with role='heading'", () => {
    expectWarning('Heading element `<div role="heading">` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<div role="heading" aria-level="1"></div>')
  })

  test("fails for div with role='heading' containing only whitespace", () => {
    expectWarning('Heading element `<div role="heading">` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<div role="heading" aria-level="2">   </div>')
  })

  test("fails for self-closing div with role='heading'", () => {
    expectWarning('Heading element `<div role="heading">` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<div role="heading" aria-level="3" />')
  })

  test("ignores div without role='heading'", () => {
    expectNoOffenses('<div></div><div role="button">Button</div>')
  })

  test("handles mixed standard headings and ARIA headings", () => {
    expectWarning("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")
    expectWarning('Heading element `<div role="heading">` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1></h1><div role="heading">Valid</div><h2>Valid</h2><div role="heading"></div>')
  })

  test("fails for heading with only aria-hidden content", () => {
    expectWarning("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1><span aria-hidden="true">Inaccessible text</span></h1>')
  })

  test("fails for heading with mixed accessible and inaccessible content", () => {
    expectWarning("Heading element `<h2>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h2><span aria-hidden="true">Hidden</span><span aria-hidden="true">Also hidden</span></h2>')
  })

  test("passes for heading with mix of accessible and inaccessible content", () => {
    expectNoOffenses('<h3>Visible text<span aria-hidden="true">Hidden text</span></h3>')
  })

  test("passes for heading itself with aria-hidden='true' but has content", () => {
    expectNoOffenses('<h1 aria-hidden="true">Heading Content</h1>')
  })

  test("passes for heading itself with hidden attribute but has content", () => {
    expectNoOffenses('<h2 hidden>Heading Content</h2>')
  })

  test("passes for heading with nested span containing text", () => {
    expectNoOffenses('<h3><span>Text</span></h3>')
  })

  test("passes for heading with nested span containing text", () => {
    expectNoOffenses('<h2 class="class" data-turbo-temporary><%= content %></h2>')
  })

  test("passes for empty heading inside template tag", () => {
    expectNoOffenses('<template><h1></h1></template>')
  })

  test("passes for heading with only whitespace inside template tag", () => {
    expectNoOffenses('<template><h2>   </h2></template>')
  })

  test("passes for deeply nested empty heading inside template tag", () => {
    expectNoOffenses('<template><div><section><h3></h3></section></div></template>')
  })

  test("passes for multiple empty headings inside template tag", () => {
    expectNoOffenses('<template><h1></h1><h2></h2><h3></h3></template>')
  })

  test("fails for empty heading outside template tag", () => {
    expectWarning("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<div><h1></h1></div><template><h2></h2></template>')
  })

  test("passes for empty ARIA heading inside template tag", () => {
    expectNoOffenses('<template><div role="heading"></div></template>')
  })

  test("fails for heading with only non-output ERB (issue #847)", () => {
    expectWarning("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1><% title %></h1>')
  })

  test("fails for heading with non-output ERB and whitespace", () => {
    expectWarning("Heading element `<h2>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h2> <% some_method %> </h2>')
  })

  test("passes for heading with ERB if containing output ERB", () => {
    expectNoOffenses('<h1><% if show_title %><%= title %><% end %></h1>')
  })

  test("fails for heading with ERB if not containing any ERB output", () => {
    expectWarning("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1><% if show_title %><% title %><% end %></h1>')
  })

  test("passes for heading with ERB block containing output", () => {
    expectNoOffenses('<h1><% items.each do |item| %><%= item.name %><% end %></h1>')
  })

  test("fails for heading with only ERB comment", () => {
    expectWarning("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1><%# this is a comment %></h1>')
  })

  test("passes for heading with an image that has alt text", () => {
    expectNoOffenses('<h1><img src="logo.svg" alt="Acme"></h1>')
    expectNoOffenses('<h1><a href="/"><img src="logo.svg" alt="<%= name %>"></a></h1>')
  })

  test("fails for heading with an image that has blank alt text", () => {
    expectWarning("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1><img src="logo.svg" alt=""></h1>')
  })

  test("fails for heading with an image without alt text", () => {
    expectWarning("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1><img src="logo.svg"></h1>')
  })

  test("fails for heading with a hidden image that has alt text", () => {
    expectWarning("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1><img src="logo.svg" alt="Acme" aria-hidden="true"></h1>')
  })

  test("passes for heading with an aria-label", () => {
    expectNoOffenses('<h1 aria-label="Acme"><svg></svg></h1>')
    expectNoOffenses('<h1 aria-label="<%= name %>"></h1>')
    expectNoOffenses('<div role="heading" aria-level="1" aria-label="Acme"></div>')
  })

  test("passes for heading with aria-labelledby", () => {
    expectNoOffenses('<h1 aria-labelledby="name"><svg></svg></h1>')
  })

  test("fails for heading with a blank aria-label", () => {
    expectWarning("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1 aria-label=" "><svg></svg></h1>')
  })

  test("fails for heading with a blank aria-labelledby", () => {
    expectWarning("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1 aria-labelledby=""><svg></svg></h1>')
  })

  test("passes for heading with a labelled child element", () => {
    expectNoOffenses('<h1><a href="/" aria-label="Home"><svg></svg></a></h1>')
    expectNoOffenses('<h1><svg role="img" aria-labelledby="name"></svg></h1>')
  })

  test("passes for heading with text in case branches", () => {
    expectNoOffenses('<h1><% case kind %><% when 1 %>One<% end %></h1>')
    expectNoOffenses('<h1><% case kind %><% when 1 %><% else %>Other<% end %></h1>')
    expectNoOffenses('<h1><% case kind %><% in 1 %>One<% end %></h1>')
  })

  test("passes for heading with text in an unless else branch", () => {
    expectNoOffenses('<h1><% unless hidden %><% else %>Text<% end %></h1>')
  })

  test("passes for heading with text in rescue and ensure branches", () => {
    expectNoOffenses('<h1><% begin %><% rescue %>Text<% end %></h1>')
    expectNoOffenses('<h1><% begin %><% ensure %>Text<% end %></h1>')
  })

  test("fails for heading with case branches that have no output", () => {
    expectWarning("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1><% case kind %><% when 1 %><% one %><% else %><% other %><% end %></h1>')
  })

  test("passes for heading with a labelled conditionally wrapped element", () => {
    expectNoOffenses('<h1><% if link %><a href="/" aria-label="Home"><% end %><svg></svg><% if link %></a><% end %></h1>')
  })

  test("fails for heading with an empty conditionally wrapped element", () => {
    expectWarning("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1><% if link %><a href="/"><% end %><svg></svg><% if link %></a><% end %></h1>')
  })

  test("fails for heading with an empty element that has conditional open tags", () => {
    expectWarning("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1><% if link %><a href="/"><% else %><a class="plain"><% end %><svg></svg></a></h1>')
  })

  test("fails for heading with only hidden content", () => {
    expectWarning("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1><span hidden>Text</span></h1>')
  })

  test("fails for heading with only a non-breaking space", () => {
    expectWarning("Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.")

    assertOffenses('<h1>&nbsp;</h1>')
  })

  test("fails for empty heading with an aria-labelledby that only references itself", () => {
    expectWarning('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1 id="title" aria-labelledby="title"></h1>')
  })

  test("fails for heading with an empty child that only references itself", () => {
    expectWarning('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1><span id="title" aria-labelledby="title title"></span></h1>')
  })

  test("passes for heading that references itself and another element", () => {
    expectNoOffenses('<h1 id="title" aria-labelledby="title count"></h1>')
  })

  test("passes for heading with content that references itself", () => {
    expectNoOffenses('<h1 id="title" aria-labelledby="title">Title</h1>')
  })

  test("passes for heading with a dynamic id or aria-labelledby", () => {
    expectNoOffenses('<h1 id="<%= id %>" aria-labelledby="title"></h1>')
    expectNoOffenses('<h1 id="title" aria-labelledby="<%= id %>"></h1>')
  })

  test("fails for heading with only a presentational image", () => {
    expectWarning('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1><img src="logo.svg" alt="Logo" role="presentation"></h1>')
  })

  test("fails for heading with only an image that has a none role", () => {
    expectWarning('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1><img src="logo.svg" alt="Logo" role="none"></h1>')
  })

  test("passes for heading with an image that ignores its presentational role", () => {
    expectNoOffenses('<h1><img src="logo.svg" alt="Logo" role="presentation" tabindex="0"></h1>')
    expectNoOffenses('<h1><img src="logo.svg" alt="Logo" role="presentation" aria-describedby="hint"></h1>')
  })

  test("passes for heading with an image that has an image role", () => {
    expectNoOffenses('<h1><img src="logo.svg" alt="Logo" role="img"></h1>')
  })

  test("fails for empty heading role in a different case", () => {
    expectWarning('Heading element `<div role="heading">` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<div role="HEADING" aria-level="1"></div>')
  })

  test("fails for empty heading role after an unknown role", () => {
    expectWarning('Heading element `<div role="heading">` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<div role="unknown heading" aria-level="1"></div>')
  })

  test("passes when heading is not the effective role", () => {
    expectNoOffenses('<div role="button heading"></div>')
  })

  test("fails for heading with content hidden by an encoded aria-hidden value", () => {
    expectWarning('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1><span aria-hidden="&#116;rue">Text</span></h1>')
  })

  test("fails for heading with a presentational image that has a role-specific ARIA attribute", () => {
    expectWarning('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1><img src="logo.svg" alt="Logo" role="presentation" aria-expanded="true"></h1>')
  })

  test("passes for heading with a presentational image that has conditional attributes", () => {
    expectNoOffenses('<h1><img src="logo.svg" alt="Logo" role="presentation" <% if link %>tabindex="0"<% end %>></h1>')
    expectNoOffenses('<h1><img src="logo.svg" alt="Logo" role="presentation" <%= attributes %>></h1>')
  })

  test("passes for heading with a label in every conditional open tag", () => {
    expectNoOffenses('<% if compact %><h1 aria-label="A"><% else %><h1 aria-label="B"><% end %><svg></svg></h1>')
  })

  test("fails for empty heading with a label in only one conditional open tag", () => {
    expectWarning('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<% if compact %><h1 aria-label="A"><% else %><h1><% end %><svg></svg></h1>')
  })

  test("passes for heading with a labelled child that has a conditional open tag", () => {
    expectNoOffenses('<h1><% if link %><a href="/" aria-label="A"><% else %><a aria-label="B"><% end %><svg></svg></a></h1>')
  })

  test("passes for labelled conditional open tags with nested content", () => {
    expectNoOffenses('<% if compact %><h1 aria-label="A"><span>Text</span><% else %><h1 aria-label="B"><% end %></h1>')
  })

  test("passes for conditional open tags with content in every branch", () => {
    expectNoOffenses('<% if compact %><h1>Short<% else %><h1 class="large">Full title<% end %></h1>')
    expectNoOffenses('<% if compact %><h1><img src="logo.svg" alt="Logo"><% else %><h1 aria-label="B"><% end %></h1>')
  })

  test("fails for conditional open tags with content in only one branch", () => {
    expectWarning('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<% if compact %><h1>Text<% else %><h1><% end %></h1>')
  })

  test("fails for conditional open tags with only hidden content in a branch", () => {
    expectWarning('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<% if compact %><h1><span aria-hidden="true">Text</span><% else %><h1 aria-label="B"><% end %></h1>')
  })

  test("fails for empty heading with a label on a hidden conditional open tag", () => {
    expectWarning('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1><% if compact %><a hidden aria-label="Hidden"><% else %><a><% end %></a></h1>')
  })

  test("passes for heading with a label on a visible conditional open tag", () => {
    expectNoOffenses('<h1><% if compact %><a hidden><% else %><a aria-label="Home"><% end %></a></h1>')
  })

  test("passes for heading with ERB output before a conditional open tag", () => {
    expectNoOffenses('<h1><% if compact %><%= title %><span><% else %><span><% end %></span></h1>')
    expectNoOffenses('<h1><% if compact %><span><% else %><%= content_tag :b, "Title" %><span><% end %></span></h1>')
    expectNoOffenses('<h1><% if compact %><%= title %><span hidden><% else %><span hidden><% end %></span></h1>')
  })

  test("fails for heading with only whitespace before a conditional open tag", () => {
    expectWarning('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1><% if compact %>  <span><% else %><span><% end %></span></h1>')
  })

  test("fails for empty heading role in conditional open tags", () => {
    expectWarning('Heading element `<div role="heading">` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<% if compact %><div role="heading"><% else %><div role="heading" class="a"><% end %></div>')
  })

  test("fails for empty heading role in one conditional open tag", () => {
    expectWarning('Heading element `<div role="heading">` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<% if compact %><div role="heading"><% else %><div><% end %></div>')
  })

  test("passes for conditional open tags when only the branch without a heading role is empty", () => {
    expectNoOffenses('<% if compact %><div role="heading">Title<% else %><div><% end %></div>')
    expectNoOffenses('<% if compact %><div role="heading"><% else %><div><% end %>Title</div>')
  })

  test("fails for heading with only content stored by `content_for`", () => {
    expectWarning('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1><% content_for :head do %><%= title %><% end %></h1>')
  })

  test("fails for heading with only content stored by `content_for` in an output tag", () => {
    expectWarning('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1><%= content_for :head do %>Title<% end %></h1>')
  })

  test("fails for heading with only content stored by `content_for` with braces", () => {
    expectWarning('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1><% content_for(:head) { %>Title<% } %></h1>')
  })

  test("fails for heading with only content stored by `provide`", () => {
    expectWarning('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1><% provide :head do %>Title<% end %></h1>')
  })

  test("fails for heading with only content stored by `capture`", () => {
    expectWarning('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1><% label = capture do %>Title<% end %></h1>')
  })

  test("fails for heading with only content stored before a conditional open tag", () => {
    expectWarning('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses('<h1><% if compact %><% content_for :head do %><%= title %><% end %><span><% else %><span><% end %></span></h1>')
  })

  test("passes for heading with content next to or inside a block that renders in place", () => {
    expectNoOffenses('<h1><%= capture do %>Title<% end %></h1>')
    expectNoOffenses('<h1><% cache title do %>Title<% end %></h1>')
    expectNoOffenses('<h1><% helper.content_for :head do %>Title<% end %></h1>')
    expectNoOffenses('<h1><% content_for :head do %>Other<% end %>Title</h1>')
    expectNoOffenses('<h1><% label = capture do %>Title<% end %><%= label %></h1>')
    expectNoOffenses('<h1><%= content_for :title %></h1>')
  })

  test("fails for heading with only default values in block parameters", () => {
    expectWarning('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')
    expectWarning('Heading element `<h1>` must not be empty. Provide accessible text content for screen readers and SEO.')

    assertOffenses(`
      <h1><% items.each do |item = nil| %><% end %></h1>
      <h1><% items.each do |item, label: "Title"| %><% end %></h1>
    `)
  })

  test("passes for heading with content in a block with default values in its parameters", () => {
    expectNoOffenses('<h1><% items.each do |item = nil| %>Title<% end %></h1>')
    expectNoOffenses('<h1><% items.each do |item = nil| %><%= item %><% end %></h1>')
  })
})
