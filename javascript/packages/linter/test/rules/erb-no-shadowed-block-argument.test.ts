import { describe, test } from "vitest"
import dedent from "dedent"

import { ERBNoShadowedBlockArgumentRule } from "../../src/rules/erb-no-shadowed-block-argument"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ERBNoShadowedBlockArgumentRule)

describe("erb-no-shadowed-block-argument", () => {
  test("flags a block argument shadowing an outer block argument", () => {
    const html = dedent`
      <% @groups.each do |item| %>
        <% @items.each do |item| %>
          <%= item %>
        <% end %>
      <% end %>
    `

    expectOffense("Block argument `item` shadows an outer `item`. Rename it so both remain reachable.")

    assertOffenses(html)
  })

  test("reports the offense on the inner argument", () => {
    const html = dedent`
      <% @groups.each do |item| %>
        <% @items.each do |item| %>
          <%= item %>
        <% end %>
      <% end %>
    `

    expectOffense("Block argument `item` shadows an outer `item`. Rename it so both remain reachable.", [2, 21])

    assertOffenses(html)
  })

  test("flags a for loop shadowing an outer block argument", () => {
    const html = dedent`
      <% @groups.each do |item| %>
        <% for item in @items %>
          <%= item %>
        <% end %>
      <% end %>
    `

    expectOffense("Block argument `item` shadows an outer `item`. Rename it so both remain reachable.")

    assertOffenses(html)
  })

  test("flags a block argument shadowing an outer for loop", () => {
    const html = dedent`
      <% for item in @groups %>
        <% @items.each do |item| %>
          <%= item %>
        <% end %>
      <% end %>
    `

    expectOffense("Block argument `item` shadows an outer `item`. Rename it so both remain reachable.")

    assertOffenses(html)
  })

  test("flags a for loop shadowing an outer for loop", () => {
    const html = dedent`
      <% for item in @groups %>
        <% for item in @items %>
          <%= item %>
        <% end %>
      <% end %>
    `

    expectOffense("Block argument `item` shadows an outer `item`. Rename it so both remain reachable.")

    assertOffenses(html)
  })

  test("flags a block argument shadowing a form builder argument", () => {
    const html = dedent`
      <%= form_with model: @user do |form| %>
        <% @forms.each do |form| %>
          <%= form %>
        <% end %>
      <% end %>
    `

    expectOffense("Block argument `form` shadows an outer `form`. Rename it so both remain reachable.")

    assertOffenses(html)
  })

  test("flags a form builder argument shadowing an outer block argument", () => {
    const html = dedent`
      <% @users.each do |form| %>
        <%= form_with model: @user do |form| %>
          <%= form.text_field :name %>
        <% end %>
      <% end %>
    `

    expectOffense("Block argument `form` shadows an outer `form`. Rename it so both remain reachable.")

    assertOffenses(html)
  })

  test("flags a destructured argument shadowing an outer binding", () => {
    const html = dedent`
      <% @rows.each do |key| %>
        <% @pairs.each do |(key, value)| %>
          <%= key %><%= value %>
        <% end %>
      <% end %>
    `

    expectOffense("Block argument `key` shadows an outer `key`. Rename it so both remain reachable.")

    assertOffenses(html)
  })

  test("flags shadowing across two levels of nesting", () => {
    const html = dedent`
      <% @a.each do |item| %>
        <% @b.each do |other| %>
          <% @c.each do |item| %>
            <%= item %>
          <% end %>
        <% end %>
      <% end %>
    `

    expectOffense("Block argument `item` shadows an outer `item`. Rename it so both remain reachable.")

    assertOffenses(html)
  })

  test("flags a multi-target for loop shadowing an outer binding", () => {
    const html = dedent`
      <% @rows.each do |value| %>
        <% for key, value in @pairs %>
          <%= key %>
        <% end %>
      <% end %>
    `

    expectOffense("Block argument `value` shadows an outer `value`. Rename it so both remain reachable.")

    assertOffenses(html)
  })

  test("flags shadowing across a while loop boundary", () => {
    const html = dedent`
      <% @groups.each do |item| %>
        <% while condition %>
          <% @items.each do |item| %>
            <%= item %>
          <% end %>
        <% end %>
      <% end %>
    `

    expectOffense("Block argument `item` shadows an outer `item`. Rename it so both remain reachable.")

    assertOffenses(html)
  })

  test("flags shadowing across an until loop boundary", () => {
    const html = dedent`
      <% @groups.each do |item| %>
        <% until condition %>
          <% @items.each do |item| %>
            <%= item %>
          <% end %>
        <% end %>
      <% end %>
    `

    expectOffense("Block argument `item` shadows an outer `item`. Rename it so both remain reachable.")

    assertOffenses(html)
  })

  test("flags shadowing across an if boundary", () => {
    const html = dedent`
      <% @groups.each do |item| %>
        <% if condition %>
          <% @items.each do |item| %>
            <%= item %>
          <% end %>
        <% end %>
      <% end %>
    `

    expectOffense("Block argument `item` shadows an outer `item`. Rename it so both remain reachable.")

    assertOffenses(html)
  })

  test("flags shadowing across a case boundary", () => {
    const html = dedent`
      <% @groups.each do |item| %>
        <% case value %>
        <% when 1 %>
          <% @items.each do |item| %>
            <%= item %>
          <% end %>
        <% end %>
      <% end %>
    `

    expectOffense("Block argument `item` shadows an outer `item`. Rename it so both remain reachable.")

    assertOffenses(html)
  })

  test("does not flag a while loop, which binds nothing", () => {
    assertNoOffenses(dedent`
      <% @groups.each do |item| %>
        <% while item.pending? %>
          <%= item %>
        <% end %>
      <% end %>
    `)
  })

  test("does not flag distinct names", () => {
    assertNoOffenses(dedent`
      <% @groups.each do |group| %>
        <% group.items.each do |item| %>
          <%= item %>
        <% end %>
      <% end %>
    `)
  })

  test("does not flag sibling blocks reusing a name", () => {
    assertNoOffenses(dedent`
      <% @groups.each do |item| %>
        <%= item %>
      <% end %>

      <% @items.each do |item| %>
        <%= item %>
      <% end %>
    `)
  })

  test("does not flag a name reused after the outer block closes", () => {
    assertNoOffenses(dedent`
      <% @groups.each do |group| %>
        <%= group %>
      <% end %>

      <% for group in @others %>
        <%= group %>
      <% end %>
    `)
  })

  test("does not flag a single block", () => {
    assertNoOffenses(dedent`
      <% @users.each do |user| %>
        <%= user %>
      <% end %>
    `)
  })

  test("does not flag a single for loop", () => {
    assertNoOffenses(dedent`
      <% for user in @users %>
        <%= user %>
      <% end %>
    `)
  })

  test("does not flag nested blocks without arguments", () => {
    assertNoOffenses(dedent`
      <% 3.times do %>
        <% 2.times do %>
          <p>Hello</p>
        <% end %>
      <% end %>
    `)
  })
})
