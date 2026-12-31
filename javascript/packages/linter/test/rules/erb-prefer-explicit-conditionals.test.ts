import { describe, test } from "vitest"
import dedent from "dedent"

import { ERBPreferExplicitConditionalsRule } from "../../src/rules/erb-prefer-explicit-conditionals"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ERBPreferExplicitConditionalsRule)

describe("erb-prefer-explicit-conditionals", () => {
  test("flags an inline `if` in an output tag", () => {
    const html = dedent`
      <%= avatar_for(user) if user.avatar? %>
    `

    expectOffense(
      "Prefer an explicit `<% if %>` block over an inline `if` condition. Use `<% if user.avatar? %><%= avatar_for(user) %><% end %>` instead."
    )

    assertOffenses(html)
  })

  test("reports the offense on the conditional keyword", () => {
    const html = dedent`
      <%= avatar_for(user) if user.avatar? %>
    `

    expectOffense(
      "Prefer an explicit `<% if %>` block over an inline `if` condition. Use `<% if user.avatar? %><%= avatar_for(user) %><% end %>` instead.",
      [1, 21]
    )

    assertOffenses(html)
  })

  test("flags an inline `unless` in an output tag", () => {
    const html = dedent`
      <%= badge unless user.admin? %>
    `

    expectOffense(
      "Prefer an explicit `<% unless %>` block over an inline `unless` condition. Use `<% unless user.admin? %><%= badge %><% end %>` instead."
    )

    assertOffenses(html)
  })

  test("flags an inline `if` inside an HTML element", () => {
    const html = dedent`
      <div>
        <%= icon(:check) if done? %>
      </div>
    `

    expectOffense(
      "Prefer an explicit `<% if %>` block over an inline `if` condition. Use `<% if done? %><%= icon(:check) %><% end %>` instead.",
      [2, 19]
    )

    assertOffenses(html)
  })

  test("flags an inline `if` inside an attribute value", () => {
    const html = dedent`
      <div class="<%= "active" if selected %>"></div>
    `

    expectOffense(
      "Prefer an explicit `<% if %>` block over an inline `if` condition. Use `<% if selected %>active<% end %>` instead."
    )

    assertOffenses(html)
  })

  test("suggests the literal as static text when the output is a string literal", () => {
    const html = dedent`
      <%= "Saved" if notice? %>
    `

    expectOffense(
      "Prefer an explicit `<% if %>` block over an inline `if` condition. Use `<% if notice? %>Saved<% end %>` instead."
    )

    assertOffenses(html)
  })

  test("keeps the output tag when the string is interpolated", () => {
    const html = dedent`
      <%= "Hello #{name}" if greeting? %>
    `

    expectOffense(
      'Prefer an explicit `<% if %>` block over an inline `if` condition. Use `<% if greeting? %><%= "Hello #{name}" %><% end %>` instead.'
    )

    assertOffenses(html)
  })

  test("keeps the output tag when the literal would be HTML-escaped", () => {
    const html = dedent`
      <%= "5 > 3" if comparison? %>
    `

    expectOffense(
      'Prefer an explicit `<% if %>` block over an inline `if` condition. Use `<% if comparison? %><%= "5 > 3" %><% end %>` instead.'
    )

    assertOffenses(html)
  })

  test("flags an inline `if` in attribute position", () => {
    const html = dedent`
      <a href="/" <%= 'aria-current=page' if selected %>>About</a>
    `

    expectOffense(
      "Prefer an explicit `<% if %>` block over an inline `if` condition. Use `<% if selected %><%= 'aria-current=page' %><% end %>` instead."
    )

    assertOffenses(html)
  })

  test("flags an inline `if` with a compound condition", () => {
    const html = dedent`
      <%= label if user.present? && user.admin? %>
    `

    expectOffense(
      "Prefer an explicit `<% if %>` block over an inline `if` condition. Use `<% if user.present? && user.admin? %><%= label %><% end %>` instead."
    )

    assertOffenses(html)
  })

  test("flags an inline `if` in a raw output tag", () => {
    const html = dedent`
      <%== markup if render_markup? %>
    `

    expectOffense(
      "Prefer an explicit `<% if %>` block over an inline `if` condition. Use `<% if render_markup? %><%== markup %><% end %>` instead."
    )

    assertOffenses(html)
  })

  test("does not flag an explicit `if` block", () => {
    const html = dedent`
      <% if user.avatar? %>
        <%= avatar_for(user) %>
      <% end %>
    `

    assertNoOffenses(html)
  })

  test("does not flag an explicit `unless` block", () => {
    const html = dedent`
      <% unless user.admin? %>
        <%= badge %>
      <% end %>
    `

    assertNoOffenses(html)
  })

  test("does not flag an explicit `if`/`else` block", () => {
    const html = dedent`
      <% if user.avatar? %>
        <%= avatar_for(user) %>
      <% else %>
        <%= placeholder %>
      <% end %>
    `

    assertNoOffenses(html)
  })

  test("does not flag an inline `if` in a silent tag", () => {
    const html = dedent`
      <% redirect_to root_path if user.nil? %>
    `

    assertNoOffenses(html)
  })

  test("does not flag a ternary", () => {
    const html = dedent`
      <%= user.admin? ? admin_badge : user_badge %>
    `

    assertNoOffenses(html)
  })

  test("flags an inline `if` wrapping a ternary", () => {
    const html = dedent`
      <%= (user.admin? ? admin_badge : user_badge) if user %>
    `

    expectOffense(
      "Prefer an explicit `<% if %>` block over an inline `if` condition. Use `<% if user %><% if user.admin? %><%= admin_badge %><% else %><%= user_badge %><% end %><% end %>` instead."
    )

    assertOffenses(html)
  })

  test("does not flag an output tag without a condition", () => {
    const html = dedent`
      <%= avatar_for(user) %>
    `

    assertNoOffenses(html)
  })

  test("does not flag an ERB comment containing a postfix condition", () => {
    const html = dedent`
      <%# avatar_for(user) if user.avatar? %>
    `

    assertNoOffenses(html)
  })

  test("flags each inline conditional in a document", () => {
    const html = dedent`
      <%= icon(:check) if done? %>
      <%= badge unless user.admin? %>
    `

    expectOffense(
      "Prefer an explicit `<% if %>` block over an inline `if` condition. Use `<% if done? %><%= icon(:check) %><% end %>` instead.",
      [1, 17]
    )

    expectOffense(
      "Prefer an explicit `<% unless %>` block over an inline `unless` condition. Use `<% unless user.admin? %><%= badge %><% end %>` instead.",
      [2, 10]
    )

    assertOffenses(html)
  })
})
