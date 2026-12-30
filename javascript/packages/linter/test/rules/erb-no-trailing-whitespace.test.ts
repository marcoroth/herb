import dedent from "dedent"
import { describe, test, expect } from "vitest"

import { Herb } from "@herb-tools/node-wasm"

import { Linter } from "../../src/linter.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"
import { ERBNoTrailingWhitespaceRule } from "../../src/rules/erb-no-trailing-whitespace.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ERBNoTrailingWhitespaceRule)

describe("erb-no-trailing-whitespace", () => {
  describe("basic trailing whitespace detection", () => {
    test("when empty string", () => {
      assertNoOffenses("")
    })

    test("when no trailing whitespace", () => {
      assertNoOffenses(dedent`
        <div>
          <p>Hello</p>
        </div>
      `)
    })

    test("with leading whitespace", () => {
      assertNoOffenses("  <div>Hello</div>")
    })

    test("with trailing spaces", () => {
      expectOffense("Extra whitespace detected at end of line.", [1, 5])

      assertOffenses("Hello   ")
    })

    test("with trailing tab", () => {
      expectOffense("Extra whitespace detected at end of line.", [1, 5])

      assertOffenses("Hello\t")
    })

    test("handles multiple lines", () => {
      expectOffense("Extra whitespace detected at end of line.", [1, 5])
      expectOffense("Extra whitespace detected at end of line.", [2, 5])

      assertOffenses("Hello \nWorld \nClean")
    })

    test("when a line has only whitespace", () => {
      expectOffense("Extra whitespace detected at end of line.", [2, 0])

      assertOffenses("<div>\n   \n</div>")
    })

    test("with trailing whitespace after HTML tag", () => {
      expectOffense("Extra whitespace detected at end of line.", [1, 16])

      assertOffenses("<div>Hello</div>  ")
    })

    test("with trailing whitespace after ERB tag", () => {
      expectOffense("Extra whitespace detected at end of line.", [1, 14])

      assertOffenses("<%= content %> ")
    })

    test("detects mixed whitespace", () => {
      expectOffense("Extra whitespace detected at end of line.", [1, 5])

      assertOffenses("Hello \t ")
    })
  })

  describe("skipping special elements", () => {
    test("ignores trailing whitespace inside <pre> tags", () => {
      assertNoOffenses("<pre>code with trailing spaces   </pre>")
    })

    test("ignores trailing whitespace inside <textarea> tags", () => {
      assertNoOffenses("<textarea>text with trailing spaces   </textarea>")
    })

    test("ignores trailing whitespace inside <script> tags", () => {
      assertNoOffenses("<script>const x = 1;   </script>")
    })

    test("ignores trailing whitespace inside <style> tags", () => {
      assertNoOffenses("<style>.class { color: red; }   </style>")
    })

    test("ignores trailing whitespace on multiple lines inside <pre>", () => {
      assertNoOffenses("<pre>\n  code   \n  more   \n</pre>")
    })

    test("ignores trailing whitespace on multiple lines inside <textarea>", () => {
      assertNoOffenses("<textarea>\n  text   \n  more   \n</textarea>")
    })

    test("ignores trailing whitespace on multiple lines inside <script>", () => {
      assertNoOffenses("<script>\n  const x = 1;   \n  const y = 2;   \n</script>")
    })

    test("ignores trailing whitespace on multiple lines inside <style>", () => {
      assertNoOffenses("<style>\n  .class {   \n    color: red;   \n  }   \n</style>")
    })

    test("detects trailing whitespace outside <pre> but not inside", () => {
      expectOffense("Extra whitespace detected at end of line.", [1, 5])

      assertOffenses("<div>   \n<pre>\n  code   \n</pre>\n</div>")
    })

    test("detects trailing whitespace after closing special tags", () => {
      expectOffense("Extra whitespace detected at end of line.", [1, 20])

      assertOffenses("<pre>  code   </pre>  ")
    })

    test("handles multiple skip elements", () => {
      assertNoOffenses("<pre>code   </pre>\n<textarea>text   </textarea>")
    })
  })

  describe("ERB tags", () => {
    test("flags trailing whitespace after ERB comment", () => {
      expectOffense("Extra whitespace detected at end of line.", [1, 14])

      assertOffenses("<%# comment %>   ")
    })

    test("flags trailing whitespace after ERB output tag", () => {
      expectOffense("Extra whitespace detected at end of line.", [1, 14])

      assertOffenses("<%= content %>   ")
    })

    test("flags trailing whitespace after ERB execution tag", () => {
      expectOffense("Extra whitespace detected at end of line.", [1, 10])

      assertOffenses("<% code %>   ")
    })

    test("flags trailing whitespace after last ERB tag on line", () => {
      expectOffense("Extra whitespace detected at end of line.", [1, 17])

      assertOffenses("<%= a %> <%= b %>   ")
    })

    test("does not flag space between ERB tags on same line", () => {
      assertNoOffenses("<%= a %> <%= b %>")
    })

    test("does not flag trailing whitespace inside multi-line ERB blocks", () => {
      assertNoOffenses("<%\n  code   \n%>")
    })

    test("does not flag trailing whitespace inside multi-line ERB if blocks", () => {
      assertNoOffenses("<% if \n   true %>\n\n<% end %>")
    })

    test("does not flag ERB inside skip elements", () => {
      assertNoOffenses("<pre><%= code %>   </pre>")
    })

    test("does not flag ERB inside multiline skip elements", () => {
      assertNoOffenses("<script>\n  var x = <%= value %>   \n</script>")
    })

    test("flags trailing whitespace after ERB if/end blocks", () => {
      expectOffense("Extra whitespace detected at end of line.", [1, 18])
      expectOffense("Extra whitespace detected at end of line.", [3, 9])

      assertOffenses("<% if condition %>   \n  content\n<% end %>   ")
    })
  })

  describe("ERBLint compatibility", () => {
    test("no trailing space - perfect line with newline", () => {
      assertNoOffenses("a perfect line\n")
    })

    test("trailing space at end of file (no newline)", () => {
      expectOffense("Extra whitespace detected at end of line.", [1, 21])

      assertOffenses("a not so perfect line   ")
    })

    test("trailing space before newline", () => {
      expectOffense("Extra whitespace detected at end of line.", [1, 21])

      assertOffenses("a not so perfect line   \n")
    })

    test("tabs and mixed whitespace before newline", () => {
      expectOffense("Extra whitespace detected at end of line.", [1, 21])
      expectOffense("Extra whitespace detected at end of line.", [2, 0])

      assertOffenses("a not so perfect line \t\r\t \n")
    })

    test("spaces alone on a line", () => {
      expectOffense("Extra whitespace detected at end of line.", [2, 0])

      assertOffenses("a line\n      \nanother line\n")
    })
  })

  describe("lone carriage returns", () => {
    test("reports the line counted after a lone carriage return", () => {
      expectOffense("Extra whitespace detected at end of line.", [3, 1])

      assertOffenses("a\rb\nc  \nd\n")
    })

    test("does not report a lone carriage return at the end of the file", () => {
      assertNoOffenses("a\r")
    })

    test("reports trailing spaces before a lone carriage return", () => {
      expectOffense("Extra whitespace detected at end of line.", [1, 1])
      expectOffense("Extra whitespace detected at end of line.", [2, 1])

      assertOffenses("a  \rb  \r")
    })

    test("does not report a lone carriage return before CRLF", () => {
      assertNoOffenses("a\r\r\nb\n")
    })

    test("herb:disable suppresses trailing whitespace on its own line", async () => {
      await Herb.load()

      const linter = new Linter(Herb, [ERBNoTrailingWhitespaceRule])
      const { offenses, ignored } = linter.lint("a\rb\n<%# herb:disable erb-no-trailing-whitespace %>  \nd\n")

      expect(offenses).toEqual([])
      expect(ignored).toBe(1)
    })

    test("herb:disable does not suppress trailing whitespace on the next line", async () => {
      await Herb.load()

      const text = "c".repeat(60)
      const linter = new Linter(Herb, [ERBNoTrailingWhitespaceRule])
      const { offenses, ignored } = linter.lint(`a\r<%# herb:disable erb-no-trailing-whitespace %>\n${text}  \nd\n`)

      expect(offenses.map(offense => offense.location.toHash())).toEqual([
        { start: { line: 3, column: 60 }, end: { line: 3, column: 62 } },
      ])
      expect(ignored).toBe(0)
    })
  })

  describe("spacing between elements", () => {
    test("does not flag space between HTML tag and ERB comment on same line", () => {
      assertNoOffenses("<DIV>hello</DIV> <%# herb:disable html-tag-name-lowercase %>")
    })

    test("does not flag space between ERB tags on same line", () => {
      assertNoOffenses("<% %> <%# herb:disable erb-no-empty-tags %>")
    })

    test("does not flag space between HTML elements on same line", () => {
      assertNoOffenses("<span>Hello</span> <span>World</span>")
    })

    test("does not flag space between ERB output and HTML on same line", () => {
      assertNoOffenses("<%= content %> <span>text</span>")
    })

    test("does not flag multiple spaces between elements on same line", () => {
      assertNoOffenses("<div>Hello</div>   <p>World</p>")
    })

    test("does not flag tab between elements on same line", () => {
      assertNoOffenses("<div>Hello</div>\t<p>World</p>")
    })
  })

  describe("ERB control flow nodes", () => {
    test("does not flag trailing whitespace inside multi-line ERBContentNode", () => {
      assertNoOffenses("<%\n  code   \n%>")
    })

    test("does not flag trailing whitespace inside multi-line ERBIfNode", () => {
      assertNoOffenses("<% if \n   condition   %>\n  content\n<% end %>")
    })

    test("does not flag trailing whitespace inside multi-line ERBUnlessNode", () => {
      assertNoOffenses("<% unless \n   condition   %>\n  content\n<% end %>")
    })

    test("does not flag trailing whitespace inside multi-line ERBBlockNode", () => {
      assertNoOffenses("<% items.each do |item|   \n%>\n  content\n<% end %>")
    })

    test("does not flag trailing whitespace inside multi-line ERBCaseNode", () => {
      assertNoOffenses("<% case \n   value   %>\n<% when 1 %>\n  content\n<% end %>")
    })

    test("does not flag trailing whitespace inside multi-line ERBWhileNode", () => {
      assertNoOffenses("<% while \n   condition   %>\n  content\n<% end %>")
    })

    test("does not flag trailing whitespace inside multi-line ERBUntilNode", () => {
      assertNoOffenses("<% until \n   condition   %>\n  content\n<% end %>")
    })

    test("does not flag trailing whitespace inside multi-line ERBForNode", () => {
      assertNoOffenses("<% for item in \n   items   %>\n  content\n<% end %>")
    })

    test("does not flag trailing whitespace inside multi-line ERBBeginNode", () => {
      assertNoOffenses("<% begin   \n%>\n  content\n<% rescue %>\n  error\n<% end %>")
    })

    test("does not flag trailing whitespace inside multi-line ERBElseNode", () => {
      assertNoOffenses("<% if condition %>\n  true_content\n<% else   \n%>\n  false_content\n<% end %>")
    })

    test("does not flag trailing whitespace inside multi-line ERBWhenNode", () => {
      assertNoOffenses("<% case value %>\n<% when \n   1   %>\n  content\n<% end %>")
    })

    test("does not flag trailing whitespace inside multi-line ERBRescueNode", () => {
      assertNoOffenses("<% begin %>\n  content\n<% rescue \n   StandardError   %>\n  error\n<% end %>")
    })

    test("does not flag trailing whitespace inside multi-line ERBEnsureNode", () => {
      assertNoOffenses("<% begin %>\n  content\n<% ensure   \n%>\n  cleanup\n<% end %>")
    })

    test("does not flag trailing whitespace inside multi-line ERBEndNode", () => {
      assertNoOffenses("<% if condition %>\n  content\n<% end   \n%>")
    })

    test("does not flag trailing whitespace inside ERB output tag spanning lines", () => {
      assertNoOffenses("<%= long_method_call(\n   argument   \n) %>")
    })

    test("does not flag trailing whitespace inside ERB comment spanning lines", () => {
      assertNoOffenses("<%# This is a \n   long comment   %>")
    })
  })

  describe("HTML comments", () => {
    test("does not flag single-line HTML comment without trailing whitespace", () => {
      assertNoOffenses('<!-- Multiple offenses of same rules to test "Most frequent rule offenses" display -->')
    })

    test("flags trailing whitespace in multiline HTML comments", () => {
      expectOffense("Extra whitespace detected at end of line.", [1, 32])

      assertOffenses("<!-- comment with trailing space \n   and more content -->")
    })

    test("does not flag HTML comment at end of file without trailing whitespace", () => {
      assertNoOffenses("<!-- comment -->")
    })

    test("flags trailing whitespace on multiple lines in HTML comments", () => {
      expectOffense("Extra whitespace detected at end of line.", [1, 4])
      expectOffense("Extra whitespace detected at end of line.", [2, 8])

      assertOffenses("<!--  \n comment  \n -->")
    })
  })

  describe("offense metadata", () => {
    test("populates code and source like every other rule", async () => {
      await Herb.load()

      const linter = new Linter(Herb, [ERBNoTrailingWhitespaceRule])
      const { offenses } = linter.lint("<div> \n</div>\n", { fileName: "index.html.erb" })

      expect(offenses).toHaveLength(1)
      expect(offenses[0].rule).toBe("erb-no-trailing-whitespace")
      expect(offenses[0].code).toBe("erb-no-trailing-whitespace")
      expect(offenses[0].source).toBe("Herb Linter")
    })
  })
})
