import dedent from "dedent"

import { describe, test, expect, beforeAll, afterEach, vi } from "vitest"

import { Herb } from "@herb-tools/node-wasm"
import { Linter } from "../src/linter.js"

describe("parse timeouts", () => {
  const source = dedent`
    <div>
      <%= link_to "Home", root_path %>
    </div>
  ` + "\n"

  beforeAll(async () => {
    await Herb.load()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  function timeoutParses(isTimedOut: (index: number) => boolean): () => number {
    const parse = Herb.parse.bind(Herb)
    const now = performance.now.bind(performance)

    let parses = 0
    let elapsed = 0
    let advance = false

    vi.spyOn(performance, "now").mockImplementation(() => {
      if (advance) elapsed += 2000

      return now() + elapsed
    })

    vi.spyOn(Herb, "parse").mockImplementation((...args) => {
      advance = isTimedOut(parses++)

      try {
        return parse(...args)
      } finally {
        advance = false
      }
    })

    return () => parses
  }

  function lintTimeouts() {
    const { offenses } = Linter.from(Herb).lint(source, { fileName: "test.html.erb" })

    return offenses.filter(offense => offense.message.includes("TIMEOUT_ERROR"))
  }

  test("reports no timeout when every parse finishes in time", () => {
    const parses = timeoutParses(() => false)

    expect(lintTimeouts()).toHaveLength(0)
    expect(parses()).toBeGreaterThan(2)
  })

  test("reports a timeout of the first parse once", () => {
    timeoutParses(index => index === 0)

    expect(lintTimeouts()).toHaveLength(1)
  })

  test("reports a timeout that only happens when parsing with the options of a rule", () => {
    timeoutParses(index => index === 1)

    const offenses = lintTimeouts()

    expect(offenses).toHaveLength(1)
    expect(offenses[0].rule).toBe("parser-no-errors")
    expect(offenses[0].severity).toBe("error")
  })

  test("reports a single timeout when several parses time out", () => {
    timeoutParses(index => index > 0)

    expect(lintTimeouts()).toHaveLength(1)
  })
})
