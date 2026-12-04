import dedent from "dedent"

import { describe, test } from "vitest"
import { createLinterTest } from "../helpers/linter-test-helper.js"

import { ActionViewNoDuplicateYieldRule } from "../../src/rules/actionview-no-duplicate-yield.js"

const { expectNoOffenses, expectError, assertOffenses } = createLinterTest(ActionViewNoDuplicateYieldRule)

const message = (line: number) =>
  `\`yield\` is already called on line ${line}. Calling it again renders the same content twice.`

describe("actionview-no-duplicate-yield", () => {
  describe("examples from the issue", () => {
    test("passes with a single yield in a layout", () => {
      expectNoOffenses(dedent`
        <html>
          <body>
            <%= yield %>
          </body>
        </html>
      `)
    })

    test("passes with named yields alongside a single bare yield", () => {
      expectNoOffenses(dedent`
        <head>
          <%= yield :head %>
        </head>
        <body>
          <%= yield :sidebar %>
          <%= yield %>
        </body>
      `)
    })

    test("passes with yields in mutually exclusive if/else branches", () => {
      expectNoOffenses(dedent`
        <% if sidebar? %>
          <div class="with-sidebar"><%= yield %></div>
        <% else %>
          <%= yield %>
        <% end %>
      `)
    })

    test("passes when the yield result is assigned to a local and reused", () => {
      expectNoOffenses(dedent`
        <% content = yield %>
        <div class="desktop"><%= content %></div>
        <div class="mobile"><%= content %></div>
      `)
    })

    test("fails with two bare yields in a layout", () => {
      expectError(message(3), [4, 24])

      assertOffenses(dedent`
        <html>
          <body>
            <div class="desktop"><%= yield %></div>
            <div class="mobile"><%= yield %></div>
          </body>
        </html>
      `)
    })

    test("fails with two bare yields after an unrelated conditional", () => {
      expectError(message(4), [5, 8])

      assertOffenses(dedent`
        <% if sidebar? %>
          <aside><%= render "sidebar" %></aside>
        <% end %>
        <%= yield %>
        <footer><%= yield %></footer>
      `)
    })
  })

  describe("what counts as a bare yield", () => {
    test("passes with no yield at all", () => {
      expectNoOffenses(`<p>Hello</p>`)
    })

    test("passes with the same named yield twice", () => {
      // Named yields read from content_for and do not re-render the view.
      expectNoOffenses(dedent`
        <%= yield :title %>
        <title><%= yield :title %></title>
      `)
    })

    test("passes with parenthesized named yields", () => {
      expectNoOffenses(dedent`
        <%= yield(:sidebar) %>
        <%= yield(:sidebar) %>
      `)
    })

    test("passes with yields that pass arguments to the block", () => {
      expectNoOffenses(dedent`
        <%= yield item %>
        <%= yield item %>
      `)
    })

    test("passes with one bare yield and one named yield", () => {
      expectNoOffenses(dedent`
        <%= yield %>
        <%= yield :footer %>
      `)
    })

    test("passes when yield only appears in a string or comment", () => {
      expectNoOffenses(dedent`
        <%= yield %>
        <%= "yield" %>
        <%# yield %>
      `)
    })

    test("fails for yield() with empty parentheses", () => {
      expectError(message(1), [2, 0])

      assertOffenses(dedent`
        <%= yield %>
        <%= yield() %>
      `)
    })

    test("fails when one of the yields is assigned to a local", () => {
      expectError(message(1), [2, 0])

      assertOffenses(dedent`
        <% content = yield %>
        <%= yield %>
      `)
    })

    test("fails for a bare yield with a method call on the result", () => {
      expectError(message(1), [2, 0])

      assertOffenses(dedent`
        <%= yield %>
        <%= yield.presence || "Nothing here" %>
      `)
    })

    test("fails for a bare yield guarded by a modifier if", () => {
      expectError(message(1), [2, 0])

      assertOffenses(dedent`
        <%= yield if block_given? %>
        <%= yield if block_given? %>
      `)
    })

    test("fails for a bare yield passed to a helper in a trimmed tag", () => {
      expectError(message(1), [2, 0])

      assertOffenses(dedent`
        <%= yield %>
        <%= format_html yield -%>
      `)
    })

    test("passes with a named yield interpolated in a string", () => {
      expectNoOffenses(dedent`
        <title><%= content_for?(:title) ? "#{yield(:title)} - " : "" %>Site</title>
        <%= yield %>
      `)
    })
  })

  describe("counting", () => {
    test("reports every extra yield, pointing at the first one", () => {
      expectError(message(1), [2, 0])
      expectError(message(1), [3, 0])

      assertOffenses(dedent`
        <%= yield %>
        <%= yield %>
        <%= yield %>
      `)
    })
  })

  describe("control flow", () => {
    test("passes with yields in if/elsif/else branches", () => {
      expectNoOffenses(dedent`
        <% if a? %>
          <%= yield %>
        <% elsif b? %>
          <%= yield %>
        <% else %>
          <%= yield %>
        <% end %>
      `)
    })

    test("passes with yields in unless/else branches", () => {
      expectNoOffenses(dedent`
        <% unless compact? %>
          <div class="wide"><%= yield %></div>
        <% else %>
          <%= yield %>
        <% end %>
      `)
    })

    test("passes with yields in case/when branches", () => {
      expectNoOffenses(dedent`
        <% case layout %>
        <% when :wide %>
          <div class="wide"><%= yield %></div>
        <% when :narrow %>
          <div class="narrow"><%= yield %></div>
        <% else %>
          <%= yield %>
        <% end %>
      `)
    })

    test("fails when a yield inside an if is followed by a yield after it", () => {
      // The if branch may run, and then the yield after it runs too.
      expectError(message(2), [4, 0])

      assertOffenses(dedent`
        <% if sidebar? %>
          <%= yield %>
        <% end %>
        <%= yield %>
      `)
    })

    test("fails when a yield before an if is followed by a yield inside it", () => {
      expectError(message(1), [3, 2])

      assertOffenses(dedent`
        <%= yield %>
        <% if sidebar? %>
          <%= yield %>
        <% end %>
      `)
    })

    test("fails with two yields in the same branch", () => {
      expectError(message(2), [3, 2])

      assertOffenses(dedent`
        <% if sidebar? %>
          <%= yield %>
          <%= yield %>
        <% end %>
      `)
    })

    test("fails with yields in two separate conditionals", () => {
      // Both conditions can be true at the same time.
      expectError(message(2), [5, 2])

      assertOffenses(dedent`
        <% if a? %>
          <%= yield %>
        <% end %>
        <% if b? %>
          <%= yield %>
        <% end %>
      `)
    })

    test("passes with yields in exclusive branches of a nested conditional", () => {
      expectNoOffenses(dedent`
        <% if outer? %>
          <% if inner? %>
            <%= yield %>
          <% else %>
            <%= yield %>
          <% end %>
        <% end %>
      `)
    })

    test("fails when a block wraps one yield and another is outside", () => {
      expectError(message(2), [4, 0])

      assertOffenses(dedent`
        <%= tag.div class: "card" do %>
          <%= yield %>
        <% end %>
        <%= yield %>
      `)
    })

    test("fails when a nested conditional yields and its enclosing branch yields again", () => {
      // The inner if and the yield after it are in the same outer branch, so both can run.
      expectError(message(3), [5, 2])

      assertOffenses(dedent`
        <% if outer? %>
          <% if inner? %>
            <%= yield %>
          <% end %>
          <%= yield %>
        <% end %>
      `)
    })

    test("fails when an elsif branch yields twice", () => {
      expectError(message(4), [5, 2])

      assertOffenses(dedent`
        <% if a? %>
          <%= yield %>
        <% elsif b? %>
          <%= yield %>
          <%= yield %>
        <% end %>
      `)
    })

    test("passes with yields in case/in branches", () => {
      expectNoOffenses(dedent`
        <% case layout %>
        <% in :wide %>
          <div class="wide"><%= yield %></div>
        <% in :narrow %>
          <div class="narrow"><%= yield %></div>
        <% end %>
      `)
    })

    test("fails when a loop yields and the template yields again after it", () => {
      expectError(message(2), [4, 0])

      assertOffenses(dedent`
        <% items.each do |item| %>
          <%= yield %>
        <% end %>
        <%= yield %>
      `)
    })

    test("passes with yields in the branches of a ternary inside one tag", () => {
      expectNoOffenses(dedent`
        <%= wide? ? tag.div(yield, class: "wide") : yield %>
      `)
    })

    // Open question: the issue does not say what to do with loops.
    // A bare yield inside a loop re-renders the content on every iteration.
    test.todo("decide whether a single bare yield inside a loop should be reported", () => {
      assertOffenses(dedent`
        <% items.each do |item| %>
          <%= yield %>
        <% end %>
      `)
    })
  })
})
