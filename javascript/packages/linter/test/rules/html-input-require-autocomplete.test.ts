import dedent from "dedent"

import { describe, test } from "vitest"
import { createLinterTest } from "../helpers/linter-test-helper.js"

import { HTMLInputRequireAutocompleteRule } from "../../src/rules/html-input-require-autocomplete.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(HTMLInputRequireAutocompleteRule)

describe("HTMLInputRequireAutocompleteRule", () => {
  test("when autocomplete is present on input types", () => {
    assertNoOffenses(dedent`
      <input type="email" autocomplete="foo">
    `)
  })

  test("when input type does not require autocomplete attribute and it is not present", () => {
    assertNoOffenses(dedent`
      <input type="bar">
    `)
  })

  test("when input type requires autocomplete attribute and it is not present", () => {
    expectOffense("Add an `autocomplete` attribute to improve form accessibility. Use a specific value (e.g., `autocomplete=\"email\"`), `autocomplete=\"on\"` for defaults, or `autocomplete=\"off\"` to disable.")

    assertOffenses(dedent`
      <input type="email">
    `)
  })

  test("when input is disabled", () => {
    assertNoOffenses(dedent`
      <input type="email" disabled>
    `)
  })

  test("when input is disabled with a value", () => {
    assertNoOffenses(dedent`
      <input type="email" disabled="disabled">
    `)
  })

  test("when input is dynamically disabled", () => {
    assertNoOffenses(dedent`
      <input type="email" disabled="<%= disabled? %>">
    `)
  })

  describe.todo("Action View Helpers", () => {
    const formHelpersRequiringAutocomplete = [
      'date_field_tag',
      'color_field_tag',
      'email_field_tag',
      'text_field_tag',
      'utf8_enforcer_tag',
      'month_field_tag',
      'number_field_tag',
      'password_field_tag',
      'search_field_tag',
      'telephone_field_tag',
      'time_field_tag',
      'url_field_tag',
      'week_field_tag',
    ]

    formHelpersRequiringAutocomplete.forEach(formHelper => {
      test(`usage of "${formHelper}" helper with autocomplete value`, () => {
        assertNoOffenses(dedent`
          <%= text_field_tag 'foo', autocomplete: 'foo' %>
        `)
      })

      test(`usage of "${formHelper}" helper without autocomplete value`, () => {
        expectOffense("Add an `autocomplete` attribute to improve form accessibility. Use a specific value (e.g., `autocomplete=\"email\"`), `autocomplete=\"on\"` for defaults, or `autocomplete=\"off\"` to disable.")

        assertNoOffenses(dedent`
          <%= ${formHelper} 'foo' autocomplete: 'foo' %>
        `)
      })
    })
  })
})
