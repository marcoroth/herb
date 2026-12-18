import { describe, test, expect, beforeAll } from "vitest"
import { Herb } from "@herb-tools/node-wasm"
import dedent from "dedent"

import { Formatter } from "../src"

import type { Config } from "@herb-tools/config"

// These tests need one input the two printers demonstrably disagree on, to
// prove the selection actually took effect.
//
// Two earlier discriminators have been retired as the printers converged:
// four attributes on a line that fits, which stopped discriminating when
// upstream #1834 adopted width-only attribute wrapping, and the blank-line
// policy, which stopped discriminating once the Doc-IR engine began sharing
// `SpacingAnalyzer` with the classic engine.
//
// The current one is DOC-IR-DIVERGENCES.md §C: control flow the author wrote
// on a single source line. The classic engine expands it, the Doc-IR engine
// keeps the authored line. That is a decided policy difference awaiting
// arbitration, so it will not drift out from under this test.
const source = dedent`
  <div>
    <%= tag.span do %>stays on one line<% end %>
  </div>
`

const classicOutput = dedent`
  <div>
    <%= tag.span do %>
      stays on one line
    <% end %>
  </div>
`

const docIROutput = dedent`
  <div>
    <%= tag.span do %>stays on one line<% end %>
  </div>
`

describe("printer selection", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  test("defaults to the classic printer", () => {
    const formatter = new Formatter(Herb)

    expect(formatter.format(source)).toEqual(classicOutput)
  })

  test("printer: 'doc-ir' constructor option selects the Doc-IR printer", () => {
    const formatter = new Formatter(Herb, { printer: "doc-ir" })

    expect(formatter.format(source)).toEqual(docIROutput)
  })

  test("per-call option overrides the constructor option", () => {
    const formatter = new Formatter(Herb, { printer: "doc-ir" })

    expect(formatter.format(source, { printer: "classic" })).toEqual(classicOutput)
    expect(formatter.format(source, { printer: "doc-ir" })).toEqual(docIROutput)
  })

  test("formatter.printer from config flows through Formatter.from", () => {
    const config = { formatter: { printer: "doc-ir" } } as unknown as Config
    const formatter = Formatter.from(Herb, config)

    expect(formatter.format(source)).toEqual(docIROutput)
  })

  test("explicit option wins over config", () => {
    const config = { formatter: { printer: "doc-ir" } } as unknown as Config
    const formatter = Formatter.from(Herb, config, { printer: "classic" })

    expect(formatter.format(source)).toEqual(classicOutput)
  })
})
