import dedent from "dedent"

import { describe, test } from "vitest"

import { ActionViewNoSilentRenderRule } from "../../src/rules/actionview-no-silent-render.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ActionViewNoSilentRenderRule)

describe("ActionViewNoSilentRenderRule", () => {
  test("valid render with output tag", () => {
    assertNoOffenses(dedent`
      <%= render "shared/error" %>
    `)
  })

  test("valid render partial with output tag", () => {
    assertNoOffenses(dedent`
      <%= render partial: "comment", collection: @comments %>
    `)
  })

  test("valid render instance variable with output tag", () => {
    assertNoOffenses(dedent`
      <%= render @product %>
    `)
  })

  test("valid non-render silent tag", () => {
    assertNoOffenses(dedent`
      <% @products.each do |product| %>
      <% end %>
    `)
  })

  test("invalid render with silent tag", () => {
    expectOffense("Avoid using `<% %>` with `render`. Use `<%= %>` to ensure the rendered content is output.")

    assertOffenses(dedent`
      <% render "shared/error" %>
    `)
  })

  test("invalid render partial with silent tag", () => {
    expectOffense("Avoid using `<% %>` with `render`. Use `<%= %>` to ensure the rendered content is output.")

    assertOffenses(dedent`
      <% render partial: "comment", collection: @comments %>
    `)
  })

  test("invalid render instance variable with silent tag", () => {
    expectOffense("Avoid using `<% %>` with `render`. Use `<%= %>` to ensure the rendered content is output.")

    assertOffenses(dedent`
      <% render @product %>
    `)
  })

  test("invalid render with trimming silent tag", () => {
    expectOffense("Avoid using `<%- %>` with `render`. Use `<%= %>` to ensure the rendered content is output.")

    assertOffenses(dedent`
      <%- render "shared/error" -%>
    `)
  })

  test("multiple silent renders", () => {
    expectOffense("Avoid using `<% %>` with `render`. Use `<%= %>` to ensure the rendered content is output.")
    expectOffense("Avoid using `<% %>` with `render`. Use `<%= %>` to ensure the rendered content is output.")

    assertOffenses(dedent`
      <% render "shared/header" %>
      <% render "shared/footer" %>
    `)
  })

  test("mixed valid and invalid renders", () => {
    expectOffense("Avoid using `<% %>` with `render`. Use `<%= %>` to ensure the rendered content is output.")

    assertOffenses(dedent`
      <%= render "shared/header" %>
      <% render "shared/footer" %>
    `)
  })

  test("render with parentheses", () => {
    expectOffense("Avoid using `<% %>` with `render`. Use `<%= %>` to ensure the rendered content is output.")

    assertOffenses(dedent`
      <% render("shared/error") %>
    `)
  })

  test("valid escaped render in a generator template", () => {
    assertNoOffenses(dedent`
      <%% cache [menu, @page] do %>
        <ul class="nav">
          <%%= render partial: menu.to_partial_path, collection: menu.children %>
        </ul>
      <%% end %>
    `)
  })

  test("valid escaped silent render", () => {
    assertNoOffenses(dedent`
      <%% render "shared/error" %>
    `)
  })
})
