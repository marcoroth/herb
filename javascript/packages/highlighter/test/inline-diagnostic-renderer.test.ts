import { describe, it, expect, beforeEach } from "vitest"
import dedent from "dedent"

import { themes } from "../src/themes.js"
import { stripAnsiColors } from "../src/ansi.js"

import { InlineDiagnosticRenderer } from "../src/inline-diagnostic-renderer.js"
import { Herb } from "@herb-tools/node-wasm"
import { SyntaxRenderer } from "../src/syntax-renderer.js"

import { Location } from "@herb-tools/core"

import type { Diagnostic } from "@herb-tools/core"

describe("InlineDiagnosticRenderer", () => {
  let renderer: InlineDiagnosticRenderer

  beforeEach(async () => {
    const syntaxRenderer = new SyntaxRenderer(themes.onedark, Herb)
    await syntaxRenderer.initialize()
    renderer = new InlineDiagnosticRenderer(syntaxRenderer)
  })

  const createDiagnostic = (overrides: Partial<Diagnostic> = {}): Diagnostic => ({
    message: "Test error message",
    severity: "error",
    location: Location.from(2, 5, 2, 10),
    code: "test-rule",
    ...overrides,
  })

  const render = (content: string, diagnostics: Diagnostic[], showLineNumbers = true) => {
    return stripAnsiColors(renderer.render("/test/file.erb", content, diagnostics, showLineNumbers, false))
  }

  it.each([
    ["an emoji", "\u{1f600}", 2],
    ["an emoji made of several emoji", "\u{1f468}\u200d\u{1f469}\u200d\u{1f467}", 2],
    ["Japanese text", "\u65e5\u672c", 4],
    ["halfwidth katakana with a voiced mark", "\uff76\uff9e", 2],
    ["a Deseret letter", "\u{10400}", 1],
  ])("aligns the marker after %s", (_name, prefix, cells) => {
    const column = Array.from(prefix).length
    const diagnostic = createDiagnostic({ location: Location.from(1, column, 1, column + 5) })
    const pointer = render(`${prefix}<DIV>`, [diagnostic], false).split("\n")[1]

    expect(pointer).toBe(`${" ".repeat(cells)}~~~~~`)
  })

  it("marks every cell of wide characters", () => {
    const diagnostic = createDiagnostic({ location: Location.from(1, 1, 1, 3) })
    const pointer = render("<\u65e5\u672c>", [diagnostic], false).split("\n")[1]

    expect(pointer).toBe(" ~~~~")
  })

  it("renders a single-line diagnostic with its message under the marker", () => {
    const content = dedent`
      line 1
      line <error> content
      line 3
    `

    expect(render(content, [createDiagnostic()])).toMatchSnapshot()
  })

  it("marks every line a multi-line diagnostic spans", () => {
    const content = dedent`
      <div id="gems">
        <% @gems.each do |topic_gem| %>
          <%= render partial: "gem_card" %>
        <% end %>
      </div>
    `

    const diagnostic = createDiagnostic({
      message: "Multi-line offense",
      severity: "warning",
      code: "multi-line-rule",
      location: Location.from(2, 2, 4, 11),
    })

    expect(render(content, [diagnostic])).toMatchSnapshot()
  })

  it("renders the message once, under the last line of a multi-line diagnostic", () => {
    const content = dedent`
      <% if true %>
        <span>content</span>
      <% end %>
    `

    const diagnostic = createDiagnostic({
      message: "Multi-line offense",
      location: Location.from(1, 0, 3, 9),
    })

    const result = render(content, [diagnostic])

    expect(result.match(/Multi-line offense/g)).toHaveLength(1)
    expect(result).toMatchSnapshot()
  })

  it("renders markers without line numbers", () => {
    const content = dedent`
      line 1
      line <error> content
      line 3
    `

    expect(render(content, [createDiagnostic()], false)).toMatchSnapshot()
  })
})
