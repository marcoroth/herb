import { describe, test, expect, beforeAll } from "vitest"
import { loadPrism } from "@ruby/prism"

import { staticStringValue } from "../../src/prism/index.js"

import type { PrismNode, PrismParseResult } from "../../src/prism/index.js"

let parse: (source: Uint8Array) => PrismParseResult

const nodeFor = (source: string): PrismNode => parse(new TextEncoder().encode(source)).value.statements.body[0]

describe("staticStringValue", () => {
  beforeAll(async () => {
    parse = await loadPrism()
  })

  test("returns the value of a string literal", () => {
    expect(staticStringValue(nodeFor('"a"'))).toBe("a")
    expect(staticStringValue(nodeFor('""'))).toBe("")
  })

  test("joins adjacent string literals", () => {
    expect(staticStringValue(nodeFor('"a" "b"'))).toBe("ab")
    expect(staticStringValue(nodeFor(`%q(a) 'b' "c"`))).toBe("abc")
    expect(staticStringValue(nodeFor('"a" \\\n  "b"'))).toBe("ab")
  })

  test("returns null when a part is dynamic", () => {
    expect(staticStringValue(nodeFor('"a#{b}"'))).toBeNull()
    expect(staticStringValue(nodeFor('"a" "b#{c}"'))).toBeNull()
    expect(staticStringValue(nodeFor('"a#@b"'))).toBeNull()
  })

  test("returns null for other nodes", () => {
    expect(staticStringValue(nodeFor(":a"))).toBeNull()
    expect(staticStringValue(null)).toBeNull()
  })
})
