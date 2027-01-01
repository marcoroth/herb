import dedent from "dedent"
import { describe, test } from "vitest"

import { ERBNoSplitCollectionValueRule } from "../../src/rules/erb-no-split-collection-value.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectWarning, assertOffenses } = createLinterTest(ERBNoSplitCollectionValueRule)

const valueMessage = (method: string) =>
  `Avoid splitting a \`${method}\` block over several ERB tags when its result is used. Text between the tags can replace the collected values. Write the block in a single ERB tag, or move it to a helper method.`

const markupMessage = (method: string) =>
  `Avoid rendering markup inside a \`${method}\` block when its result is used. The markup is output in place instead of being collected into the result. Use \`each\` to render it, or collect the values in a single ERB tag.`

describe("erb-no-split-collection-value", () => {
  test("passes for blocks in a single ERB tag", () => {
    expectNoOffenses(dedent`
      <% names = @users.map { |user| user.name } %>
      <% items = @records.map do |record|
           render ItemComponent.new(record)
         end %>
      <%= safe_join(@records.map { |record| render ItemComponent.new(record) }) %>
    `)
  })

  test("passes for each", () => {
    expectNoOffenses(dedent`
      <% @records.each do |record| %>
        <%= render ItemComponent.new(record) %>
      <% end %>
    `)
  })

  test("passes for a discarded result", () => {
    expectNoOffenses(dedent`
      <% @records.map do |record| %>
        <%= record.name %>
      <% end %>
    `)
  })

  test("passes for other methods with a block", () => {
    expectNoOffenses(dedent`
      <% title = capture do %>
        <b>Title</b>
      <% end %>

      <% csv = CSV.generate do |row| %>
        <% row << ["Id"] %>
      <% end %>
    `)
  })

  test("passes for a method named map without a receiver", () => {
    expectNoOffenses(dedent`
      <% location = map do |marker| %>
        <% marker.pin %>
      <% end %>
    `)
  })

  test("fails for an assigned map", () => {
    expectWarning(valueMessage("map"), [1, 18])

    assertOffenses(dedent`
      <% items = @items.map do |record| %>
        <% render ItemComponent.new(record) %>
      <% end %>
    `)
  })

  test("fails for a map followed by another call", () => {
    expectWarning(valueMessage("map"), [1, 25])

    assertOffenses(dedent`
      <% items_html = @records.map do |record| %>
        <% render ItemComponent.new(record) %>
      <% end.join %>
    `)
  })

  test("fails for a map with braces", () => {
    expectWarning(valueMessage("map"), [1, 18])

    assertOffenses(dedent`
      <% names = @users.map { |user| %>
        <% user.name %>
      <% } %>
    `)
  })

  test("fails for a map that is passed to a method", () => {
    expectWarning(valueMessage("map"), [1, 23])

    assertOffenses(dedent`
      <%= safe_join(@records.map do |record| %>
        <% render ItemComponent.new(record) %>
      <% end) %>
    `)
  })

  test("fails for a map after a logical operator", () => {
    expectWarning(valueMessage("map"), [1, 28])

    assertOffenses(dedent`
      <% names = show? && (@users.map do |user| %>
        <% user.name %>
      <% end) %>
    `)
  })

  test("fails for an output tag in the block", () => {
    expectWarning(markupMessage("map"), [1, 18])

    assertOffenses(dedent`
      <% names = @users.map do |user| %>
        <%= user.name %>
      <% end %>
    `)
  })

  test("fails for text in the block", () => {
    expectWarning(markupMessage("map"), [1, 18])

    assertOffenses(dedent`
      <% names = @users.map do |user| %>
        <li>Name</li>
      <% end %>
    `)
  })

  test("doesn't report markup that a nested block can collect", () => {
    expectWarning(valueMessage("map"), [1, 18])

    assertOffenses(dedent`
      <% names = @users.map do |user| %>
        <% capture do %>
          <li><%= user.name %></li>
        <% end %>
      <% end %>
    `)
  })

  test("fails for collect", () => {
    expectWarning(valueMessage("collect"), [1, 19])

    assertOffenses(dedent`
      <% result = @users.collect do |user| %>
        <% user.name %>
      <% end %>
    `)
  })

  test("fails for flat_map", () => {
    expectWarning(valueMessage("flat_map"), [1, 19])

    assertOffenses(dedent`
      <% result = @users.flat_map do |user| %>
        <% user.name %>
      <% end %>
    `)
  })

  test("fails for collect_concat", () => {
    expectWarning(valueMessage("collect_concat"), [1, 19])

    assertOffenses(dedent`
      <% result = @users.collect_concat do |user| %>
        <% user.name %>
      <% end %>
    `)
  })

  test("fails for filter_map", () => {
    expectWarning(valueMessage("filter_map"), [1, 19])

    assertOffenses(dedent`
      <% result = @users.filter_map do |user| %>
        <% user.name %>
      <% end %>
    `)
  })

  test("fails for select", () => {
    expectWarning(valueMessage("select"), [1, 19])

    assertOffenses(dedent`
      <% result = @users.select do |user| %>
        <% user.name %>
      <% end %>
    `)
  })

  test("fails for filter", () => {
    expectWarning(valueMessage("filter"), [1, 19])

    assertOffenses(dedent`
      <% result = @users.filter do |user| %>
        <% user.name %>
      <% end %>
    `)
  })

  test("fails for reject", () => {
    expectWarning(valueMessage("reject"), [1, 19])

    assertOffenses(dedent`
      <% result = @users.reject do |user| %>
        <% user.name %>
      <% end %>
    `)
  })
})
