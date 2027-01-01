import { describe, it } from "vitest"
import dedent from "dedent";

import { ERBNoConditionalHTMLElementRule } from "../../src/rules/erb-no-conditional-html-element.js";
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectError, assertOffenses } = createLinterTest(ERBNoConditionalHTMLElementRule)

describe("erb-no-conditional-html-element", () => {
  describe("valid cases - no conditional elements", () => {
    it("should allow normal if statements", () => {
      const html = dedent`
        <% if true %>
          <div>Text1</div>
        <% end %>
      `

      expectNoOffenses(html)
    })

    it("should allow if/else with complete elements in each branch", () => {
      const html = dedent`
        <% if some_condition %>
          <div class="a">Content</div>
        <% else %>
          <div class="b">Content</div>
        <% end %>
      `

      expectNoOffenses(html)
    })

    it("should allow conditional classes using ternary", () => {
      const html = dedent`
        <div class="<%= some_condition ? "a" : "b" %>">
          Content
        </div>
      `

      expectNoOffenses(html)
    })

    it("should allow using capture block pattern", () => {
      const html = dedent`
        <% content = capture do %>
          <div>Stuff</div>
        <% end %>

        <%= wrap_in_dialog? ? content_tag(:dialog, content) : content %>
      `

      expectNoOffenses(html)
    })

    it("should allow unless with complete element", () => {
      const html = dedent`
        <% unless hide_icon? %>
          <div class="icon">
            <span>Icon</span>
          </div>
        <% end %>
      `

      expectNoOffenses(html)
    })
  })

  describe("GitHub issue #84 - opening/closing element in separate contexts", () => {
    it("should report conditional element with if blocks", () => {
      const html = dedent`
        <% if @with_icon %>
          <h1>
        <% end %>

          Content

        <% if @with_icon %>
          </h1>
        <% end %>
      `

      expectError(dedent`
        Avoid opening and closing \`<h1>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Keep the opening and closing tag in the same branch, or build the content once and wrap it conditionally.
      `)
      assertOffenses(html)
    })
  })

  describe("GitHub issue #399 - formatter issue with conditional tags", () => {
    it("should report conditional dialog element", () => {
      const html = dedent`
        <% if wrap_in_dialog? %>
          <dialog>
        <% end %>

        <div>Stuff</div>

        <% if wrap_in_dialog? %>
          </dialog>
        <% end %>
      `

      expectError(dedent`
        Avoid opening and closing \`<dialog>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Keep the opening and closing tag in the same branch, or build the content once and wrap it conditionally.
      `)
      assertOffenses(html)
    })
  })

  describe("GitHub issue #856 - incorrect MissingClosingTagError", () => {
    it("should report conditional div element (primer/view_components example)", () => {
      const html = dedent`
        <% if @with_icon %>
          <div class="icon">
        <% end %>
        <span>Content</span>
        <% if @with_icon %>
          </div>
        <% end %>
      `

      expectError(dedent`
        Avoid opening and closing \`<div>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Keep the opening and closing tag in the same branch, or build the content once and wrap it conditionally.
      `)
      assertOffenses(html)
    })
  })

  describe("GitHub issue #1033 - question about conditional wrapping", () => {
    it("should report conditional div wrapper", () => {
      const html = dedent`
        <% if wrap_in_div %>
          <div>
        <% end %>
        <p>My text here.</p>
        <% if wrap_in_div %>
          </div>
        <% end %>
      `

      expectError(dedent`
        Avoid opening and closing \`<div>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Keep the opening and closing tag in the same branch, or build the content once and wrap it conditionally.
      `)
      assertOffenses(html)
    })
  })

  describe("GitHub issue #779 - conditional HTML open tag in if/else", () => {
    it("should report conditional div with attributes in if/else", () => {
      const html = dedent`
        <% if @show_wrapper %>
          <div class="wrapper">
        <% end %>
        <span>Content</span>
        <% if @show_wrapper %>
          </div>
        <% end %>
      `

      expectError(dedent`
        Avoid opening and closing \`<div>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Keep the opening and closing tag in the same branch, or build the content once and wrap it conditionally.
      `)
      assertOffenses(html)
    })
  })

  describe("elements sharing a conditional", () => {
    it("should report every element sharing an opening conditional", () => {
      const html = dedent`
        <% if collapsible %><details><summary><% end %>
        <h3>Title</h3>
        <% if collapsible %></summary><% end %>
        <p>Content</p>
        <% if collapsible %></details><% end %>
      `

      expectError(dedent`
        Avoid opening and closing \`<details>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Keep the opening and closing tag in the same branch, or build the content once and wrap it conditionally.
      `, { line: 1, column: 0, endLine: 1, endColumn: 20 })
      expectError(dedent`
        Avoid opening and closing \`<summary>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Keep the opening and closing tag in the same branch, or build the content once and wrap it conditionally.
      `, { line: 1, column: 29, endLine: 1, endColumn: 38 })
      assertOffenses(html)
    })
  })

  describe("unless conditionals", () => {
    it("should report conditional element with unless blocks", () => {
      const html = dedent`
        <% unless hide_wrapper? %>
          <section>
        <% end %>
        <article>Main content</article>
        <% unless hide_wrapper? %>
          </section>
        <% end %>
      `

      expectError(dedent`
        Avoid opening and closing \`<section>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Keep the opening and closing tag in the same branch, or build the content once and wrap it conditionally.
      `)
      assertOffenses(html)
    })
  })

  describe("nested conditional elements", () => {
    it("should report multiple nested conditional elements", () => {
      const html = dedent`
        <% if @outer %>
          <div class="outer">
        <% end %>
        <% if @inner %>
          <span class="inner">
        <% end %>
        Content
        <% if @inner %>
          </span>
        <% end %>
        <% if @outer %>
          </div>
        <% end %>
      `

      expectError(dedent`
        Avoid opening and closing \`<div>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Keep the opening and closing tag in the same branch, or build the content once and wrap it conditionally.
      `)
      expectError(dedent`
        Avoid opening and closing \`<span>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Keep the opening and closing tag in the same branch, or build the content once and wrap it conditionally.
      `)
      assertOffenses(html)
    })
  })

  describe("framework", () => {
    const html = dedent`
      <% if a %>
        <optgroup>
      <% end %>

      <% if a %>
        </optgroup>
      <% end %>
    `

    it("offers the `capture` block on Action View", () => {
      expectError(dedent`
        Avoid opening and closing \`<optgroup>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Consider using a \`capture\` block instead:

        <% content = capture do %>
          ... your content here ...
        <% end %>

        <%= a ? content_tag(:optgroup, content) : content %>
      `)
      assertOffenses(html, { framework: "actionview" })
    })

    it("wraps the content in the other branch for `unless` on Action View", () => {
      const html = dedent`
        <% unless a %>
          <div>
        <% end %>

        <% unless a %>
          </div>
        <% end %>
      `

      expectError(dedent`
        Avoid opening and closing \`<div>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Consider using a \`capture\` block instead:

        <% content = capture do %>
          ... your content here ...
        <% end %>

        <%= a ? content : content_tag(:div, content) %>
      `)
      assertOffenses(html, { framework: "actionview" })
    })

    it("wraps every element sharing an `if` on Action View", () => {
      const html = dedent`
        <% if a %><section><div><% end %>
        Content
        <% if a %></div></section><% end %>
      `

      expectError(dedent`
        Avoid opening and closing \`<section>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Consider using a \`capture\` block instead:

        <% content = capture do %>
          ... your content here ...
        <% end %>

        <%= a ? content_tag(:section, content) : content %>
      `, [1, 0])
      expectError(dedent`
        Avoid opening and closing \`<div>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Consider using a \`capture\` block instead:

        <% content = capture do %>
          ... your content here ...
        <% end %>

        <%= a ? content_tag(:div, content) : content %>
      `, [1, 19])
      assertOffenses(html, { framework: "actionview" })
    })

    it("wraps every element sharing an `unless` in the other branch on Action View", () => {
      const html = dedent`
        <% unless a %><section><div><span><% end %>
        Content
        <% unless a %></span></div></section><% end %>
      `

      expectError(dedent`
        Avoid opening and closing \`<section>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Consider using a \`capture\` block instead:

        <% content = capture do %>
          ... your content here ...
        <% end %>

        <%= a ? content : content_tag(:section, content) %>
      `, [1, 0])
      expectError(dedent`
        Avoid opening and closing \`<div>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Consider using a \`capture\` block instead:

        <% content = capture do %>
          ... your content here ...
        <% end %>

        <%= a ? content : content_tag(:div, content) %>
      `, [1, 23])
      expectError(dedent`
        Avoid opening and closing \`<span>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Consider using a \`capture\` block instead:

        <% content = capture do %>
          ... your content here ...
        <% end %>

        <%= a ? content : content_tag(:span, content) %>
      `, [1, 28])
      assertOffenses(html, { framework: "actionview" })
    })

    it("uses each element's own conditional when `if` and `unless` are nested on Action View", () => {
      const html = dedent`
        <% unless a %><section><div><% end %>
        <% if b %><span><% end %>
        Content
        <% if b %></span><% end %>
        <% unless a %></div></section><% end %>
        <% if c %><p><% end %>
        Content
        <% if c %></p><% end %>
      `

      expectError(dedent`
        Avoid opening and closing \`<section>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Consider using a \`capture\` block instead:

        <% content = capture do %>
          ... your content here ...
        <% end %>

        <%= a ? content : content_tag(:section, content) %>
      `, [1, 0])
      expectError(dedent`
        Avoid opening and closing \`<div>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Consider using a \`capture\` block instead:

        <% content = capture do %>
          ... your content here ...
        <% end %>

        <%= a ? content : content_tag(:div, content) %>
      `, [1, 23])
      expectError(dedent`
        Avoid opening and closing \`<span>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Consider using a \`capture\` block instead:

        <% content = capture do %>
          ... your content here ...
        <% end %>

        <%= b ? content_tag(:span, content) : content %>
      `, [2, 0])
      expectError(dedent`
        Avoid opening and closing \`<p>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Consider using a \`capture\` block instead:

        <% content = capture do %>
          ... your content here ...
        <% end %>

        <%= c ? content_tag(:p, content) : content %>
      `, [6, 0])
      assertOffenses(html, { framework: "actionview" })
    })

    it("offers the shapes that work anywhere on every other framework", () => {
      expectError(dedent`
        Avoid opening and closing \`<optgroup>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Keep the opening and closing tag in the same branch, or build the content once and wrap it conditionally.
      `)
      assertOffenses(html, { framework: "sinatra" })
    })

    it("assumes plain Ruby when no framework is set", () => {
      expectError(dedent`
        Avoid opening and closing \`<optgroup>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Keep the opening and closing tag in the same branch, or build the content once and wrap it conditionally.
      `)
      assertOffenses(html)
    })
  })

  describe("conditional element with body content", () => {
    it("should report conditional element containing other elements", () => {
      const html = dedent`
        <% if @use_wrapper %>
          <main>
        <% end %>
        <header>Header</header>
        <section>Content</section>
        <footer>Footer</footer>
        <% if @use_wrapper %>
          </main>
        <% end %>
      `

      expectError(dedent`
        Avoid opening and closing \`<main>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Keep the opening and closing tag in the same branch, or build the content once and wrap it conditionally.
      `)
      assertOffenses(html)
    })
  })
})
