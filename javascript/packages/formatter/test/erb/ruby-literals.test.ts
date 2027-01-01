import { describe, test, expect, beforeAll } from "vitest"
import { Herb } from "@herb-tools/node-wasm"
import { Formatter, FormatPrinter, defaultFormatOptions } from "../../src"
import { createExpectFormattedToMatch } from "../helpers"

let formatter: Formatter
let expectFormattedToMatch: ReturnType<typeof createExpectFormattedToMatch>

const template = (...lines: string[]) => lines.join("\n")

describe("Whitespace inside Ruby literals of expanded ERB tags", () => {
  beforeAll(async () => {
    await Herb.load()

    formatter = new Formatter(Herb, { indentWidth: 2, maxLineLength: 80 })
    expectFormattedToMatch = createExpectFormattedToMatch(formatter)
  })

  const expectFormatted = (source: string, expected: string) => {
    expect(formatter.format(source)).toEqual(expected)
    expectFormattedToMatch(expected, { passes: 2 })
  }

  test("keeps the lines of a string in an `if` tag with a leading comment", () => {
    expectFormatted(
      template(`<%`, `# note`, `if "a`, `b" == "a\\nb"`, `%>`, `  YES`, `<% end %>`),
      template(`<%`, `  # note`, `  if "a`, `b" == "a\\nb"`, `%>`, `  YES`, `<% end %>`),
    )
  })

  test("keeps the lines of a string in an `elsif` tag with a trailing comment", () => {
    expectFormatted(
      template(`<% if a %>`, `  A`, `<%`, `elsif b == "é`, `    c`, `"`, `# note`, `%>`, `  B`, `<% end %>`),
      template(`<% if a %>`, `  A`, `<%`, `  elsif b == "é`, `    c`, `"`, `  # note`, `%>`, `  B`, `<% end %>`),
    )
  })

  test("keeps the lines of a quoted symbol", () => {
    expectFormatted(
      template(`<%`, `# note`, `if a == :"b  `, `c"`, `%>`, `  YES`, `<% end %>`),
      template(`<%`, `  # note`, `  if a == :"b  `, `c"`, `%>`, `  YES`, `<% end %>`),
    )
  })

  test("keeps the lines of an interpolated string and trailing whitespace inside it", () => {
    expectFormatted(
      template(`<%`, `# note`, `if "a  `, `  #{b}  `, `c" == d`, `%>`, `  YES`, `<% end %>`),
      template(`<%`, `  # note`, `  if "a  `, `  #{b}  `, `c" == d`, `%>`, `  YES`, `<% end %>`),
    )
  })

  test("keeps the lines of a string in a plain tag without comments", () => {
    expectFormatted(
      template(`<div>`, `  <%`, `    a = "x`, `  y  `, `z"`, `    b = 1`, `  %>`, `</div>`),
      template(`<div>`, `  <%`, `    a = "x`, `  y  `, `z"`, `    b = 1`, `  %>`, `</div>`),
    )
  })

  test("keeps trailing whitespace in a squiggly heredoc and still reindents its body", () => {
    expectFormatted(
      template(`<%`, `# note`, `if (<<~TEXT).bytes.include?(32)`, `  hello `, `    `, `  #{b}  `, `TEXT`, `%>`, `  YES`, `<% end %>`),
      template(`<%`, `  # note`, `  if (<<~TEXT).bytes.include?(32)`, `    hello `, `      `, `    #{b}  `, `  TEXT`, `%>`, `  YES`, `<% end %>`),
    )
  })

  test("reindents the code around a heredoc with significant whitespace", () => {
    expectFormatted(
      template(`<%`, `# note`, `if a(<<TEXT) &&`, `#{b}`, `  c  `, `TEXT`, `  d`, `%>`, `  YES`, `<% end %>`),
      template(`<%`, `  # note`, `  if a(<<TEXT) &&`, `#{b}`, `  c  `, `TEXT`, `    d`, `%>`, `  YES`, `<% end %>`),
    )
  })

  test("keeps the body of a squiggly heredoc that mixes tabs and spaces", () => {
    expectFormatted(
      template(`<%`, `# note`, `if a(<<~TEXT)`, `\thello`, `        \tmixed`, `TEXT`, `%>`, `  YES`, `<% end %>`),
      template(`<%`, `  # note`, `  if a(<<~TEXT)`, `\thello`, `        \tmixed`, `TEXT`, `%>`, `  YES`, `<% end %>`),
    )
  })

  test("keeps the body of a squiggly heredoc that is indented with tabs", () => {
    expectFormatted(
      template(`<%`, `    if a(<<~TEXT)`, `\tb`, `\t\tc`, `TEXT`, `  # note`, `%>`, `  YES`, `<% end %>`),
      template(`<%`, `    if a(<<~TEXT)`, `\tb`, `\t\tc`, `TEXT`, `  # note`, `%>`, `  YES`, `<% end %>`),
    )
  })

  test("keeps the body of a squiggly heredoc that starts with interpolation and mixes tabs and spaces later", () => {
    expectFormatted(
      template(`<%`, `# note`, `if a(<<~TEXT)`, `    #{b}`, `\t  c`, `     d`, `TEXT`, `%>`, `  YES`, `<% end %>`),
      template(`<%`, `  # note`, `  if a(<<~TEXT)`, `    #{b}`, `\t  c`, `     d`, `TEXT`, `%>`, `  YES`, `<% end %>`),
    )
  })

  test("keeps the body of a squiggly heredoc when only its interpolated first line is indented with a tab", () => {
    expectFormatted(
      template(`<%`, `# note`, `if a(<<~TEXT)`, `\t#{b}`, `        c`, `TEXT`, `%>`, `  YES`, `<% end %>`),
      template(`<%`, `  # note`, `  if a(<<~TEXT)`, `\t#{b}`, `        c`, `TEXT`, `%>`, `  YES`, `<% end %>`),
    )
  })

  test("still reindents a squiggly heredoc that starts with interpolation", () => {
    expectFormatted(
      template(`<%`, `# note`, `if a(<<~TEXT)`, `  #{b}`, `    c`, `TEXT`, `%>`, `  YES`, `<% end %>`),
      template(`<%`, `  # note`, `  if a(<<~TEXT)`, `    #{b}`, `      c`, `  TEXT`, `%>`, `  YES`, `<% end %>`),
    )
  })

  test("keeps an escaped space at the end of an array element", () => {
    expectFormatted(
      template(`<%`, `# note`, `if %w[`, `  a\\ `, `  b\\   `, `  c   `, `].include?(d)`, `%>`, `  YES`, `<% end %>`),
      template(`<%`, `  # note`, `  if %w[`, `    a\\ `, `    b\\ `, `    c`, `  ].include?(d)`, `%>`, `  YES`, `<% end %>`),
    )
  })

  test("keeps an escaped space in a character literal at the end of a line", () => {
    expectFormatted(
      template(`<%`, `# note`, `if a == ?\\ `, `%>`, `  YES`, `<% end %>`),
      template(`<%`, `  # note`, `  if a == ?\\ `, `%>`, `  YES`, `<% end %>`),
    )
  })

  test("keeps a non-breaking space in an array literal", () => {
    expectFormatted(
      template(`<%`, `# note`, `if %w[`, `  \u00A0`, `].any?`, `%>`, `  YES`, `<% end %>`),
      template(`<%`, `  # note`, `  if %w[`, `    \u00A0`, `  ].any?`, `%>`, `  YES`, `<% end %>`),
    )
  })

  test("keeps a heredoc line that only holds a non-breaking space", () => {
    expectFormatted(
      template(`<%`, `  # note`, `  if a(<<~TEXT)`, `\u00A0`, `  TEXT`, `%>`, `  YES`, `<% end %>`),
      template(`<%`, `    # note`, `    if a(<<~TEXT)`, `  \u00A0`, `    TEXT`, `%>`, `  YES`, `<% end %>`),
    )
  })

  test("keeps the indentation as written when no Ruby parser is available", () => {
    const source = template(`<%`, ` # note`, ` if a(<<TEXT)`, `b`, `TEXT`, `%>`, `  YES`, `<% end %>`)
    const printer = new FormatPrinter(source, { ...defaultFormatOptions, indentWidth: 2, maxLineLength: 80 })

    expect(printer.print(Herb.parse(source).value)).toEqual(source)
  })

  test("still reindents array literals and removes trailing whitespace outside of literals", () => {
    expectFormatted(
      template(`<%`, `# note  `, `if %w[  `, `  a`, `  b`, `].include?(c)  `, `%>`, `  YES`, `<% end %>`),
      template(`<%`, `  # note`, `  if %w[`, `    a`, `    b`, `  ].include?(c)`, `%>`, `  YES`, `<% end %>`),
    )
  })
})
