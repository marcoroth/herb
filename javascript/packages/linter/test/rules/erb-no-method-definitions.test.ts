import dedent from "dedent"
import { describe, test } from "vitest"

import { ERBNoMethodDefinitionsRule } from "../../src/rules/erb-no-method-definitions.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(
  ERBNoMethodDefinitionsRule,
)
describe("ERBNoMethodDefinitionsRule", () => {
  test("passes without method definitions", () => {
    assertNoOffenses(dedent`
      <% formatted_date = date.strftime("%B %d") %>
      <p><%= formatted_date %></p>
    `)
  })

  test("ignores lambdas", () => {
    assertNoOffenses(dedent`
      <% format_date = ->(date) { date.strftime("%B %d") } %>
      <p><%= format_date.call(Date.today) %></p>
    `)
  })

  test("ignores strings and comments", () => {
    assertNoOffenses(dedent`
      <%# def format_date(date) %>
      <p><%= "def format_date(date); define_method(:format_date)" %></p>
    `)
  })

  test("reports a method definition across ERB tags at the def keyword", () => {
    expectOffense(
      "Avoid defining methods in ERB templates. Move `format_date` to a helper, presenter, or view component.",
      [1, 3],
    )

    assertOffenses(dedent`
      <% def format_date(date) %>
        <%= date.strftime("%B %d") %>
      <% end %>
    `)
  })

  test("reports an endless method definition", () => {
    expectOffense("Avoid defining methods in ERB templates. Move `format_date` to a helper, presenter, or view component.")

    assertOffenses('<% def format_date(date) = date.strftime("%B %d") %>')
  })

  test("reports a singleton method definition", () => {
    expectOffense("Avoid defining methods in ERB templates. Move `format_date` to a helper, presenter, or view component.")

    assertOffenses(dedent`
      <% def self.format_date(date) %>
        date.strftime("%B %d")
      <% end %>
    `)
  })

  test("reports define_method calls at the call name", () => {
    expectOffense("Avoid defining methods in ERB templates. Move this `define_method` call to a helper, presenter, or view component.", [1, 3])

    assertOffenses(dedent`
      <% define_method(:format_date) { |date| date.strftime("%B %d") } %>
    `)
  })

  test("reports qualified define_method calls", () => {
    expectOffense("Avoid defining methods in ERB templates. Move this `define_method` call to a helper, presenter, or view component.", [1, 14])

    assertOffenses(
      '<% self.class.define_method(:format_date) { |date| date.strftime("%B %d") } %>',
    )
  })

  test("reports every method definition", () => {
    expectOffense("Avoid defining methods in ERB templates. Move `format_date` to a helper, presenter, or view component.")
    expectOffense("Avoid defining methods in ERB templates. Move `admin?` to a helper, presenter, or view component.")

    assertOffenses(dedent`
      <% def format_date(date) %>
        date.strftime("%B %d")
      <% end %>

      <% def admin? %>
        current_user.admin?
      <% end %>
    `)
  })
})
