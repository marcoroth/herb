import { describe, test, expect } from "vitest"

import { readFileSync, existsSync } from "node:fs"
import { join, dirname, normalize } from "node:path"
import { builtinModules } from "node:module"

const SOURCE = join(__dirname, "..", "src")

const BUILTINS = new Set(builtinModules)

export function isNodeBuiltin(reference: string): boolean {
  if (reference.startsWith("node:")) return true
  if (reference.startsWith(".") || reference.startsWith("/")) return false

  return BUILTINS.has(reference) || BUILTINS.has(reference.split("/")[0])
}

function everySpecifierIsTypeOnly(declaration: string): boolean {
  const braces = declaration.match(/\{([^}]*)\}/)

  if (braces === null) return false

  const specifiers = braces[1].split(",").map(specifier => specifier.trim()).filter(specifier => specifier.length > 0)

  return specifiers.length > 0 && specifiers.every(specifier => /^type\s/.test(specifier))
}

export function moduleReferencesIn(source: string): string[] {
  const references: string[] = []

  for (const declaration of source.split(/^(?=(?:import|export)\b)/m)) {
    const match = declaration.match(/^(?:import|export)\s+(type\s+)?(?:[^'"]*?from\s+)?["']([^"']+)["']/)

    if (match === null) continue
    if (match[1]) continue
    if (everySpecifierIsTypeOnly(match[0])) continue

    references.push(match[2])
  }

  return references
}

function sourceOf(module: string): string | null {
  const file = join(SOURCE, `${module.replace(/\.js$/, "")}.ts`)

  return existsSync(file) ? readFileSync(file, "utf-8") : null
}

function reachableFrom(entry: string): string[] {
  const seen = new Set<string>()
  const queue = [entry]

  while (queue.length > 0) {
    const module = queue.pop()!.replace(/\.js$/, "")

    if (seen.has(module)) continue

    seen.add(module)

    const source = sourceOf(module)

    if (source === null) continue

    for (const reference of moduleReferencesIn(source)) {
      if (!reference.startsWith(".")) continue

      queue.push(normalize(join(dirname(module), reference)))
    }
  }

  return [...seen]
}

function nodeBuiltinsUnder(entry: string): Record<string, string[]> {
  const offenders: Record<string, string[]> = {}

  for (const module of reachableFrom(entry)) {
    const source = sourceOf(module)

    if (source === null) continue

    const builtins = moduleReferencesIn(source).filter(reference => isNodeBuiltin(reference))

    if (builtins.length > 0) offenders[module] = builtins
  }

  return offenders
}

describe("browser safety", () => {
  test("nothing reachable from the root entry imports a Node built-in", () => {
    expect(nodeBuiltinsUnder("index")).toEqual({})
  })

  test("the root entry does not reach the modules that read from disk", () => {
    const reachable = reachableFrom("index")

    expect(reachable).not.toContain("partial-index-builder")
    expect(reachable).not.toContain("render-graph-builder")
    expect(reachable).not.toContain("project-index")
  })

  test("the node entry is where the filesystem work lives", () => {
    expect(Object.keys(nodeBuiltinsUnder("node"))).not.toHaveLength(0)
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
    test("a type-only declaration without a from clause does not swallow the next import", () => {
      const source = [`export type { Stats }`, `import { readFileSync } from "node:fs"`].join("\n")

      expect(moduleReferencesIn(source)).toEqual(["node:fs"])
    })

    test("ignores an inline type-only specifier, which the compiler also erases", () => {
      expect(moduleReferencesIn(`import { type Stats } from "node:fs"`)).toEqual([])
    })

    test("counts a declaration that mixes a type-only specifier with a real one", () => {
      expect(moduleReferencesIn(`import { type Stats, readFileSync } from "node:fs"`)).toEqual(["node:fs"])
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
