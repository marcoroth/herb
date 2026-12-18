import { describe, test, expect } from "vitest"

import { join } from "node:path"

import { reachableFrom, nodeBuiltinsUnder } from "../../../test-support/browser-safety"

const SOURCE = join(__dirname, "..", "src")

describe("browser safety", () => {
  test("nothing reachable from the browser entry imports a Node built-in", () => {
    expect(nodeBuiltinsUnder(SOURCE, "browser")).toEqual({})
  })

  test("the browser entry does not reach the module that reads from disk", () => {
    expect(reachableFrom(SOURCE, "browser")).not.toContain("file-api")
  })

  test("the default entry is where the filesystem work lives", () => {
    expect(Object.keys(nodeBuiltinsUnder(SOURCE, "index"))).not.toHaveLength(0)
  })
})
