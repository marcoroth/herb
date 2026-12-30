import { describe, test } from "vitest"
import dedent from "dedent";

import { ERBNoConditionalHTMLElementRule } from "../../src/rules/erb-no-conditional-html-element.js";
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ERBNoConditionalHTMLElementRule)

describe("erb-no-conditional-html-element", () => {
  describe("valid cases - no conditional elements", () => {
    test("should allow normal if statements", () => {
      const html = dedent`
        <% if true %>
          <div>Text1</div>
        <% end %>
      `

      assertNoOffenses(html)
    })

    test("should allow if/else with complete elements in each branch", () => {
      const html = dedent`
        <% if some_condition %>
          <div class="a">Content</div>
        <% else %>
          <div class="b">Content</div>
        <% end %>
      `

      assertNoOffenses(html)
    })

    test("should allow conditional classes using ternary", () => {
      const html = dedent`
        <div class="<%= some_condition ? "a" : "b" %>">
          Content
        </div>
      `

      assertNoOffenses(html)
    })

    test("should allow using capture block pattern", () => {
      const html = dedent`
        <% content = capture do %>
          <div>Stuff</div>
        <% end %>

        <%= wrap_in_dialog? ? content_tag(:dialog, content) : content %>
      `

      assertNoOffenses(html)
    })

    test("should allow unless with complete element", () => {
      const html = dedent`
        <% unless hide_icon? %>
          <div class="icon">
            <span>Icon</span>
          </div>
        <% end %>
      `

      assertNoOffenses(html)
    })
  })

  describe("GitHub issue #84 - opening/closing element in separate contexts", () => {
    test("should report conditional element with if blocks", () => {
      const html = dedent`
        <% if @with_icon %>
          <h1>
        <% end %>

          Content

        <% if @with_icon %>
          </h1>
        <% end %>
      `

      expectOffense(dedent`
        Avoid opening and closing \`<h1>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Keep the opening and closing tag in the same branch, or build the content once and wrap it conditionally.
      `)
      assertOffenses(html)
    })
  })

  describe("GitHub issue #399 - formatter issue with conditional tags", () => {
    test("should report conditional dialog element", () => {
      const html = dedent`
        <% if wrap_in_dialog? %>
          <dialog>
        <% end %>

        <div>Stuff</div>

        <% if wrap_in_dialog? %>
          </dialog>
        <% end %>
      `

      expectOffense(dedent`
        Avoid opening and closing \`<dialog>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Keep the opening and closing tag in the same branch, or build the content once and wrap it conditionally.
      `)
      assertOffenses(html)
    })
  })

  describe("GitHub issue #856 - incorrect MissingClosingTagError", () => {
    test("should report conditional div element (primer/view_components example)", () => {
      const html = dedent`
        <% if @with_icon %>
          <div class="icon">
        <% end %>
        <span>Content</span>
        <% if @with_icon %>
          </div>
        <% end %>
      `

      expectOffense(dedent`
        Avoid opening and closing \`<div>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Keep the opening and closing tag in the same branch, or build the content once and wrap it conditionally.
      `)
      assertOffenses(html)
    })
  })

  describe("GitHub issue #1033 - question about conditional wrapping", () => {
    test("should report conditional div wrapper", () => {
      const html = dedent`
        <% if wrap_in_div %>
          <div>
        <% end %>
        <p>My text here.</p>
        <% if wrap_in_div %>
          </div>
        <% end %>
      `

      expectOffense(dedent`
        Avoid opening and closing \`<div>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Keep the opening and closing tag in the same branch, or build the content once and wrap it conditionally.
      `)
      assertOffenses(html)
    })
  })

  describe("GitHub issue #779 - conditional HTML open tag in if/else", () => {
    test("should report conditional div with attributes in if/else", () => {
      const html = dedent`
        <% if @show_wrapper %>
          <div class="wrapper">
        <% end %>
        <span>Content</span>
        <% if @show_wrapper %>
          </div>
        <% end %>
      `

      expectOffense(dedent`
        Avoid opening and closing \`<div>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Keep the opening and closing tag in the same branch, or build the content once and wrap it conditionally.
      `)
      assertOffenses(html)
    })
  })

  describe("unless conditionals", () => {
    test("should report conditional element with unless blocks", () => {
      const html = dedent`
        <% unless hide_wrapper? %>
          <section>
        <% end %>
        <article>Main content</article>
        <% unless hide_wrapper? %>
          </section>
        <% end %>
      `

      expectOffense(dedent`
        Avoid opening and closing \`<section>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Keep the opening and closing tag in the same branch, or build the content once and wrap it conditionally.
      `)
      assertOffenses(html)
    })
  })

  describe("nested conditional elements", () => {
    test("should report multiple nested conditional elements", () => {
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

      expectOffense(dedent`
        Avoid opening and closing \`<div>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Keep the opening and closing tag in the same branch, or build the content once and wrap it conditionally.
      `)
      expectOffense(dedent`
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

    test("offers the `capture` block on Action View", () => {
      expectOffense(dedent`
        Avoid opening and closing \`<optgroup>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Consider using a \`capture\` block instead:

        <% content = capture do %>
          ... your content here ...
        <% end %>

        <%= a ? content_tag(:optgroup, content) : content %>
      `)
      assertOffenses(html, { framework: "actionview" })
    })

    test("offers the shapes that work anywhere on every other framework", () => {
      expectOffense(dedent`
        Avoid opening and closing \`<optgroup>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Keep the opening and closing tag in the same branch, or build the content once and wrap it conditionally.
      `)
      assertOffenses(html, { framework: "sinatra" })
    })

    test("assumes plain Ruby when no framework is set", () => {
      expectOffense(dedent`
        Avoid opening and closing \`<optgroup>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Keep the opening and closing tag in the same branch, or build the content once and wrap it conditionally.
      `)
      assertOffenses(html)
    })
  })

  describe("conditional element with body content", () => {
    test("should report conditional element containing other elements", () => {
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

      expectOffense(dedent`
        Avoid opening and closing \`<main>\` tags in separate conditional blocks with the same condition. This pattern is difficult to read and maintain. Keep the opening and closing tag in the same branch, or build the content once and wrap it conditionally.
      `)
      assertOffenses(html)
    })
  })
})
