import dedent from "dedent"
import { describe, test } from "vitest"

import { ERBNoSplitCollectionValueRule } from "../../src/rules/erb-no-split-collection-value.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectWarning, assertOffenses } = createLinterTest(ERBNoSplitCollectionValueRule)

const valueMessage = (method: string) =>
  `Avoid splitting a \`${method}\` block over several ERB tags when its result is used. Text between the tags can replace the collected values. Write the block in a single ERB tag, or move it to a helper method.`

const suggestionMessage = (method: string, suggestion: string) =>
  `Avoid splitting a \`${method}\` block over several ERB tags when its result is used. Text between the tags can replace the collected values. Use \`${suggestion}\` instead, or move it to a helper method.`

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
    expectWarning(suggestionMessage("map", `<% items = @items.map { |record| render ItemComponent.new(record) } %>`), [1, 18])

    assertOffenses(dedent`
      <% items = @items.map do |record| %>
        <% render ItemComponent.new(record) %>
      <% end %>
    `)
  })

  test("fails for a map followed by another call", () => {
    expectWarning(suggestionMessage("map", `<% items_html = @records.map { |record| render ItemComponent.new(record) }.join %>`), [1, 25])

    assertOffenses(dedent`
      <% items_html = @records.map do |record| %>
        <% render ItemComponent.new(record) %>
      <% end.join %>
    `)
  })

  test("fails for a map with braces", () => {
    expectWarning(suggestionMessage("map", `<% names = @users.map { |user| user.name } %>`), [1, 18])

    assertOffenses(dedent`
      <% names = @users.map { |user| %>
        <% user.name %>
      <% } %>
    `)
  })

  test("fails for a map that is passed to a method", () => {
    expectWarning(suggestionMessage("map", `<%= safe_join(@records.map { |record| render ItemComponent.new(record) }) %>`), [1, 23])

    assertOffenses(dedent`
      <%= safe_join(@records.map do |record| %>
        <% render ItemComponent.new(record) %>
      <% end) %>
    `)
  })

  test("fails for a map after a logical operator", () => {
    expectWarning(suggestionMessage("map", `<% names = show? && (@users.map { |user| user.name }) %>`), [1, 28])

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
    expectWarning(suggestionMessage("collect", `<% result = @users.collect { |user| user.name } %>`), [1, 19])

    assertOffenses(dedent`
      <% result = @users.collect do |user| %>
        <% user.name %>
      <% end %>
    `)
  })

  test("fails for flat_map", () => {
    expectWarning(suggestionMessage("flat_map", `<% result = @users.flat_map { |user| user.name } %>`), [1, 19])

    assertOffenses(dedent`
      <% result = @users.flat_map do |user| %>
        <% user.name %>
      <% end %>
    `)
  })

  test("fails for collect_concat", () => {
    expectWarning(suggestionMessage("collect_concat", `<% result = @users.collect_concat { |user| user.name } %>`), [1, 19])

    assertOffenses(dedent`
      <% result = @users.collect_concat do |user| %>
        <% user.name %>
      <% end %>
    `)
  })

  test("fails for filter_map", () => {
    expectWarning(suggestionMessage("filter_map", `<% result = @users.filter_map { |user| user.name } %>`), [1, 19])

    assertOffenses(dedent`
      <% result = @users.filter_map do |user| %>
        <% user.name %>
      <% end %>
    `)
  })

  test("fails for select", () => {
    expectWarning(suggestionMessage("select", `<% result = @users.select { |user| user.name } %>`), [1, 19])

    assertOffenses(dedent`
      <% result = @users.select do |user| %>
        <% user.name %>
      <% end %>
    `)
  })

  test("fails for filter", () => {
    expectWarning(suggestionMessage("filter", `<% result = @users.filter { |user| user.name } %>`), [1, 19])

    assertOffenses(dedent`
      <% result = @users.filter do |user| %>
        <% user.name %>
      <% end %>
    `)
  })

  test("fails for reject", () => {
    expectWarning(suggestionMessage("reject", `<% result = @users.reject { |user| user.name } %>`), [1, 19])

    assertOffenses(dedent`
      <% result = @users.reject do |user| %>
        <% user.name %>
      <% end %>
    `)
  })

  test("suggests a block without parameters", () => {
    expectWarning(suggestionMessage("map", `<% names = @users.map { it.name } %>`), [1, 18])

    assertOffenses(dedent`
      <% names = @users.map do %>
        <% it.name %>
      <% end %>
    `)
  })

  test("suggests a block with a call without parentheses", () => {
    expectWarning(suggestionMessage("map", `<% names = @users.map { |user| link_to user.name, user } %>`), [1, 18])

    assertOffenses(dedent`
      <% names = @users.map do |user| %>
        <% link_to user.name, user %>
      <% end %>
    `)
  })

  test("doesn't suggest a rewrite for a block with several statements", () => {
    expectWarning(valueMessage("map"), [1, 18])

    assertOffenses(dedent`
      <% names = @users.map do |user| %>
        <% name = user.name %>
        <% name.upcase %>
      <% end %>
    `)
  })

  test("fails for a map in a when condition", () => {
    expectWarning(suggestionMessage("map", "<% when *@users.map { |user| user.name } %>"), [2, 16])

    assertOffenses(dedent`
      <% case name %>
      <% when *@users.map { |user| %>
        <% user.name %>
      <% } %>
        <p>User</p>
      <% end %>
    `)
  })

  test("fails for a map in the guard of a pattern", () => {
    expectWarning(suggestionMessage("map", "<% in String if @users.map { |user| user.name }.any? %>"), [2, 23])

    assertOffenses(dedent`
      <% case name %>
      <% in String if @users.map { |user| %>
        <% user.name %>
      <% }.any? %>
        <p>User</p>
      <% end %>
    `)
  })

  test("fails for a map in the exceptions of a rescue", () => {
    expectWarning(suggestionMessage("map", "<% rescue *errors.map { |error| error.type } %>"), [3, 18])

    assertOffenses(dedent`
      <% begin %>
        <p>Users</p>
      <% rescue *errors.map { |error| %>
        <% error.type %>
      <% } %>
        <p>Error</p>
      <% end %>
    `)
  })

  test("fails for a map in the default of a method parameter", () => {
    expectWarning(suggestionMessage("map", "<% def names(list = @users.map { |user| user.name }) = list %>"), [1, 27])

    assertOffenses(dedent`
      <% def names(list = @users.map { |user| %>
        <% user.name %>
      <% }) = list %>
    `)
  })
})
