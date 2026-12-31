import { describe, test } from "vitest"
import dedent from "dedent";

import { ERBNoOutputControlFlowRule } from "../../src/rules/erb-no-output-control-flow";
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ERBNoOutputControlFlowRule)

describe("erb-no-output-control-flow", () => {
  test("should allow if statements without output tags", () => {
    const html = dedent`
      <% if true %>
        <div>Text1</div>
      <% elsif false %>
        <div>Text2</div>
      <% else %>
        <div>Text3</div>
      <% end %>
    `

    assertNoOffenses(html)
  })

  test("should not allow if statments with output tags", () => {
    const html = dedent`
      <%= if true %>
        <div>Text1</div>
      <% end %>
    `

    expectOffense("Control flow statements like `if` should not be used with output tags. Use `<% if true %>` instead.")
    assertOffenses(html)
  })

  test("should not allow unless statements with output tags", () => {
    const html = dedent`
      <%= unless false %>
        <div>Text1</div>
      <% end %>
    `

    expectOffense("Control flow statements like `unless` should not be used with output tags. Use `<% unless false %>` instead.")
    assertOffenses(html)
  })

  test("should not allow end statements with output tags", () => {
    const html = dedent`
      <% if true %>
        <div>Text1</div>
      <%= end %>
    `

    expectOffense("`end` should not be used with an output tag. Use `<% end %>` instead.")
    assertOffenses(html)
  })

  test("should not allow nested control flow blocks with output tags", () => {
    const html = dedent`
      <% if true %>
        <div>Text1</div>
        <%= if true %>
          <div>Nested Text</div>
        <% end %>
      <% end %>
    `

    expectOffense("Control flow statements like `if` should not be used with output tags. Use `<% if true %>` instead.")
    assertOffenses(html)
  })

  test('should show multiple errors for multiple output tags', () => {
    const html = dedent`
      <% if true %>
        <div>Text1</div>
      <%= elsif false %>
        <div>Text2</div>
      <%= else %>
        <div>Text3</div>
      <%= end %>
    `

    expectOffense("Control flow statements like `elsif` should not be used with output tags. Use `<% elsif false %>` instead.")
    expectOffense("Control flow statements like `else` should not be used with output tags. Use `<% else %>` instead.")
    expectOffense("`end` should not be used with an output tag. Use `<% end %>` instead.")
    assertOffenses(html)
  })

  test("should show an error for outputting control flow blocks with nested control flow blocks", () => {
   const html = dedent`
      <% unless something? %>
        <%= if true %>
          thing
        <% end %>
      <% end %>
    `

    expectOffense("Control flow statements like `if` should not be used with output tags. Use `<% if true %>` instead.")
    assertOffenses(html)
  })

  test("names `elsif` instead of `if` and suggests the actual condition", () => {
    const html = dedent`
      <% if condition? %>
        ...
      <%= elsif another_condition? %>
        ...
      <% end %>
    `

    expectOffense("Control flow statements like `elsif` should not be used with output tags. Use `<% elsif another_condition? %>` instead.")

    assertOffenses(html)
  })

  test("preserves trim tags in the suggested control flow replacement", () => {
    const html = dedent`
      <%= if condition? -%>
        ...
      <% end %>
    `

    expectOffense("Control flow statements like `if` should not be used with output tags. Use `<% if condition? -%>` instead.")

    assertOffenses(html)
  })

  test("collapses a multi-line condition onto one line in the suggestion", () => {
    const html = dedent`
      <%= if first_condition? &&
            second_condition? %>
        ...
      <% end %>
    `

    expectOffense("Control flow statements like `if` should not be used with output tags. Use `<% if first_condition? && second_condition? %>` instead.")

    assertOffenses(html)
  })

  test("should not report for link to with an if condition", () => {
   const html = dedent`
      <%= link_to(some_url, class: ("some-class" if some_condition)) do %>
        Click
      <% end %>
    `

    assertNoOffenses(html)
  })

  test("should not report on form_builder.fieldset with block", () => {
   const html = dedent`
     <%= form_builder.fieldset(
       "foo",
       :foo,
       required: true,
       hint:
         if some_condition?
           "foo"
         else
           "bar"
         end
     ) do %>
         <%# ... %>
     <% end %>
    `

    assertNoOffenses(html)
  })

  test("should not report on yield with if in the same ERB tag", () => {
   const html = dedent`
      <%= yield(:header) if content_for?(:header) %>
    `

    assertNoOffenses(html)
  })

  test("should allow iteration blocks without output tags", () => {
    assertNoOffenses(dedent`
      <% [1, 2, 3, 4, 5].each do |i| %>
        <%= i * i %>
      <% end %>
    `)
  })

  test("should not allow each blocks with output tags", () => {
    const html = dedent`
      <%= [1, 2, 3, 4, 5].each do |i| %>
        <%= i * i %>
      <% end %>
    `

    expectOffense('Iteration blocks like `each` should not be used with output tags, they return the collection instead of the rendered output. Use `<% [1, 2, 3, 4, 5].each do |i| %>` instead.')

    assertOffenses(html)
  })

  test("should allow form builder select blocks with output tags", () => {
    assertNoOffenses(dedent`
      <%= form.select :status do %>
        <option>One</option>
      <% end %>
    `)
  })

  test("should allow form builder select blocks with parenthesized arguments", () => {
    assertNoOffenses(dedent`
      <%= f.select(:status, class: "input") do %>
        <option>One</option>
      <% end %>
    `)
  })

  test("should allow tag builder select blocks with output tags", () => {
    assertNoOffenses(dedent`
      <%= tag.select do %>
        <option>One</option>
      <% end %>
    `)
  })

  test("should allow tag builder select blocks with attributes", () => {
    assertNoOffenses(dedent`
      <%= tag.select class: "input" do %>
        <option>One</option>
      <% end %>
    `)
  })

  test("should not allow select blocks on a collection with output tags", () => {
    const html = dedent`
      <%= @users.select do |user| %>
        <%= user %>
      <% end %>
    `

    expectOffense('Iteration blocks like `select` should not be used with output tags, they return the collection instead of the rendered output. Use `<% @users.select do |user| %>` instead.')

    assertOffenses(html)
  })

  test("names the iteration method in the message", () => {
    const html = dedent`
      <%= 3.times do |i| %>
        <%= i %>
      <% end %>
    `

    expectOffense('Iteration blocks like `times` should not be used with output tags, they return the collection instead of the rendered output. Use `<% 3.times do |i| %>` instead.')

    assertOffenses(html)
  })

  test("should flag a nested each block with an output tag", () => {
    const html = dedent`
      <% groups.each do |group| %>
        <%= group.items.each do |item| %>
          <%= item %>
        <% end %>
      <% end %>
    `

    expectOffense('Iteration blocks like `each` should not be used with output tags, they return the collection instead of the rendered output. Use `<% group.items.each do |item| %>` instead.')

    assertOffenses(html)
  })

  test("should not allow brace iteration blocks with output tags", () => {
    const html = dedent`
      <%= items.each { |item| %>
        <%= item %>
      <% } %>
    `

    expectOffense('Iteration blocks like `each` should not be used with output tags, they return the collection instead of the rendered output. Use `<% items.each { |item| %>` instead.')

    assertOffenses(html)
  })

  test("should allow an output tag inside an iteration block body", () => {
    assertNoOffenses(dedent`
      <% items.each do |item| %>
        <%= item.name %>
      <% end %>
    `)
  })

  test("should flag each iteration block that uses an output tag", () => {
    const html = dedent`
      <%= first.each do |item| %>
        <%= item %>
      <% end %>

      <%= second.map do |item| %>
        <%= item %>
      <% end %>
    `

    expectOffense('Iteration blocks like `each` should not be used with output tags, they return the collection instead of the rendered output. Use `<% first.each do |item| %>` instead.')
    expectOffense('Iteration blocks like `map` should not be used with output tags, they return the collection instead of the rendered output. Use `<% second.map do |item| %>` instead.')

    assertOffenses(html)
  })

  test("preserves trim tags in the suggested replacement", () => {
    const html = dedent`
      <%= items.each do |item| -%>
        <%= item %>
      <% end %>
    `

    expectOffense('Iteration blocks like `each` should not be used with output tags, they return the collection instead of the rendered output. Use `<% items.each do |item| -%>` instead.')

    assertOffenses(html)
  })

  test("collapses a multi-line iteration block onto one line in the suggestion", () => {
    const html = dedent`
      <%= [
        1,
        2
      ].each do |i| %>
        <%= i %>
      <% end %>
    `

    expectOffense('Iteration blocks like `each` should not be used with output tags, they return the collection instead of the rendered output. Use `<% [ 1, 2 ].each do |i| %>` instead.')

    assertOffenses(html)
  })

  test("suggests the replacement for a call with arguments", () => {
    const html = dedent`
      <%= items.each_slice(3) do |group| %>
        <%= group %>
      <% end %>
    `

    expectOffense('Iteration blocks like `each_slice` should not be used with output tags, they return the collection instead of the rendered output. Use `<% items.each_slice(3) do |group| %>` instead.')

    assertOffenses(html)
  })

  test("should allow non-iteration blocks with output tags", () => {
    assertNoOffenses(dedent`
      <%= content_tag :div do %>
        <span>content</span>
      <% end %>
    `)

    assertNoOffenses(dedent`
      <%= @user.tap do |user| %>
        <%= user %>
      <% end %>
    `)
  })
})
