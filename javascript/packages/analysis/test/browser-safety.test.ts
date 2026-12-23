import { describe, test, expect } from "vitest"

import { join } from "node:path"

import { moduleReferencesIn, isNodeBuiltin, reachableFrom, nodeBuiltinsUnder } from "../../../test-support/browser-safety"

const SOURCE = join(__dirname, "..", "src")

describe("browser safety", () => {
  test("nothing reachable from the root entry imports a Node built-in", () => {
    expect(nodeBuiltinsUnder(SOURCE, "index")).toEqual({})
  })

  test("the root entry does not reach the modules that read from disk", () => {
    const reachable = reachableFrom(SOURCE, "index")

    expect(reachable).not.toContain("partial-index-builder")
    expect(reachable).not.toContain("render-graph-builder")
    expect(reachable).not.toContain("project-index")
  })

  test("the node entry is where the filesystem work lives", () => {
    expect(Object.keys(nodeBuiltinsUnder(SOURCE, "node"))).not.toHaveLength(0)
  })

  describe("moduleReferencesIn", () => {
    test("counts an import", () => {
      expect(moduleReferencesIn(`import { readFileSync } from "node:fs"`)).toEqual(["node:fs"])
    })

    test("counts a re-export, which also pulls the module in", () => {
      expect(moduleReferencesIn(`export * from "./partial-index-builder"`)).toEqual(["./partial-index-builder"])
    })

    test("counts a side effect import", () => {
      expect(moduleReferencesIn(`import "node:fs"`)).toEqual(["node:fs"])
    })

    test("ignores a type-only import, which the compiler erases", () => {
      expect(moduleReferencesIn(`import type { Stats } from "node:fs"`)).toEqual([])
    })

    test("ignores a type-only re-export", () => {
      expect(moduleReferencesIn(`export type { Stats } from "node:fs"`)).toEqual([])
    })

    test("ignores an inline type-only specifier, which the compiler also erases", () => {
      expect(moduleReferencesIn(`import { type Stats } from "node:fs"`)).toEqual([])
    })

    test("counts a declaration that mixes a type-only specifier with a real one", () => {
      expect(moduleReferencesIn(`import { type Stats, readFileSync } from "node:fs"`)).toEqual(["node:fs"])
    })

    test("counts a default import kept alongside type-only specifiers", () => {
      expect(moduleReferencesIn(`import fs, { type Stats } from "node:fs"`)).toEqual(["node:fs"])
    })

    test("counts a specifier named type, which is a value", () => {
      expect(moduleReferencesIn(`import { type } from "node:fs"`)).toEqual(["node:fs"])
    })

    test("counts a default import named type, which is also a value", () => {
      expect(moduleReferencesIn(`import type from "./adapter.js"`)).toEqual(["./adapter.js"])
    })

    test("ignores a type-only default import, which has a binding after the keyword", () => {
      expect(moduleReferencesIn(`import type Stats from "node:fs"`)).toEqual([])
    })

    test("counts a namespace import", () => {
      expect(moduleReferencesIn(`import * as fs from "node:fs"`)).toEqual(["node:fs"])
    })

    test("counts a dynamic import, which reaches the module at runtime", () => {
      expect(moduleReferencesIn(`export const load = () => import("node:fs")`)).toEqual(["node:fs"])
    })

    test("counts a require call", () => {
      expect(moduleReferencesIn(`require("events")`)).toEqual(["events"])
    })

    test("counts a dynamic import whose specifier is parenthesised", () => {
      expect(moduleReferencesIn(`export const load = () => import(("node:fs"))`)).toEqual(["node:fs"])
    })

    test("counts a dynamic import whose specifier carries an erased assertion", () => {
      expect(moduleReferencesIn(`export const load = () => import("node:fs" as string)`)).toEqual(["node:fs"])
    })

    test("leaves a call that only looks like require alone", () => {
      expect(moduleReferencesIn(`const fs = notRequire("node:fs")`)).toEqual([])
    })

    test("ignores an import type node, which the compiler erases", () => {
      expect(moduleReferencesIn(`type Handle = import("node:fs").Stats`)).toEqual([])
    })

    test("ignores a declaration written inside a comment", () => {
      const source = ["/*", `export { readFileSync } from "node:fs"`, "*/"].join("\n")

      expect(moduleReferencesIn(source)).toEqual([])
    })

    test("ignores a declaration written inside a template string", () => {
      const source = ["const example = `", `import { readFileSync } from "node:fs"`, "`"].join("\n")

      expect(moduleReferencesIn(source)).toEqual([])
    })

    test("a type-only declaration without a from clause does not swallow the next import", () => {
      const source = [`export type { Stats }`, `import { readFileSync } from "node:fs"`].join("\n")

      expect(moduleReferencesIn(source)).toEqual(["node:fs"])
    })
  })

  describe("isNodeBuiltin", () => {
    test("recognises a built-in subpath", () => {
      expect(isNodeBuiltin("fs/promises")).toBe(true)
      expect(isNodeBuiltin("timers/promises")).toBe(true)
    })

    test("recognises a built-in the hand-written list left out", () => {
      expect(isNodeBuiltin("events")).toBe(true)
      expect(isNodeBuiltin("buffer")).toBe(true)
      expect(isNodeBuiltin("assert")).toBe(true)
    })

    test("leaves a relative reference and a workspace package alone", () => {
      expect(isNodeBuiltin("./render-graph")).toBe(false)
      expect(isNodeBuiltin("@herb-tools/core")).toBe(false)
    })
  })
})
