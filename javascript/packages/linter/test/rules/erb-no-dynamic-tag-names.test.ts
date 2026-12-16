import dedent from "dedent"

import { describe, test } from "vitest"

import { ERBNoDynamicTagNamesRule } from "../../src/rules/erb-no-dynamic-tag-names.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectError, assertOffenses } = createLinterTest(ERBNoDynamicTagNamesRule)

const MESSAGE = "Avoid constructing tag names with ERB. Use static tag names, or `content_tag`/`tag` helpers when the tag name has to be dynamic."

describe("ERBNoDynamicTagNamesRule", () => {
  describe("not allowed", () => {
    test("ERB output as the whole tag name", () => {
      expectError(MESSAGE, { line: 1, column: 1 })
      expectError(MESSAGE, { line: 3, column: 2 })

      assertOffenses(dedent`
        <<%= dynamic_tag_name %> class="wrapper">
          Content
        </<%= dynamic_tag_name %>>
      `)
    })

    test("ERB output as the whole tag name inside an element", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <div><<%= tag_name %>></div>
      `)
    })

    test("ERB control flow as the tag name", () => {
      expectError(MESSAGE)

      assertOffenses(dedent`
        <<% if admin? %>section<% else %>div<% end %>>
      `)
    })

    test("ERB output as a tag name suffix", () => {
      expectError(MESSAGE, { line: 1, column: 2 })
      expectError(MESSAGE, { line: 1, column: 37 })

      assertOffenses(dedent`
        <h<%= level %> class="title">Title</h<%= level %>>
      `, { allowInvalidSyntax: true })
    })

    test("ERB output as a void element suffix", () => {
      expectError(MESSAGE, { line: 1, column: 6 })

      assertOffenses(dedent`
        <input<%= suffix %> type="text">
      `)
    })

    test("ERB output as a void element tag name suffix without attributes", () => {
      expectError(MESSAGE, { line: 1, column: 6 })

      assertOffenses(dedent`
        <input<%= suffix %>>
      `)
    })

    test("ERB output as a tag name inside an svg title", () => {
      expectError(MESSAGE, { line: 1, column: 13 })

      assertOffenses(dedent`
        <svg><title><<%= name %>></title></svg>
      `)
    })
  })

  describe("allowed", () => {
    test("static tag names", () => {
      expectNoOffenses(dedent`
        <div class="wrapper">
          <%= content %>
        </div>
      `)
    })

    test("content_tag with a dynamic tag name", () => {
      expectNoOffenses(dedent`
        <%= content_tag dynamic_tag_name do %>
          Content here
        <% end %>

        <%= content_tag(admin? ? :section : :div, class: "wrapper") do %>
          Content here
        <% end %>
      `)
    })

    test("less-than sign directly before an HTML element", () => {
      expectNoOffenses(dedent`
        <p>1 <<b>2</b></p>
      `)
    })

    test("static tag names in conditional branches", () => {
      expectNoOffenses(dedent`
        <% if admin? %>
          <section class="wrapper">Content here</section>
        <% else %>
          <div class="wrapper">Content here</div>
        <% end %>
      `)
    })

    test("less-than sign followed by a space before ERB", () => {
      expectNoOffenses(dedent`
        <p>a < <%= b %></p>
      `)
    })

    test("ERB output in an attribute name after whitespace", () => {
      expectNoOffenses(dedent`
        <div <%= attribute_name %>="value"></div>
      `)
    })

    test("ERB output in an attribute value", () => {
      expectNoOffenses(dedent`
        <div class="<%= css_class %>"></div>
      `)
    })

    test("ERB comment after a less-than sign", () => {
      expectNoOffenses(dedent`
        <p>1 <<%# explanation %>2</p>
      `)
    })

    test("less-than sign before ERB inside textarea", () => {
      expectNoOffenses(dedent`
        <textarea>1 <<%= count %></textarea>
      `)
    })

    test("less-than sign before ERB inside title", () => {
      expectNoOffenses(dedent`
        <title>a <<%= b %></title>
      `)
    })

    test("less-than sign before ERB inside script", () => {
      expectNoOffenses(dedent`
        <script>const x = 1 <<%= shift %>;</script>
      `)
    })
  })
})
