import { describe, test } from "vitest"
import dedent from "dedent"

import { ERBPreferEachOverMapRule } from "../../src/rules/erb-prefer-each-over-map"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ERBPreferEachOverMapRule)

describe("erb-prefer-each-over-map", () => {
  test("flags a silent map block", () => {
    const html = dedent`
      <% @users.map do |user| %>
        <p><%= user.name %></p>
      <% end %>
    `

    expectOffense('`map` builds a new collection that is then discarded. Use `each` instead, or output the result with `<%= %>`.')

    assertOffenses(html)
  })

  test("reports the offense on the method name", () => {
    const html = dedent`
      <% @users.map do |user| %>
        <p><%= user.name %></p>
      <% end %>
    `

    expectOffense(
      '`map` builds a new collection that is then discarded. Use `each` instead, or output the result with `<%= %>`.',
      [1, 10]
    )

    assertOffenses(html)
  })

  test("flags select", () => {
    const html = dedent`
      <% @users.select do |user| %>
        <p><%= user.name %></p>
      <% end %>
    `

    expectOffense('`select` builds a new collection that is then discarded. Use `each` instead, or output the result with `<%= %>`.')

    assertOffenses(html)
  })

  test("flags reject", () => {
    const html = dedent`
      <% @users.reject do |user| %>
        <p><%= user.name %></p>
      <% end %>
    `

    expectOffense('`reject` builds a new collection that is then discarded. Use `each` instead, or output the result with `<%= %>`.')

    assertOffenses(html)
  })

  test("flags flat_map", () => {
    const html = dedent`
      <% @groups.flat_map do |group| %>
        <p><%= group.name %></p>
      <% end %>
    `

    expectOffense('`flat_map` builds a new collection that is then discarded. Use `each` instead, or output the result with `<%= %>`.')

    assertOffenses(html)
  })

  test("flags filter_map", () => {
    const html = dedent`
      <% @users.filter_map do |user| %>
        <p><%= user.name %></p>
      <% end %>
    `

    expectOffense('`filter_map` builds a new collection that is then discarded. Use `each` instead, or output the result with `<%= %>`.')

    assertOffenses(html)
  })

  test("does not flag each", () => {
    assertNoOffenses(dedent`
      <% @users.each do |user| %>
        <p><%= user.name %></p>
      <% end %>
    `)
  })

  test("does not flag each_with_index", () => {
    assertNoOffenses(dedent`
      <% @users.each_with_index do |user, index| %>
        <p><%= index %></p>
      <% end %>
    `)
  })

  test("does not flag times", () => {
    assertNoOffenses(dedent`
      <% 3.times do |index| %>
        <p><%= index %></p>
      <% end %>
    `)
  })

  test("does not flag an output map block", () => {
    assertNoOffenses(dedent`
      <%= @users.map do |user| %>
        <p><%= user.name %></p>
      <% end %>
    `)
  })

  test("does not flag a map result assigned to a variable", () => {
    assertNoOffenses(dedent`
      <% names = @users.map do |user| %>
        <%= user.name %>
      <% end %>
    `)
  })

  test("does not flag an inline map that is output", () => {
    assertNoOffenses(dedent`
      <%= @users.map(&:name).join(", ") %>
    `)
  })

  test("does not flag a builder block", () => {
    assertNoOffenses(dedent`
      <%= form_with model: @user do |form| %>
        <%= form.text_field :name %>
      <% end %>
    `)
  })

  test("flags a map block nested inside an each block", () => {
    const html = dedent`
      <% @groups.each do |group| %>
        <% group.users.map do |user| %>
          <p><%= user.name %></p>
        <% end %>
      <% end %>
    `

    expectOffense('`map` builds a new collection that is then discarded. Use `each` instead, or output the result with `<%= %>`.')

    assertOffenses(html)
  })

  test("flags each discarded block separately", () => {
    const html = dedent`
      <% @users.map do |user| %>
        <p><%= user.name %></p>
      <% end %>

      <% @groups.select do |group| %>
        <p><%= group.name %></p>
      <% end %>
    `

    expectOffense('`map` builds a new collection that is then discarded. Use `each` instead, or output the result with `<%= %>`.')
    expectOffense('`select` builds a new collection that is then discarded. Use `each` instead, or output the result with `<%= %>`.')

    assertOffenses(html)
  })
})
