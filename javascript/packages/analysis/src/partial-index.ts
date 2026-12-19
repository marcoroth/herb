import { isERBStrictLocalsNode, isRubyParameterNode } from "@herb-tools/core"
import { candidateTier, partialNameForRoots, resolvePartial, rootIndexFor, templateRank } from "./partial-resolution"

import type { DocumentNode } from "@herb-tools/core"
import type { PartialPaths } from "./partial-resolution"
import type { CallSiteLocation } from "./render-graph-utils"

const KEYWORD_KIND = "keyword"
const KEYWORD_REST_KIND = "keyword_rest"

export interface StrictLocal {
  name: string
  required: boolean
  defaultSource?: string
}

export interface PartialDeclaration {
  file: string
  hasDeclaration: boolean
  hasKeywordRest: boolean
  locals: StrictLocal[]
  location?: CallSiteLocation
}

export type PartialVariants = Map<string, Map<string, PartialDeclaration>>

export interface SerializedPartialIndex {
  viewRoots: string[]
  partials: Record<string, PartialDeclaration>
  variants?: Record<string, Record<string, PartialDeclaration>>
  files?: Record<string, string[]>
  candidates?: Record<string, PartialDeclaration>
}

const VARIANT_SEPARATOR = "+"

function templateBasename(file: string): string {
  const separated = file.replace(/\\/g, "/")
  const separator = separated.lastIndexOf("/")

  return separator === -1 ? separated : separated.slice(separator + 1)
}

export function templateVariant(file: string | undefined): string | null {
  if (!file) return null

  const base = templateBasename(file)
  const start = base.indexOf(VARIANT_SEPARATOR)

  if (start === -1) return null

  const rest = base.slice(start + 1)
  const end = rest.indexOf(".")
  const variant = end === -1 ? rest : rest.slice(0, end)

  return variant === "" ? null : variant
}

function withoutVariant(file: string, variant: string): string {
  return templateBasename(file).replace(`${VARIANT_SEPARATOR}${variant}`, "")
}

function outranksVariant(candidate: string, incumbent: string, variant: string): boolean {
  const candidateRank = templateRank(withoutVariant(candidate, variant))
  const incumbentRank = templateRank(withoutVariant(incumbent, variant))

  if (candidateRank !== incumbentRank) return candidateRank < incumbentRank

  return candidate < incumbent
}

export function outranksTemplate(candidate: string, incumbent: string): boolean {
  const candidateRank = templateRank(candidate)
  const incumbentRank = templateRank(incumbent)

  if (candidateRank !== incumbentRank) return candidateRank < incumbentRank

  return candidate < incumbent
}

export const STRICT_LOCALS_MARKER = "locals"

function locationOf(node: { location?: { start?: { line: number, column: number } } }): CallSiteLocation | undefined {
  const start = node.location?.start

  return start ? { line: start.line, column: start.column } : undefined
}

export function declarationWithoutStrictLocals(file: string): PartialDeclaration {
  return { file, hasDeclaration: false, hasKeywordRest: false, locals: [] }
}

export function declarationFromDocument(document: DocumentNode, file: string): PartialDeclaration {
  const declaration = declarationWithoutStrictLocals(file)

  for (const child of document.children) {
    if (!isERBStrictLocalsNode(child)) continue

    declaration.hasDeclaration = true
    declaration.location = declaration.location ?? locationOf(child)

    for (const local of child.locals) {
      if (!isRubyParameterNode(local)) continue

      if (local.kind === KEYWORD_REST_KIND) {
        declaration.hasKeywordRest = true
        continue
      }

      if (local.kind !== KEYWORD_KIND) continue

      const name = local.name?.value

      if (!name) continue

      const defaultSource = local.default_value?.content

      declaration.locals.push(defaultSource === undefined || defaultSource === null ? { name, required: local.required } : { name, required: local.required, defaultSource })
    }
  }

  return declaration
}

export class PartialIndex {
  readonly viewRoots: string[]

  private readonly declarations: Map<string, PartialDeclaration>
  private readonly variants: PartialVariants
  private readonly files: PartialPaths
  private readonly byFile: Map<string, PartialDeclaration>

  static from(data: SerializedPartialIndex): PartialIndex {
    const variants: PartialVariants = new Map()

    for (const [name, byVariant] of Object.entries(data.variants ?? {})) {
      variants.set(name, new Map(Object.entries(byVariant)))
    }

    const filesByName = new Map(Object.entries(data.files ?? {}))
    const candidates = new Map(Object.entries(data.candidates ?? {}))

    return new PartialIndex(data.viewRoots, new Map(Object.entries(data.partials)), variants, filesByName, candidates)
  }

  constructor(viewRoots: string[], declarations: Map<string, PartialDeclaration>, variants: PartialVariants = new Map(), filesByName?: Map<string, string[]>, declarationsByFile?: Map<string, PartialDeclaration>) {
    this.viewRoots = viewRoots
    this.declarations = declarations
    this.variants = variants
    this.files = new Map()
    this.byFile = new Map(declarationsByFile ?? [])

    for (const [name, declaration] of declarations) {
      const candidates = filesByName?.get(name)

      this.files.set(name, candidates === undefined ? declaration.file : this.ordered(candidates))
      this.byFile.set(declaration.file, declaration)
      this.updateVariant(name, declaration)
    }
  }

  private candidatesFor(name: string): string[] {
    const current = this.files.get(name)

    if (current === undefined) return []

    return Array.isArray(current) ? current : [current]
  }

