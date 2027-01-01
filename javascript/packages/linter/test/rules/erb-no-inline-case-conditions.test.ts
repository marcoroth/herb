import dedent from "dedent"

import { describe, test } from "vitest"

import { ERBNoInlineCaseConditionsRule } from "../../src/rules/erb-no-inline-case-conditions.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectWarning, assertOffenses } = createLinterTest(ERBNoInlineCaseConditionsRule)

describe("ERBNoInlineCaseConditionsRule", () => {
  describe("case/when", () => {
    test("valid case/when in separate ERB tags", () => {
      expectNoOffenses(dedent`
        <% case variable %>
        <% when "a" %>
          A
        <% when "b" %>
          B
        <% else %>
          Other
        <% end %>
      `)
    })

    test("invalid inline case/when", () => {
      expectWarning('A `case` statement and its first `when` condition share an ERB tag. Use separate ERB tags for `case` and its conditions (e.g., `<% case x %>` followed by `<% when y %>`).')

      assertOffenses(dedent`
        <% case variable when "a" %>
          A
        <% when "b" %>
          B
        <% end %>
      `)
    })

    test("invalid case/when on newline in same tag", () => {
      expectWarning('A `case` statement and its first `when` condition share an ERB tag. Use separate ERB tags for `case` and its conditions (e.g., `<% case x %>` followed by `<% when y %>`).')

      assertOffenses(`<% case variable\n   when "a" %>\n  A\n<% when "b" %>\n  B\n<% end %>`)
    })
  })

  describe("case/in", () => {
    test("valid case/in in separate ERB tags", () => {
      expectNoOffenses(dedent`
        <% case value %>
        <% in 1 %>
          One
        <% in 2 %>
          Two
        <% else %>
          Other
        <% end %>
      `)
    })

    test("invalid case/in on newline in same tag", () => {
      expectWarning('A `case` statement and its first `in` condition share an ERB tag. Use separate ERB tags for `case` and its conditions (e.g., `<% case x %>` followed by `<% in y %>`).')

      assertOffenses(`<% case value\n   in 1 %>\n  One\n<% in 2 %>\n  Two\n<% end %>`)
    })
  })

  describe("case completed within the same tag", () => {
    test("complete case/when inside a block opener", () => {
      expectNoOffenses(dedent`
        <% items.each do |element|
          x = case type
          when "a"
            1
          end %>
          <p>hi</p>
        <% end %>
      `)
    })

    test("complete case/when before a block opener", () => {
      expectNoOffenses(dedent`
        <% x = case type
           when "a"
             1
           end
           items.each do |element| %>
          <p>hi</p>
        <% end %>
      `)
    })

    test("complete case/in before an if", () => {
      expectNoOffenses(dedent`
        <% x = case type
           in String
             1
           end
           if x %>
          <p>hi</p>
        <% end %>
      `)
    })

    test("complete case/when before an open case with its first condition", () => {
      expectWarning('A `case` statement and its first `when` condition share an ERB tag. Use separate ERB tags for `case` and its conditions (e.g., `<% case x %>` followed by `<% when y %>`).')

      assertOffenses(dedent`
        <% x = case type
           when "a"
             1
           end
           case kind
           when "b" %>
          <p>hi</p>
        <% end %>
      `)
    })
  })

  describe("escaped ERB tags", () => {
    test("reports inline case conditions in escaped tag", () => {
      expectWarning('A `case` statement and its first `when` condition share an ERB tag. Use separate ERB tags for `case` and its conditions (e.g., `<% case x %>` followed by `<% when y %>`).')

      assertOffenses(`<%% case value when 1 %>\n  One\n<%% end %>`)
    })
  })
})
