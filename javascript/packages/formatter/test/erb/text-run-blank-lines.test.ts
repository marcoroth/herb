import { describe, test, expect, beforeAll } from "vitest"
import { Herb } from "@herb-tools/node-wasm"
import { Formatter } from "../../src"
import { createExpectFormattedToMatch } from "../helpers"

import dedent from "dedent"

let formatter: Formatter
let expectFormattedToMatch: ReturnType<typeof createExpectFormattedToMatch>

describe("Blank lines around a run of text and ERB tags", () => {
  beforeAll(async () => {
    await Herb.load()

    formatter = new Formatter(Herb, { indentWidth: 2, maxLineLength: 80 })
    expectFormattedToMatch = createExpectFormattedToMatch(formatter)
  })

  const expectFormatted = (source: string, expected: string) => {
    expect(formatter.format(source)).toEqual(expected)
    expectFormattedToMatch(expected, { passes: 2 })
  }

  test("does not end the document on a blank line that was written above the last text", () => {
    expectFormatted(
      `<div>x</div>\n<%= a %>\n\nend\n`,
      `<div>x</div>\n<%= a %> end`,
    )
  })

  test("removes blank lines at the end of the document", () => {
    expectFormatted(
      `<div>x</div>\n<%= a %> end\n\n\n`,
      `<div>x</div>\n<%= a %> end`,
    )
  })

  test("does not move a blank line above the last text in front of the next element", () => {
    expectFormatted(dedent`
      <div>x</div>
      <%= a %>

      end
      <div>y</div>
    `, dedent`
      <div>x</div>
      <%= a %> end
      <div>y</div>
    `)
  })

  test("does not move a blank line above the last text in front of a closing tag", () => {
    expectFormatted(dedent`
      <section>
        <div>x</div>
        <%= a %>

        end
      </section>
    `, dedent`
      <section>
        <div>x</div>
        <%= a %> end
      </section>
    `)
  })

  test("does not move a blank line above the last text in front of an `end` tag", () => {
    expectFormatted(dedent`
      <% if a %>
        <div>x</div>
        <%= b %>

        end
      <% end %>
    `, dedent`
      <% if a %>
        <div>x</div>
        <%= b %> end
      <% end %>
    `)
  })

  test("does not move a blank line below the first text in front of the run", () => {
    expectFormatted(dedent`
      <div>x</div>
      a

      b <b>c</b>
      <div>y</div>
    `, dedent`
      <div>x</div>
      a b <b>c</b>
      <div>y</div>
    `)
  })

  test("keeps a blank line with spaces after the run", () => {
    expectFormatted(
      `<div>x</div>\n<%= a %>\n\nend\n  \n<div>y</div>`,
      `<div>x</div>\n<%= a %> end\n\n<div>y</div>`,
    )
  })

  test("keeps a blank line with a tab before the run", () => {
    expectFormatted(
      `<div>x</div>\n\t\na <b>c</b>\n<div>y</div>`,
      `<div>x</div>\n\na <b>c</b>\n<div>y</div>`,
    )
  })

  test("keeps a blank line after the run with Windows line endings", () => {
    expectFormatted(
      `<div>x</div>\r\n<%= a %> end\r\n\r\n<div>y</div>`,
      `<div>x</div>\n<%= a %> end\n\n<div>y</div>`,
    )
  })

  test("keeps blank lines that were written before and after the run", () => {
    expectFormattedToMatch(dedent`
      <div>x</div>

      a <b>b</b> c

      <div>y</div>
    `, { passes: 2 })
  })
})
