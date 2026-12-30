import dedent from "dedent"

import { describe, test } from "vitest"

import { ERBNoThenInControlFlowRule } from "../../src/rules/erb-no-then-in-control-flow.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ERBNoThenInControlFlowRule)

describe("ERBNoThenInControlFlowRule", () => {
  describe("if", () => {
    test("valid if without then", () => {
      assertNoOffenses(dedent`
        <% if condition %>
          yes
        <% end %>
      `)
    })

    test("invalid if with then", () => {
      expectOffense("Avoid using `then` in `if` expressions inside ERB templates. Use the multiline block form instead.")

      assertOffenses(dedent`
        <% if condition then %>
          yes
        <% end %>
      `)
    })
  })

  describe("elsif", () => {
    test("valid elsif without then", () => {
      assertNoOffenses(dedent`
        <% if condition %>
          yes
        <% elsif other_condition %>
          no
        <% end %>
      `)
    })

    test("invalid elsif with then", () => {
      expectOffense("Avoid using `then` in `elsif` expressions inside ERB templates. Use the multiline block form instead.")

      assertOffenses(dedent`
        <% if condition %>
          yes
        <% elsif other_condition then %>
          no
        <% end %>
      `)
    })
  })

  describe("unless", () => {
    test("valid unless without then", () => {
      assertNoOffenses(dedent`
        <% unless logged_in? %>
          please log in
        <% end %>
      `)
    })

    test("invalid unless with then", () => {
      expectOffense("Avoid using `then` in `unless` expressions inside ERB templates. Use the multiline block form instead.")

      assertOffenses(dedent`
        <% unless condition then %>
          please log in
        <% end %>
      `)
    })
  })

  describe("case/when", () => {
    test("valid case/when without then", () => {
      assertNoOffenses(dedent`
        <% case status %>
        <% when :ok %>
          success
        <% when :error %>
          failure
        <% else %>
          unknown
        <% end %>
      `)
    })

    test("invalid when with then", () => {
      expectOffense("Avoid using `then` in `when` expressions inside ERB templates. Use the multiline block form instead.")

      assertOffenses(dedent`
        <% case status %>
        <% when :ok then %>
          success
        <% end %>
      `)
    })
  })

  describe("case/in", () => {
    test("valid case/in without then", () => {
      assertNoOffenses(dedent`
        <% case value %>
        <% in Integer %>
          number
        <% in String %>
          string
        <% end %>
      `)
    })

    test("invalid in with then", () => {
      expectOffense("Avoid using `then` in `in` expressions inside ERB templates. Use the multiline block form instead.")

      assertOffenses(dedent`
        <% case value %>
        <% in Integer then %>
          number
        <% end %>
      `)
    })
  })

  describe("multiple offenses", () => {
    test("reports multiple then keywords", () => {
      expectOffense("Avoid using `then` in `if` expressions inside ERB templates. Use the multiline block form instead.")
      expectOffense("Avoid using `then` in `elsif` expressions inside ERB templates. Use the multiline block form instead.")

      assertOffenses(dedent`
        <% if condition then %>
          yes
        <% elsif other then %>
          no
        <% end %>
      `)
    })

    test("no offenses for inline case/when with then in a single ERB tag", () => {
      assertNoOffenses(dedent`
        <% header_error = case
          when header.blank? then t(".required")
          when @form.headers.count(header) > 1 then t(".duplicate")
          end %>
        `)
    })

    test("reports multiple when with then keywords", () => {
      expectOffense("Avoid using `then` in `when` expressions inside ERB templates. Use the multiline block form instead.")
      expectOffense("Avoid using `then` in `when` expressions inside ERB templates. Use the multiline block form instead.")

      assertOffenses(dedent`
        <% header_error = case %>
        <% when header.blank? then t(".required") %>
        <% when @form.headers.count(header) > 1 then t(".duplicate") %>
        <% end %>
      `)
    })
  })

  describe("ternary operators", () => {
    test("valid if with ternary in condition", () => {
      assertNoOffenses(dedent`
        <% if v2 = (@smart_values[k] || {})[v.nil? ? v : v.to_s] %>
          <div class="text-muted"><%= v2 %></div>
        <% end %>
      `)
    })

    test("valid unless with ternary in condition", () => {
      assertNoOffenses(dedent`
        <% unless (admin? ? user.active? : user.confirmed?) %>
          content
        <% end %>
      `)
    })

    test("valid elsif with ternary in condition", () => {
      assertNoOffenses(dedent`
        <% if a %>
          A
        <% elsif b ? c : d %>
          B
        <% end %>
      `)
    })

    test("invalid if with ternary in condition and then", () => {
      expectOffense("Avoid using `then` in `if` expressions inside ERB templates. Use the multiline block form instead.")

      assertOffenses(dedent`
        <% if a ? b : c then %>
          content
        <% end %>
      `)
    })

    test("invalid elsif with ternary in condition and then", () => {
      expectOffense("Avoid using `then` in `elsif` expressions inside ERB templates. Use the multiline block form instead.")

      assertOffenses(dedent`
        <% if a %>
          A
        <% elsif b ? c : d then %>
          B
        <% end %>
      `)
    })

    test("valid when with ternary containing then in a string", () => {
      assertNoOffenses(dedent`
        <% case value %>
        <% when a == "then" ? 1 : 2 %>
          content
        <% end %>
      `)
    })
  })

  describe("escaped ERB tags", () => {
    test("reports then in escaped if", () => {
      expectOffense("Avoid using `then` in `if` expressions inside ERB templates. Use the multiline block form instead.")

      assertOffenses(dedent`
        <%% if condition then %>
          yes
        <%% end %>
      `)
    })
  })
})
