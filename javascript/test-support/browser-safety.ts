import { readFileSync, existsSync } from "node:fs"
import { join, dirname, normalize } from "node:path"
import { builtinModules } from "node:module"

import ts from "typescript"

const BUILTINS = new Set(builtinModules)

export function isNodeBuiltin(reference: string): boolean {
  if (reference.startsWith("node:")) return true
  if (reference.startsWith(".") || reference.startsWith("/")) return false

  return BUILTINS.has(reference) || BUILTINS.has(reference.split("/")[0])
}

function isTypeOnlyImport(node: ts.ImportDeclaration): boolean {
  const clause = node.importClause

  if (clause === undefined) return false
  if (clause.isTypeOnly) return true
  if (clause.name !== undefined) return false

  const bindings = clause.namedBindings

  if (bindings === undefined || ts.isNamespaceImport(bindings)) return false

  return bindings.elements.length > 0 && bindings.elements.every(element => element.isTypeOnly)
}

function isTypeOnlyExport(node: ts.ExportDeclaration): boolean {
  if (node.isTypeOnly) return true

  const clause = node.exportClause

  if (clause === undefined || ts.isNamespaceExport(clause)) return false

  return clause.elements.length > 0 && clause.elements.every(element => element.isTypeOnly)
}

function callReference(node: ts.CallExpression): string | null {
  const dynamic = node.expression.kind === ts.SyntaxKind.ImportKeyword
  const required = ts.isIdentifier(node.expression) && node.expression.text === "require"

  if (!dynamic && !required) return null

  const argument = node.arguments[0]

  return argument !== undefined && ts.isStringLiteralLike(argument) ? argument.text : null
}

export function moduleReferencesIn(source: string): string[] {
  const file = ts.createSourceFile("module.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const references: string[] = []

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteralLike(node.moduleSpecifier)) {
      if (!isTypeOnlyImport(node)) references.push(node.moduleSpecifier.text)
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined && ts.isStringLiteralLike(node.moduleSpecifier)) {
      if (!isTypeOnlyExport(node)) references.push(node.moduleSpecifier.text)
    } else if (ts.isCallExpression(node)) {
      const reference = callReference(node)

      if (reference !== null) references.push(reference)
    }

    ts.forEachChild(node, visit)
  }

  visit(file)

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
