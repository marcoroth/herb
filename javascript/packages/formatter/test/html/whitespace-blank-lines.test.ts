import { describe, test, expect, beforeAll } from "vitest"
import { Herb } from "@herb-tools/node-wasm"
import { Formatter } from "../../src"
import { createExpectFormattedToMatch } from "../helpers"

import dedent from "dedent"

let formatter: Formatter
let expectFormattedToMatch: ReturnType<typeof createExpectFormattedToMatch>

describe("Blank lines that contain whitespace", () => {
  beforeAll(async () => {
    await Herb.load()

    formatter = new Formatter(Herb, { indentWidth: 2, maxLineLength: 80 })
    expectFormattedToMatch = createExpectFormattedToMatch(formatter)
  })

  const expectFormatted = (source: string, expected: string) => {
    expect(formatter.format(source)).toEqual(expected)
    expectFormattedToMatch(expected, { passes: 2 })
  }

  describe.each([
    ["spaces", "\n  \n"],
    ["a tab", "\n\t\n"],
    ["Windows line endings", "\r\n\r\n"],
  ])("%s", (_name, blankLine) => {
    test("keeps the blank line between elements", () => {
      expectFormatted(`<div>x</div>${blankLine}<div>y</div>`, dedent`
        <div>x</div>

        <div>y</div>
      `)
    })

    test("keeps the blank line between ERB tags", () => {
      expectFormatted(`<% a = 1 %>${blankLine}<% b = 2 %>`, dedent`
        <% a = 1 %>

        <% b = 2 %>
      `)
    })

    test("keeps the blank line inside an element", () => {
      expectFormatted(`<div>\n<p>x</p>${blankLine}<p>y</p>\n</div>`, dedent`
        <div>
          <p>x</p>

          <p>y</p>
        </div>
      `)
    })

    test("keeps the blank line inside a control flow block", () => {
      expectFormatted(`<% if a %>\n<p>x</p>${blankLine}<p>y</p>\n<% end %>`, dedent`
        <% if a %>
          <p>x</p>

          <p>y</p>
        <% end %>
      `)
    })

    test("removes the blank line before a closing tag", () => {
      expectFormatted(`<div>\n<p>x</p>\n<p>y</p>${blankLine}</div>`, dedent`
        <div>
          <p>x</p>
          <p>y</p>
        </div>
      `)
    })
  })

  test("keeps two blank lines", () => {
    expectFormatted(`<div>x</div>\n \n \n<div>y</div>`, `<div>x</div>\n\n\n<div>y</div>`)
  })

  test("collapses three blank lines to one", () => {
    expectFormatted(`<div>x</div>\n \n \n \n<div>y</div>`, `<div>x</div>\n\n<div>y</div>`)
  })

  test("does not add a blank line for indentation or a single Windows line ending", () => {
    expectFormatted(`<div>x</div>  \n  <div>y</div>\r\n<div>z</div>`, dedent`
      <div>x</div>
      <div>y</div>
      <div>z</div>
    `)
  })
})
