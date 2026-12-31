import { describe, test } from "vitest"

import { SourceIndentationRule } from "../../src/rules/source-indentation.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(SourceIndentationRule)

describe("SourceIndentationRule", () => {
  test("ignores empty lines", () => {
    assertNoOffenses("\n\n\n")
  })

  test("passes when no indentation", () => {
    assertNoOffenses("this is a line")
  })

  test("passes when space indentation", () => {
    assertNoOffenses("   this is a line\n   another line\n")
  })

  test("fails with tab indentation", () => {
    expectOffense("Indent with spaces instead of tabs.", [1])
    expectOffense("Indent with spaces instead of tabs.", [2])

    assertOffenses("\t\tthis is a line\n\t\tanother line\n")
  })

  test("handles mixed indentation", () => {
    expectOffense("Indent with spaces instead of tabs.", [1])
    expectOffense("Indent with spaces instead of tabs.", [2])

    assertOffenses("  \t    this is a line\n  \t  another line\n")
  })

  test("handles html template with tabs", () => {
    expectOffense("Indent with spaces instead of tabs.", [2])

    assertOffenses("<div>\n\t<p>hello</p>\n</div>\n")
  })

  test("fails ERB content with tab indentation", () => {
    expectOffense("Indent with spaces instead of tabs.", [2])

    assertOffenses("<div>\n\t<%= hello %>\n</div>\n")
  })

  test("passes with tab indentation when indentStyle is tabs", () => {
    assertNoOffenses("\t\tthis is a line\n\t\tanother line\n", { indentStyle: "tab" })
  })

  test("fails with space indentation when indentStyle is tabs", () => {
    expectOffense("Indent with tabs instead of spaces.", [1])
    expectOffense("Indent with tabs instead of spaces.", [2])

    assertOffenses("  this is a line\n  another line\n", { indentStyle: "tab" })
  })

  test("fails with mixed indentation when indentStyle is tabs", () => {
    expectOffense("Indent with tabs instead of spaces.", [1])

    assertOffenses("\t  this is a line\n", { indentStyle: "tab" })
  })
})
