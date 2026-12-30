import dedent from "dedent"

import { describe, test } from "vitest"
import { createLinterTest } from "../helpers/linter-test-helper.js"

import { ActionViewNoDuplicateYieldRule } from "../../src/rules/actionview-no-duplicate-yield.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ActionViewNoDuplicateYieldRule)

describe("actionview-no-duplicate-yield", () => {
  describe("examples from the issue", () => {
    test("passes with a single yield in a layout", () => {
      assertNoOffenses(dedent`
        <html>
          <body>
            <%= yield %>
          </body>
        </html>
      `)
    })

    test("passes with named yields alongside a single bare yield", () => {
      assertNoOffenses(dedent`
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
      assertNoOffenses(dedent`
        <% if sidebar? %>
          <div class="with-sidebar"><%= yield %></div>
        <% else %>
          <%= yield %>
        <% end %>
      `)
    })

    test("passes when the yield result is assigned to a local and reused", () => {
      assertNoOffenses(dedent`
        <% content = yield %>
        <div class="desktop"><%= content %></div>
        <div class="mobile"><%= content %></div>
      `)
    })

    test("fails with two bare yields in a layout", () => {
      expectOffense("`yield` is already called on line 3. Calling it again renders the same content twice.", [4, 24])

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
      expectOffense("`yield` is already called on line 4. Calling it again renders the same content twice.", [5, 8])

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
      assertNoOffenses(`<p>Hello</p>`)
    })

    test("passes with the same named yield twice", () => {
      assertNoOffenses(dedent`
        <%= yield :title %>
        <title><%= yield :title %></title>
      `)
    })

    test("passes with parenthesized named yields", () => {
      assertNoOffenses(dedent`
        <%= yield(:sidebar) %>
        <%= yield(:sidebar) %>
      `)
    })

    test("passes with yields that pass arguments to the block", () => {
      assertNoOffenses(dedent`
        <%= yield item %>
        <%= yield item %>
      `)
    })

    test("passes with one bare yield and one named yield", () => {
      assertNoOffenses(dedent`
        <%= yield %>
        <%= yield :footer %>
      `)
    })

    test("passes when yield only appears in a string or comment", () => {
      assertNoOffenses(dedent`
        <%= yield %>
        <%= "yield" %>
        <%# yield %>
      `)
    })

    test("fails for yield() with empty parentheses", () => {
      expectOffense("`yield` is already called on line 1. Calling it again renders the same content twice.", [2, 0])

      assertOffenses(dedent`
        <%= yield %>
        <%= yield() %>
      `)
    })

    test("fails when one of the yields is assigned to a local", () => {
      expectOffense("`yield` is already called on line 1. Calling it again renders the same content twice.", [2, 0])

      assertOffenses(dedent`
        <% content = yield %>
        <%= yield %>
      `)
    })

    test("fails for a bare yield with a method call on the result", () => {
      expectOffense("`yield` is already called on line 1. Calling it again renders the same content twice.", [2, 0])

      assertOffenses(dedent`
        <%= yield %>
        <%= yield.presence || "Nothing here" %>
      `)
    })

    test("fails for a bare yield guarded by a modifier if", () => {
      expectOffense("`yield` is already called on line 1. Calling it again renders the same content twice.", [2, 0])

      assertOffenses(dedent`
        <%= yield if block_given? %>
        <%= yield if block_given? %>
      `)
    })

    test("fails for a bare yield passed to a helper in a trimmed tag", () => {
      expectOffense("`yield` is already called on line 1. Calling it again renders the same content twice.", [2, 0])

      assertOffenses(dedent`
        <%= yield %>
        <%= format_html yield -%>
      `)
    })

    test("passes with a named yield interpolated in a string", () => {
      assertNoOffenses(dedent`
        <title><%= content_for?(:title) ? "#{yield(:title)} - " : "" %>Site</title>
        <%= yield %>
      `)
    })
  })

  describe("counting", () => {
    test("reports every extra yield, pointing at the first one", () => {
      expectOffense("`yield` is already called on line 1. Calling it again renders the same content twice.", [2, 0])
      expectOffense("`yield` is already called on line 1. Calling it again renders the same content twice.", [3, 0])

      assertOffenses(dedent`
        <%= yield %>
        <%= yield %>
        <%= yield %>
      `)
    })
  })

  describe("control flow", () => {
    test("passes with yields in if/elsif/else branches", () => {
      assertNoOffenses(dedent`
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
      assertNoOffenses(dedent`
        <% unless compact? %>
          <div class="wide"><%= yield %></div>
        <% else %>
          <%= yield %>
        <% end %>
      `)
    })

    test("passes with yields in case/when branches", () => {
      assertNoOffenses(dedent`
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
      expectOffense("`yield` is already called on line 2. Calling it again renders the same content twice.", [4, 0])

      assertOffenses(dedent`
        <% if sidebar? %>
          <%= yield %>
        <% end %>
        <%= yield %>
      `)
    })

    test("fails when a yield before an if is followed by a yield inside it", () => {
      expectOffense("`yield` is already called on line 1. Calling it again renders the same content twice.", [3, 2])

      assertOffenses(dedent`
        <%= yield %>
        <% if sidebar? %>
          <%= yield %>
        <% end %>
      `)
    })

    test("fails with two yields in the same branch", () => {
      expectOffense("`yield` is already called on line 2. Calling it again renders the same content twice.", [3, 2])

      assertOffenses(dedent`
        <% if sidebar? %>
          <%= yield %>
          <%= yield %>
        <% end %>
      `)
    })

    test("fails with yields in two separate conditionals", () => {
      expectOffense("`yield` is already called on line 2. Calling it again renders the same content twice.", [5, 2])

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
      assertNoOffenses(dedent`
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
      expectOffense("`yield` is already called on line 2. Calling it again renders the same content twice.", [4, 0])

      assertOffenses(dedent`
        <%= tag.div class: "card" do %>
          <%= yield %>
        <% end %>
        <%= yield %>
      `)
    })

    test("fails when a nested conditional yields and its enclosing branch yields again", () => {
      expectOffense("`yield` is already called on line 3. Calling it again renders the same content twice.", [5, 2])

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
      expectOffense("`yield` is already called on line 4. Calling it again renders the same content twice.", [5, 2])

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
      assertNoOffenses(dedent`
        <% case layout %>
        <% in :wide %>
          <div class="wide"><%= yield %></div>
        <% in :narrow %>
          <div class="narrow"><%= yield %></div>
        <% end %>
      `)
    })

    test("passes with yields in the branches of a ternary inside one tag", () => {
      assertNoOffenses(dedent`
        <%= wide? ? tag.div(yield, class: "wide") : yield %>
      `)
    })
  })

  describe("yields in conditions", () => {
    test("fails for a bare yield in an if condition after a yield", () => {
      expectOffense("`yield` is already called on line 1. Calling it again renders the same content twice.", [2, 0])

      assertOffenses(dedent`
        <%= yield %>
        <% if yield.present? %>
          <p>Content exists</p>
        <% end %>
      `)
    })

    test("fails for a bare yield in an unless condition after a yield", () => {
      expectOffense("`yield` is already called on line 1. Calling it again renders the same content twice.", [2, 0])

      assertOffenses(dedent`
        <%= yield %>
        <% unless yield.blank? %>
          <p>Content exists</p>
        <% end %>
      `)
    })

    test("fails for a bare yield in an if condition and another in its branch", () => {
      expectOffense("`yield` is already called on line 1. Calling it again renders the same content twice.", [2, 2])

      assertOffenses(dedent`
        <% if yield.present? %>
          <%= yield %>
        <% end %>
      `)
    })

    test("fails for a bare yield in an elsif condition and another in its branch", () => {
      expectOffense("`yield` is already called on line 3. Calling it again renders the same content twice.", [4, 2])

      assertOffenses(dedent`
        <% if compact? %>
          <p>Compact</p>
        <% elsif yield.present? %>
          <%= yield %>
        <% end %>
      `)
    })

    test("fails for a bare yield in an elsif condition and another in the following else", () => {
      expectOffense("`yield` is already called on line 2. Calling it again renders the same content twice.", [5, 2])

      assertOffenses(dedent`
        <% if compact? %>
        <% elsif yield.empty? %>
          <p>Empty</p>
        <% else %>
          <%= yield %>
        <% end %>
      `)
    })

    test("fails for a bare yield in an elsif condition and another in a later elsif", () => {
      expectOffense("`yield` is already called on line 3. Calling it again renders the same content twice.", [6, 2])

      assertOffenses(dedent`
        <% if compact? %>
          <p>Compact</p>
        <% elsif yield.empty? %>
          <p>Empty</p>
        <% elsif wide? %>
          <%= yield %>
        <% end %>
      `)
    })

    test("passes with a bare yield in an if body and another in a later elsif condition", () => {
      assertNoOffenses(dedent`
        <% if compact? %>
          <%= yield %>
        <% elsif yield.present? %>
          <p>Content exists</p>
        <% end %>
      `)
    })

    test("passes with a named yield in an if condition", () => {
      assertNoOffenses(dedent`
        <% if yield(:sidebar).present? %>
          <aside><%= yield :sidebar %></aside>
        <% end %>
        <%= yield %>
      `)
    })
  })

  describe("begin/rescue", () => {
    test("fails for a yield before a begin and another in its else inside a conditional", () => {
      expectOffense("`yield` is already called on line 2. Calling it again renders the same content twice.", [8, 4])

      assertOffenses(dedent`
        <% if outer? %>
          <%= yield %>
          <% begin %>
            <% risky %>
          <% rescue %>
            <% nil %>
          <% else %>
            <%= yield %>
          <% end %>
        <% end %>
      `)
    })

    test("fails for a yield in a begin body and another in its else", () => {
      expectOffense("`yield` is already called on line 2. Calling it again renders the same content twice.", [6, 2])

      assertOffenses(dedent`
        <% begin %>
          <%= yield %>
        <% rescue %>
          <% nil %>
        <% else %>
          <%= yield %>
        <% end %>
      `)
    })
  })

  describe("loops", () => {
    test("fails for a bare yield inside an each loop", () => {
      expectOffense("`yield` is called inside a loop. It renders the same content on every iteration.", [2, 2])

      assertOffenses(dedent`
        <% items.each do |item| %>
          <%= yield %>
        <% end %>
      `)
    })

    test("fails for a bare yield inside a times loop", () => {
      expectOffense("`yield` is called inside a loop. It renders the same content on every iteration.", [2, 2])

      assertOffenses(dedent`
        <% 3.times do %>
          <%= yield %>
        <% end %>
      `)
    })

    test("fails for a bare yield inside a while loop", () => {
      expectOffense("`yield` is called inside a loop. It renders the same content on every iteration.", [2, 2])

      assertOffenses(dedent`
        <% while more? %>
          <%= yield %>
        <% end %>
      `)
    })

    test("fails for a bare yield inside an until loop", () => {
      expectOffense("`yield` is called inside a loop. It renders the same content on every iteration.", [2, 2])

      assertOffenses(dedent`
        <% until done? %>
          <%= yield %>
        <% end %>
      `)
    })

    test("fails for a bare yield inside a for loop", () => {
      expectOffense("`yield` is called inside a loop. It renders the same content on every iteration.", [2, 2])

      assertOffenses(dedent`
        <% for item in items %>
          <%= yield %>
        <% end %>
      `)
    })

    test("fails for a bare yield inside a conditional inside a loop", () => {
      expectOffense("`yield` is called inside a loop. It renders the same content on every iteration.", [3, 4])

      assertOffenses(dedent`
        <% items.each do |item| %>
          <% if item.featured? %>
            <%= yield %>
          <% end %>
        <% end %>
      `)
    })

    test("fails for a loop that yields and a yield after the loop", () => {
      expectOffense("`yield` is called inside a loop. It renders the same content on every iteration.", [2, 2])
      expectOffense("`yield` is already called on line 2. Calling it again renders the same content twice.", [4, 0])

      assertOffenses(dedent`
        <% items.each do |item| %>
          <%= yield %>
        <% end %>
        <%= yield %>
      `)
    })

    test("fails for yields in both branches of a conditional inside a loop", () => {
      expectOffense("`yield` is called inside a loop. It renders the same content on every iteration.", [3, 4])
      expectOffense("`yield` is called inside a loop. It renders the same content on every iteration.", [5, 4])

      assertOffenses(dedent`
        <% items.each do |item| %>
          <% if item %>
            <%= yield %>
          <% else %>
            <%= yield %>
          <% end %>
        <% end %>
      `)
    })

    test("passes for a bare yield inside a non-iterating block", () => {
      assertNoOffenses(dedent`
        <%= tag.div class: "card" do %>
          <%= yield %>
        <% end %>
      `)
    })

    test("passes for a yield with arguments inside a loop", () => {
      assertNoOffenses(dedent`
        <% items.each do |item| %>
          <%= yield item %>
        <% end %>
      `)
    })

    test("passes for a named yield inside a loop", () => {
      assertNoOffenses(dedent`
        <% items.each do |item| %>
          <%= yield :item %>
        <% end %>
      `)
    })
  })
})
