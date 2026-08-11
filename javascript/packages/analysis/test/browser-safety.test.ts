import { describe, test, expect } from "vitest"

import { readFileSync, existsSync } from "node:fs"
import { join } from "node:path"

const SOURCE = join(__dirname, "..", "src")

const NODE_BUILTIN = /^(node:|(fs|path|os|url|crypto|util|stream|http|https|net|zlib|child_process|worker_threads|module|process)$)/

export function moduleReferencesIn(source: string): string[] {
  const references: string[] = []

  for (const match of source.matchAll(/^(?:import|export)\s+(type\s+)?(?:[^'"]*?from\s+)?["']([^"']+)["']/gm)) {
    if (match[1]) continue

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
      if (reference.startsWith("./")) queue.push(reference.slice(2))
    }
  }

  return [...seen]
}

function nodeBuiltinsUnder(entry: string): Record<string, string[]> {
  const offenders: Record<string, string[]> = {}

  for (const module of reachableFrom(entry)) {
    const source = sourceOf(module)

    if (source === null) continue

    const builtins = moduleReferencesIn(source).filter(reference => NODE_BUILTIN.test(reference))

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
  })
})
