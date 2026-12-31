import dedent from "dedent"
import { describe, test } from "vitest"

import { ActionViewPreferFormWithRule } from "../../src/rules/actionview-prefer-form-with.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ActionViewPreferFormWithRule)

describe("actionview-prefer-form-with", () => {
  test("passes for `form_with` with a model", () => {
    assertNoOffenses(dedent`
      <%= form_with model: @user do |form| %>
        <%= form.text_field :name %>
      <% end %>
    `)
  })

  test("passes for `form_with` with a namespaced model and a scope", () => {
    assertNoOffenses(dedent`
      <%= form_with model: [:admin, @user], scope: :customer do |form| %>
        <%= form.text_field :name %>
      <% end %>
    `)
  })

  test("passes for `fields_for` nested inside `form_with`", () => {
    assertNoOffenses(dedent`
      <%= form_with model: @user do |form| %>
        <%= form.fields_for :address do |address_form| %>
          <%= address_form.text_field :street %>
        <% end %>
      <% end %>
    `)
  })

  test("passes for a receiverless `fields_for`", () => {
    assertNoOffenses(dedent`
      <%= fields_for :address do |address_form| %>
        <%= address_form.text_field :street %>
      <% end %>
    `)
  })

  test("passes for `form_tag`", () => {
    assertNoOffenses(dedent`
      <%= form_tag session_path do %>
        <%= text_field_tag :email %>
      <% end %>
    `)
  })

  test("passes for `button_to`", () => {
    assertNoOffenses(`<%= button_to "Delete", @post, method: :delete %>`)
  })

  test("passes for a plain `<form>` element", () => {
    assertNoOffenses(dedent`
      <form action="/users" method="post">
        <input type="text" name="name">
      </form>
    `)
  })

  test("passes for a method whose name only starts with `form_for`", () => {
    assertNoOffenses(`<%= form_for_user @user %>`)
  })

  test("passes for `form_for` on a receiver", () => {
    assertNoOffenses(dedent`
      <%= helpers.form_for @user do |form| %>
        <%= form.text_field :name %>
      <% end %>
    `)
  })

  test("passes for a local variable named `form_for`", () => {
    assertNoOffenses(dedent`
      <% form_for = "legacy" %>
      <p><%= form_for %></p>
    `)
  })

  test("passes for `form_for` inside an ERB comment", () => {
    assertNoOffenses(`<%# form_for @user do |form| %>`)
  })

  test("passes for `form_for` inside a string literal", () => {
    assertNoOffenses(`<%= "form_for @user" %>`)
  })

  test("passes for `form_for` in HTML text", () => {
    assertNoOffenses(`<p>Replace form_for with form_with</p>`)
  })

  test("flags `form_for` with a record", () => {
    expectOffense("Prefer the `form_with` helper over `form_for`, which the Rails guides no longer document and describe as discouraged. Pass the record to `form_with` as `model:`, and move an `as:` option to `scope:` and `html:` options to the top level.", [1, 4])

    assertOffenses(dedent`
      <%= form_for @user do |form| %>
        <%= form.text_field :name %>
      <% end %>
    `)
  })

  test("flags `form_for` with a namespaced record and an `as:` option", () => {
    expectOffense("Prefer the `form_with` helper over `form_for`, which the Rails guides no longer document and describe as discouraged. Pass the record to `form_with` as `model:`, and move an `as:` option to `scope:` and `html:` options to the top level.")

    assertOffenses(dedent`
      <%= form_for [:admin, @user], as: :customer do |form| %>
        <%= form.text_field :name %>
      <% end %>
    `)
  })

  test("flags `form_for` with `url:` and `html:` options", () => {
    expectOffense("Prefer the `form_with` helper over `form_for`, which the Rails guides no longer document and describe as discouraged. Pass the record to `form_with` as `model:`, and move an `as:` option to `scope:` and `html:` options to the top level.")

    assertOffenses(dedent`
      <%= form_for @user, url: session_path, html: { class: "login" } do |form| %>
        <%= form.email_field :email %>
      <% end %>
    `)
  })

  test("flags `form_for` with parentheses", () => {
    expectOffense("Prefer the `form_with` helper over `form_for`, which the Rails guides no longer document and describe as discouraged. Pass the record to `form_with` as `model:`, and move an `as:` option to `scope:` and `html:` options to the top level.")

    assertOffenses(dedent`
      <%= form_for(@user) do |form| %>
        <%= form.text_field :name %>
      <% end %>
    `)
  })

  test("flags `form_for` in a silent ERB tag", () => {
    expectOffense("Prefer the `form_with` helper over `form_for`, which the Rails guides no longer document and describe as discouraged. Pass the record to `form_with` as `model:`, and move an `as:` option to `scope:` and `html:` options to the top level.")

    assertOffenses(dedent`
      <% form_for @user do |form| %>
        <%= form.text_field :name %>
      <% end %>
    `)
  })

  test("flags `form_for` nested inside a conditional", () => {
    expectOffense("Prefer the `form_with` helper over `form_for`, which the Rails guides no longer document and describe as discouraged. Pass the record to `form_with` as `model:`, and move an `as:` option to `scope:` and `html:` options to the top level.", [2, 6])

    assertOffenses(dedent`
      <% if @user.persisted? %>
        <%= form_for @user do |form| %>
          <%= form.text_field :name %>
        <% end %>
      <% end %>
    `)
  })

  test("flags `form_for` inside an HTML element", () => {
    expectOffense("Prefer the `form_with` helper over `form_for`, which the Rails guides no longer document and describe as discouraged. Pass the record to `form_with` as `model:`, and move an `as:` option to `scope:` and `html:` options to the top level.")

    assertOffenses(dedent`
      <div class="panel">
        <%= form_for @user do |form| %>
          <%= form.text_field :name %>
        <% end %>
      </div>
    `)
  })

  test("flags every `form_for` in a template", () => {
    expectOffense("Prefer the `form_with` helper over `form_for`, which the Rails guides no longer document and describe as discouraged. Pass the record to `form_with` as `model:`, and move an `as:` option to `scope:` and `html:` options to the top level.", [1, 4])
    expectOffense("Prefer the `form_with` helper over `form_for`, which the Rails guides no longer document and describe as discouraged. Pass the record to `form_with` as `model:`, and move an `as:` option to `scope:` and `html:` options to the top level.", [5, 4])

    assertOffenses(dedent`
      <%= form_for @user do |form| %>
        <%= form.text_field :name %>
      <% end %>

      <%= form_for @account do |form| %>
        <%= form.text_field :name %>
      <% end %>
    `)
  })

  test("flags `form_for` nested inside another `form_for`", () => {
    expectOffense("Prefer the `form_with` helper over `form_for`, which the Rails guides no longer document and describe as discouraged. Pass the record to `form_with` as `model:`, and move an `as:` option to `scope:` and `html:` options to the top level.", [1, 4])
    expectOffense("Prefer the `form_with` helper over `form_for`, which the Rails guides no longer document and describe as discouraged. Pass the record to `form_with` as `model:`, and move an `as:` option to `scope:` and `html:` options to the top level.", [2, 6])

    assertOffenses(dedent`
      <%= form_for @user do |form| %>
        <%= form_for @account do |account_form| %>
          <%= account_form.text_field :name %>
        <% end %>
      <% end %>
    `)
  })
})
