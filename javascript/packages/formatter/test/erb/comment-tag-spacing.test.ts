import { describe, test, expect, beforeAll } from "vitest"
import { Herb } from "@herb-tools/node-wasm"
import { Formatter } from "../../src"
import { createExpectFormattedToMatch } from "../helpers"

import dedent from "dedent"

let formatter: Formatter
let expectFormattedToMatch: ReturnType<typeof createExpectFormattedToMatch>

describe("Spacing around ERB tags that end in a Ruby comment", () => {
  beforeAll(async () => {
    await Herb.load()

    formatter = new Formatter(Herb, { indentWidth: 2, maxLineLength: 80 })
    expectFormattedToMatch = createExpectFormattedToMatch(formatter)
  })

  const expectFormatted = (source: string, expected: string) => {
    expect(formatter.format(source)).toEqual(expected)
    expectFormattedToMatch(expected, { passes: 2 })
  }

  test("does not add blank lines between tags", () => {
    expectFormatted(dedent`
      <% first = 1 %>
      <% second = 2 # note %>
      <% third = 3 %>
    `, dedent`
      <% first = 1 %>
      <% second = 2 # note
      %>
      <% third = 3 %>
    `)
  })

  test("does not add blank lines between consecutive tags with comments", () => {
    expectFormatted(dedent`
      <% first = 1 # one %>
      <% second = 2 # two %>
      <% third = 3 # three %>
    `, dedent`
      <% first = 1 # one
      %>
      <% second = 2 # two
      %>
      <% third = 3 # three
      %>
    `)
  })

  test("does not add blank lines inside an element", () => {
    expectFormatted(dedent`
      <div>
        <% first = 1 # note %>
        <%= second %>
      </div>
    `, dedent`
      <div>
        <% first = 1 # note
        %>
        <%= second %>
      </div>
    `)
  })

  test("does not add blank lines inside a block", () => {
    expectFormatted(dedent`
      <% items.each do |item| %>
        <% first = item %>
        <% second = 2 # note %>
        <% third = 3 %>
      <% end %>
    `, dedent`
      <% items.each do |item| %>
        <% first = item %>
        <% second = 2 # note
        %>
        <% third = 3 %>
      <% end %>
    `)
  })

  test("keeps blank lines that were already there", () => {
    expectFormatted(dedent`
      <% first = 1 %>

      <% second = 2 # note %>

      <% third = 3 %>
    `, dedent`
      <% first = 1 %>

      <% second = 2 # note
      %>

      <% third = 3 %>
    `)
  })

  test("still separates a tag with several lines of Ruby", () => {
    expectFormatted(dedent`
      <% first = 1 %>
      <% second = 2
      third = 3 # note %>
      <% fourth = 4 %>
    `, dedent`
      <% first = 1 %>

      <% second = 2
      third = 3 # note
      %>

      <% fourth = 4 %>
    `)
  })
})
