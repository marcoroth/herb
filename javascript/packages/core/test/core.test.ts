import { describe, test, expect } from "vitest"
import { HerbBackend } from "../src"

import type { LibHerbBackend, LexResult, ParseResult } from "../src"

class TestBackend extends HerbBackend {
  lexFile(): LexResult {
    throw new Error("not implemented")
  }

  parseFile(): ParseResult {
    throw new Error("not implemented")
  }

  backendVersion(): string {
    return "test"
  }
}

describe("@herb-tools/core", () => {
  test("is defined", () => {
    expect(HerbBackend).toBeDefined()
  })

  test("parse throws when the backend runs out of memory", async () => {
    const herb = await new TestBackend(async () => ({ parse: () => null }) as unknown as LibHerbBackend).load()

    expect(() => herb.parse("<div></div>")).toThrow("Ran out of memory while parsing")
  })

  test("diff throws when the backend runs out of memory", async () => {
    const herb = await new TestBackend(async () => ({ diff: () => null }) as unknown as LibHerbBackend).load()

    expect(() => herb.diff("<div></div>", "<p></p>")).toThrow("Ran out of memory while parsing")
  })
})
