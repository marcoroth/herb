import { readFileSync, existsSync } from "node:fs"
import { join, dirname, normalize } from "node:path"
import { builtinModules } from "node:module"

const BUILTINS = new Set(builtinModules)

export function isNodeBuiltin(reference: string): boolean {
  if (reference.startsWith("node:")) return true
  if (reference.startsWith(".") || reference.startsWith("/")) return false

  return BUILTINS.has(reference) || BUILTINS.has(reference.split("/")[0])
}

function everySpecifierIsTypeOnly(declaration: string): boolean {
  const clause = declaration.match(/^(?:import|export)\s+([\s\S]*?)\s*from\s*["']/)

  if (clause === null) return false

  const braces = clause[1].trim()

  if (!braces.startsWith("{") || !braces.endsWith("}")) return false

  const specifiers = braces.slice(1, -1).split(",").map(specifier => specifier.trim()).filter(specifier => specifier.length > 0)

  return specifiers.length > 0 && specifiers.every(specifier => /^type\s/.test(specifier))
}

export function moduleReferencesIn(source: string): string[] {
  const references: string[] = []

  for (const declaration of source.split(/^(?=(?:import|export)\b)/m)) {
    const match = declaration.match(/^(?:import|export)\s+(type\s+(?!from\s*["']))?(?:[^'"]*?from\s+)?["']([^"']+)["']/)

    if (match === null) continue
    if (match[1]) continue
    if (everySpecifierIsTypeOnly(match[0])) continue

    references.push(match[2])
  }

  return references
}

function resolveModule(root: string, module: string): string | null {
  const base = module.replace(/\.js$/, "")

  if (existsSync(join(root, `${base}.ts`))) return base
  if (existsSync(join(root, base, "index.ts"))) return join(base, "index")

  return null
}

function sourceOf(root: string, module: string): string | null {
  const file = join(root, `${module}.ts`)

  return existsSync(file) ? readFileSync(file, "utf-8") : null
}

export function reachableFrom(root: string, entry: string): string[] {
  const seen = new Set<string>()
  const queue = [entry]

  while (queue.length > 0) {
    const module = resolveModule(root, queue.pop()!)

    if (module === null) continue
    if (seen.has(module)) continue

    seen.add(module)

    const source = sourceOf(root, module)

    if (source === null) continue

    for (const reference of moduleReferencesIn(source)) {
      if (!reference.startsWith(".")) continue

      queue.push(normalize(join(dirname(module), reference)))
    }
  }

  return [...seen]
}

export function nodeBuiltinsUnder(root: string, entry: string): Record<string, string[]> {
  const offenders: Record<string, string[]> = {}

  for (const module of reachableFrom(root, entry)) {
    const source = sourceOf(root, module)

    if (source === null) continue

    const builtins = moduleReferencesIn(source).filter(reference => isNodeBuiltin(reference))

    if (builtins.length > 0) offenders[module] = builtins
  }

  return offenders
}
