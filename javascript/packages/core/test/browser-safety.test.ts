import { describe, test, expect } from "vitest"

import { join } from "node:path"

import { reachableFrom, nodeBuiltinsUnder } from "../../../test-support/browser-safety"

const SOURCE = join(__dirname, "..", "src")

describe("browser safety", () => {
  test("nothing reachable from the entry point imports a Node built-in", () => {
    expect(nodeBuiltinsUnder(SOURCE, "index")).toEqual({})
  })

  test("the walk actually reaches the modules behind the entry point", () => {
    expect(reachableFrom(SOURCE, "index").length).toBeGreaterThan(20)
  })

  test("a directory import resolves to the index module behind it", () => {
    const reachable = reachableFrom(SOURCE, "index")

    expect(reachable).toContain("prism/index")
    expect(reachable).not.toContain("prism")
  })
})
