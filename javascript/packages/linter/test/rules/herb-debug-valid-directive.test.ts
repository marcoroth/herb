import dedent from "dedent"
import { describe, test } from "vitest"

import { HerbDebugValidDirectiveRule } from "../../src/rules/herb-debug-valid-directive.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectWarning, assertOffenses } = createLinterTest(HerbDebugValidDirectiveRule)

const MISPLACED_MESSAGE = "`herb:debug disable` has no effect here. Move it right after the output tag it should apply to, on the same line, or to the top of a `do` block or of the file."
const MISSING_ARGUMENT_MESSAGE = "`herb:debug` has no effect without an argument. Use `<%# herb:debug disable %>` to turn off debug markup."

describe("herb-debug-valid-directive", () => {
  test("passes right after an output tag", () => {
    expectNoOffenses(`<p><%= @name %><%# herb:debug disable %></p>`)
    expectNoOffenses(`<p><%== @name %><%# herb:debug disable %></p>`)
    expectNoOffenses(`<p><%= @name -%><%#- herb:debug disable -%></p>`)
  })

  test("passes after an output tag and spaces on the same line", () => {
    expectNoOffenses(`<p>Name: <%= @name %>  <%#   herb:debug   disable   %></p>`)
  })

  test("passes with a form feed or a vertical tab after the argument", () => {
    expectNoOffenses(`<p><%= @name %><%# herb:debug disable\f%></p>`)
    expectNoOffenses(`<p><%= @name %><%# herb:debug disable\v%></p>`)
  })

  test("passes after an output tag that spans multiple lines", () => {
    expectNoOffenses(dedent`
      <p>
        <%= tag.td(
          @name
        ) %><%# herb:debug disable %>
      </p>
    `)
  })

  test("passes after an output tag in every kind of branch", () => {
    expectNoOffenses(dedent`
      <p>Status</p>
      <% if @draft %>
        <%= @draft %><%# herb:debug disable %>
      <% elsif @review %>
        <%= @review %><%# herb:debug disable %>
      <% else %>
        <%= @published %><%# herb:debug disable %>
      <% end %>
      <% case @status %>
      <% when :draft %>
        <%= @draft %><%# herb:debug disable %>
      <% end %>
    `)
  })

  test("passes at the top of the file", () => {
    expectNoOffenses(dedent`
      <%# herb:debug disable %>

      <title><%= @title %></title>
    `)
  })

  test("passes at the top of the file after strict locals, other comments and directives", () => {
    expectNoOffenses(dedent`
      <%# locals: (name:) %>
      <%# A note. %>
      <%# herb:slots client %>
      <%# herb:state (open: false) %>

      <%# herb:debug disable %>
      <td><%= name %></td>
    `)
  })

  test("passes at the top of a block", () => {
    expectNoOffenses(dedent`
      <p>Head</p>
      <%= content_for :head do %>
        <%# herb:debug disable %>
        <%= stylesheet_link_tag "application" %>
      <% end %>
      <%= tag.div do %><%# herb:debug disable %><%= @name %><% end %>
    `)
  })

  test("passes at the top of an iteration block", () => {
    expectNoOffenses(dedent`
      <ul>
        <% @names.each do |name| %>
          <%# Every name. %>
          <%# herb:debug disable %>
          <li><%= name %></li>
        <% end %>
      </ul>
    `)
  })

  test("passes for other comments and directives in any position", () => {
    expectNoOffenses(dedent`
      <p>Text</p>
      <%# herb:disable html-tag-name-lowercase %>
      <%# about herb:debug disable %>
      <!-- herb:debug disable -->
    `)
  })

  test("warns after markup", () => {
    expectWarning(MISPLACED_MESSAGE, [1, 11])

    assertOffenses(`<p>Text</p><%# herb:debug disable %><%= @name %>`)
  })

  test("warns on the line after an output tag", () => {
    expectWarning(MISPLACED_MESSAGE, [3, 2])

    assertOffenses(dedent`
      <p>
        <%= @name %>
        <%# herb:debug disable %>
      </p>
    `)
  })

  test("warns when text or another comment separates it from the output tag", () => {
    expectWarning(MISPLACED_MESSAGE, [1, 20])
    expectWarning(MISPLACED_MESSAGE, [2, 26])

    assertOffenses(dedent`
      <p><%= @name %> and <%# herb:debug disable %></p>
      <p><%= @name %><%# note %><%# herb:debug disable %></p>
    `)
  })

  test("warns when a non-breaking space separates it from the output tag", () => {
    expectWarning(MISPLACED_MESSAGE, [1, 16])

    assertOffenses(`<p><%= @name %>\u00a0<%# herb:debug disable %></p>`)
  })

  test("warns after a non-breaking space at the top of the file", () => {
    expectWarning(MISPLACED_MESSAGE, [1, 1])

    assertOffenses(`\u00a0<%# herb:debug disable %><p><%= @name %></p>`)
  })

  test("warns before the output tag", () => {
    expectWarning(MISPLACED_MESSAGE)

    assertOffenses(`<p><%# herb:debug disable %><%= @name %></p>`)
  })

  test("warns after a silent tag", () => {
    expectWarning(MISPLACED_MESSAGE)

    assertOffenses(`<p><% @name.strip %><%# herb:debug disable %></p>`)
  })

  test("warns after the end of a block", () => {
    expectWarning(MISPLACED_MESSAGE)

    assertOffenses(dedent`
      <%= tag.div do %>
        <%= @name %>
      <% end %><%# herb:debug disable %>
    `)
  })

  test("warns at the top of a conditional branch", () => {
    expectWarning(MISPLACED_MESSAGE, [3, 2])
    expectWarning(MISPLACED_MESSAGE, [6, 2])

    assertOffenses(dedent`
      <p>Text</p>
      <% if @name %>
        <%# herb:debug disable %>
        <%= @name %>
      <% else %>
        <%# herb:debug disable %>
        <%= @other %>
      <% end %>
    `)
  })

  test("warns later in a block", () => {
    expectWarning(MISPLACED_MESSAGE, [3, 2])

    assertOffenses(dedent`
      <%= tag.div do %>
        <p>Text</p>
        <%# herb:debug disable %>
        <%= @name %>
      <% end %>
    `)
  })

  test("warns for an argument other than disable", () => {
    expectWarning("`herb:debug disabled` has no effect, because `herb:debug` only supports `disable`. Use `<%# herb:debug disable %>` to turn off debug markup.", [1, 15])
    expectWarning("`herb:debug disable later` has no effect, because `herb:debug` only supports `disable`. Use `<%# herb:debug disable %>` to turn off debug markup.", [2, 30])

    assertOffenses(dedent`
      <%# herb:debug disabled %>
      <p><%= @name %><%# herb:debug disable later %></p>
    `)
  })

  test("warns for disable followed by a non-breaking space", () => {
    expectWarning("`herb:debug disable\u00a0` has no effect, because `herb:debug` only supports `disable`. Use `<%# herb:debug disable %>` to turn off debug markup.", [1, 30])

    assertOffenses(`<p><%= @name %><%# herb:debug disable\u00a0%></p>`)
  })

  test("warns for disable with a trailing dash", () => {
    expectWarning("`herb:debug disable-` has no effect, because `herb:debug` only supports `disable`. Use `<%# herb:debug disable %>` to turn off debug markup.", [1, 30])

    assertOffenses(`<p><%= @name %><%# herb:debug disable- %></p>`)
  })

  test("warns without an argument", () => {
    expectWarning(MISSING_ARGUMENT_MESSAGE, [1, 0])

    assertOffenses(`<%# herb:debug %>`)
  })
})
