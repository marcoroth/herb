import { describe, test, expect, beforeAll } from "vitest"

import { Herb, MissingRequiredClosingTagWarning } from "../src/index.js"

describe("required closing tags", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  const source = "<dl><dt>Term</dl>"
  const message = "Opening tag `<dt>` at (1:5) doesn't have a matching closing tag `</dt>`, which HTML requires here. Add it at (1:12)."

  test("reports an error in strict mode", () => {
    const result = Herb.parse(source)

    expect(result.warnings).toEqual([])
    expect(result.recursiveErrors().map(({ type, message }) => [type, message])).toEqual([["MISSING_REQUIRED_CLOSING_TAG_ERROR", message]])
  })

  test("reports a warning without strict mode", () => {
    const result = Herb.parse(source, { strict: false })

    expect(result.recursiveErrors()).toEqual([])
    expect(result.warnings[0]).toBeInstanceOf(MissingRequiredClosingTagWarning)
    expect(result.warnings.map(warning => warning.message)).toEqual([message])
  })
})