  private addCandidate(name: string, file: string): void {
    const candidates = this.candidatesFor(name)

    if (candidates.includes(file)) return

    this.files.set(name, this.ordered([...candidates, file]))
  }

  private ordered(candidates: string[]): string[] {
    return [...candidates].sort((left, right) => {
      if (left === right) return 0

      return this.outranks(left, right) ? -1 : 1
    })
  }

  private removeCandidate(name: string, file: string): void {
    const remaining = this.candidatesFor(name).filter(candidate => candidate !== file)

    if (remaining.length === 0) {
      this.files.delete(name)
    } else {
      this.files.set(name, remaining)
    }
  }

  private outranks(candidate: string, incumbent: string): boolean {
    const candidateRoot = rootIndexFor(candidate, this.viewRoots)
    const incumbentRoot = rootIndexFor(incumbent, this.viewRoots)

    if (candidateRoot !== incumbentRoot) return candidateRoot < incumbentRoot

    return outranksTemplate(candidate, incumbent)
  }

  entries(): [string, PartialDeclaration][] {
    return [...this.declarations]
  }

  lookup(partialName: string, sourceFile: string | undefined): PartialDeclaration | null {
    const file = resolvePartial(partialName, sourceFile ?? "", this.files, this.viewRoots)

    if (file === null) return null

    const declaration = this.byFile.get(file) ?? null
    const variant = templateVariant(sourceFile)

    if (variant === null) return declaration

    const name = partialNameForRoots(file, this.viewRoots)
    const matching = name === null ? undefined : this.variants.get(name)?.get(variant)

    if (matching === undefined) return declaration
    if (!this.sameTier(matching.file, file, sourceFile)) return declaration

    return matching
  }

  private sameTier(candidate: string, incumbent: string, sourceFile: string | undefined): boolean {
    const [candidateRoot, candidateRank] = candidateTier(candidate, sourceFile, this.viewRoots)
    const [incumbentRoot, incumbentRank] = candidateTier(incumbent, sourceFile, this.viewRoots)

    return candidateRoot === incumbentRoot && candidateRank === incumbentRank
  }

  update(declaration: PartialDeclaration): string | null {
    const name = partialNameForRoots(declaration.file, this.viewRoots)
    if (name === null) return null

    this.updateVariant(name, declaration)

    const existing = this.declarations.get(name)

    this.byFile.set(declaration.file, declaration)
    this.addCandidate(name, declaration.file)

    if (!existing || existing.file === declaration.file || this.outranks(declaration.file, existing.file)) {
      this.declarations.set(name, declaration)
    }

    return name
  }

  remove(file: string): string | null {
    const name = partialNameForRoots(file, this.viewRoots)
    if (name === null) return null

    const variantRemoved = this.removeVariant(name, file)
    const existing = this.declarations.get(name)
    const known = this.candidatesFor(name).includes(file)

    this.removeCandidate(name, file)
    this.byFile.delete(file)

    if (variantRemoved) {
      this.reelectVariant(name, templateVariant(file))
    }

    if (existing && existing.file === file) {
      const promoted = this.candidatesFor(name)
        .map(candidate => this.byFile.get(candidate))
        .find((candidate): candidate is PartialDeclaration => candidate !== undefined)

      if (promoted) {
        this.declarations.set(name, promoted)
      } else {
        this.declarations.delete(name)
      }
    }

    if (!known && !variantRemoved) return null

    return name
  }

  get size(): number {
    return this.declarations.size
  }

  toJSON(): SerializedPartialIndex {
    const variants: Record<string, Record<string, PartialDeclaration>> = {}

    for (const [name, byVariant] of this.variants) {
      variants[name] = Object.fromEntries(byVariant)
    }

    const files: Record<string, string[]> = {}

    for (const [name] of this.declarations) files[name] = this.candidatesFor(name)

    return {
      viewRoots: this.viewRoots,
      partials: Object.fromEntries(this.declarations),
      variants,
      files,
      candidates: Object.fromEntries(this.byFile),
    }
  }

  private updateVariant(name: string, declaration: PartialDeclaration): boolean {
    const variant = templateVariant(declaration.file)
    if (variant === null) return false

    const byVariant = this.variants.get(name) ?? new Map<string, PartialDeclaration>()
    const existing = byVariant.get(variant)

    if (existing && existing.file !== declaration.file) {
      const candidateRoot = rootIndexFor(declaration.file, this.viewRoots)
      const incumbentRoot = rootIndexFor(existing.file, this.viewRoots)

      if (candidateRoot > incumbentRoot) return false
      if (candidateRoot === incumbentRoot && !outranksVariant(declaration.file, existing.file, variant)) return false
    }

    byVariant.set(variant, declaration)
    this.variants.set(name, byVariant)

    return true
  }

  private reelectVariant(name: string, variant: string | null): void {
    if (variant === null) return

    for (const candidate of this.candidatesFor(name)) {
      if (templateVariant(candidate) !== variant) continue

      const declaration = this.byFile.get(candidate)

      if (declaration) this.updateVariant(name, declaration)
    }
  }

  private removeVariant(name: string, file: string): boolean {
    const variant = templateVariant(file)
    if (variant === null) return false

    const byVariant = this.variants.get(name)
    if (byVariant?.get(variant)?.file !== file) return false

    byVariant.delete(variant)

    if (byVariant.size === 0) this.variants.delete(name)

    return true
  }
}
