import dedent from "dedent"
import { describe, test, expect, beforeAll } from "vitest"
import { Herb } from "@herb-tools/node-wasm"
import { createAutofixTest } from "../helpers/autofix-test-helper.js"
import { Linter } from "../../src/linter.js"
import { HTMLTagNameLowercaseRule } from "../../src/rules/html-tag-name-lowercase.js"

describe("html-tag-name-lowercase autofix", () => {
  const { autofix } = createAutofixTest(HTMLTagNameLowercaseRule)

  beforeAll(async () => {
    await Herb.load()
  })

  test("converts single uppercase tag to lowercase", () => {
    const input = `<DIV>Hello</DIV>`
    const expected = `<div>Hello</div>`

    const result = autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(2)
    expect(result.unfixed).toHaveLength(0)
  })

  test("converts mixed case tags", () => {
    const input = `<Div><Span>Text</Span></Div>`
    const expected = `<div><span>Text</span></div>`

    const result = autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(4)
  })

  test("handles self-closing tags", () => {
    const input = `<BR />`
    const expected = `<br />`

    const result = autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
  })

  test("handles nested uppercase tags", () => {
    const input = `<DIV><UL><LI>Item 1</LI><LI>Item 2</LI></UL></DIV>`
    const expected = `<div><ul><li>Item 1</li><li>Item 2</li></ul></div>`

    const result = autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(8)
  })

  test("preserves attributes when fixing tag names", () => {
    const input = `<DIV class="container" id="main">Content</DIV>`
    const expected = `<div class="container" id="main">Content</div>`

    const result = autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(2)
  })

  test("handles multiple root elements", () => {
    const input = dedent`
      <DIV>First</DIV>
      <SPAN>Second</SPAN>
      <P>Third</P>
    `

    const expected = dedent`
      <div>First</div>
      <span>Second</span>
      <p>Third</p>
    `

    const result = autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(6)
  })

  test("handles form elements", () => {
    const input = `<FORM><INPUT type="text"><BUTTON>Submit</BUTTON></FORM>`
    const expected = `<form><input type="text"><button>Submit</button></form>`

    const result = autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(5)
  })

  test("does not affect already lowercase SVG tags", () => {
    const input = `<svg><linearGradient></linearGradient></svg>`
    const expected = `<svg><linearGradient></linearGradient></svg>`

    const result = autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(0)
  })

  test("converts uppercase SVG tags to lowercase", () => {
    const input = `<SVG><linearGradient></linearGradient></SVG>`
    const expected = `<svg><linearGradient></linearGradient></svg>`

    const result = autofix(input)

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(2)
  })

  test("fixes one offense at a time", () => {
    const input = `<DIV>Hello</DIV>`
    const expected = `<div>Hello</div>`

    const linter = new Linter(Herb, [HTMLTagNameLowercaseRule])
    const lintResult = linter.lint(input)
    const result = linter.autofix(input, undefined, [lintResult.offenses[0]])

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(1)
  })

  test("fixes multiple selected offenses", () => {
    const input = `<FORM><INPUT type="text"><BUTTON>Submit</BUTTON></FORM>`
    const expected = `<form><input type="text"><button>Submit</button></form>`

    const linter = new Linter(Herb, [HTMLTagNameLowercaseRule])
    const lintResult = linter.lint(input)
    const result = linter.autofix(input, undefined, [lintResult.offenses[1], lintResult.offenses[3], lintResult.offenses[4]])

    expect(result.source).toBe(expected)
    expect(result.fixed).toHaveLength(3)
  })

  test.fails("fixes a file with a leading byte-order mark and preserves the mark", () => {
    const result = autofix("\ufeff<DIV>Hello</DIV>")

    expect(result.source).toBe("\ufeff<div>Hello</div>")
    expect(result.fixed).toHaveLength(2)
  })
})
