import { EMPTY_CHAIN, NO_ROOTS, MAX_ANCESTOR_CHAINS, layoutCallSite } from "./render-graph-utils.js"

import type { PartialContext, PartialCallSite, TemplateRoots, SerializedRenderGraph, InferredSignature, AncestorChain, CallFrame, YieldSite } from "./render-graph-utils.js"

function sameNames(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((name, index) => name === right[index])
}

function sameRoots(left: TemplateRoots, right: TemplateRoots): boolean {
  return (
    left.resolved === right.resolved &&
    sameNames(left.tags, right.tags) &&
    sameNames(left.conditionalTags, right.conditionalTags) &&
    sameNames(left.renders, right.renders)
  )
}

function sameCallSite(left: PartialCallSite, right: PartialCallSite): boolean {
  return (
    left.caller === right.caller &&
    (left.via ?? "render") === (right.via ?? "render") &&
    left.objectLocal === right.objectLocal &&
    left.location?.line === right.location?.line &&
    left.location?.column === right.location?.column &&
    left.opaqueAt === right.opaqueAt &&
    left.detached === right.detached &&
    sameNames(left.locals, right.locals) &&
    sameNames(left.ancestors, right.ancestors) &&
    JSON.stringify(left.ancestorAttributes) === JSON.stringify(right.ancestorAttributes)
  )
}

function sameCallSites(left: PartialCallSite[], right: PartialCallSite[]): boolean {
  return left.length === right.length && left.every((callSite, index) => sameCallSite(callSite, right[index]))
}

const UNRESOLVED: PartialContext = Object.freeze({ chains: [], resolved: false })
const DOCUMENT_ROOT: PartialContext = Object.freeze({ chains: [EMPTY_CHAIN], resolved: true })

export class RenderGraph {
  private readonly callSites: Map<string, PartialCallSite[]>
  private readonly roots: Map<string, TemplateRoots>
  private readonly documentRoots: Set<string>
  private readonly unresolvedRenders: Map<string, number>
  private readonly skippedFiles: Set<string>
  private layoutsByFile = new Map<string, string>()
  private readonly layoutYields = new Map<string, PartialCallSite[]>()
  private readonly contexts: Map<string, PartialContext>

  static from(data: SerializedRenderGraph): RenderGraph {
    return new RenderGraph(
      new Map(Object.entries(data.callSites)),
      new Map(Object.entries(data.roots ?? {})),
      new Set(data.documentRoots ?? []),
      new Map(Object.entries(data.unresolvedRenders ?? {})),
      new Set(data.skippedFiles ?? [])
    )
  }

  constructor(callSites: Map<string, PartialCallSite[]>, roots: Map<string, TemplateRoots>, documentRoots: Set<string>, unresolvedRenders: Map<string, number>, skippedFiles: Set<string>) {
    this.callSites = callSites
    this.roots = roots
    this.documentRoots = documentRoots
    this.contexts = new Map()
    this.unresolvedRenders = unresolvedRenders
    this.skippedFiles = skippedFiles
  }

  get unresolvedRenderCount(): number {
    let total = 0

    for (const count of this.unresolvedRenders.values()) {
      total += count
    }

    return total
  }

  get skippedFileCount(): number {
    return this.skippedFiles.size
  }

  get isComplete(): boolean {
    return this.unresolvedRenders.size === 0 && this.skippedFiles.size === 0
  }

  rootsOf(file: string): TemplateRoots {
    return this.roots.get(file) ?? NO_ROOTS
  }

  setRoots(file: string, roots: TemplateRoots): boolean {
    const changed = !sameRoots(roots, this.rootsOf(file))

    this.roots.set(file, roots)

    return changed
  }

  removeRoots(file: string): boolean {
    const rootsChanged = this.setRoots(file, NO_ROOTS)

    this.roots.delete(file)

    return this.removeDocumentRoot(file) || rootsChanged
  }

  isTemplate(file: string): boolean {
    return this.roots.has(file)
  }

  get templates(): string[] {
    return [...this.roots.keys()]
  }

  addDocumentRoot(file: string): boolean {
    if (this.documentRoots.has(file)) return false

    this.documentRoots.add(file)
    this.contexts.clear()

    return true
  }

  removeDocumentRoot(file: string): boolean {
    if (!this.documentRoots.delete(file)) return false

    this.contexts.clear()

    return true
  }

  callersOf(partialFile: string): PartialCallSite[] {
    return this.callSites.get(partialFile) ?? []
  }

  replaceCallsFrom(caller: string, sites: Map<string, PartialCallSite[]>, unresolved = 0): boolean {
    return this.replaceMatchingCallsFrom(caller, sites, unresolved, () => true)
  }

  replaceRenderCallsFrom(caller: string, sites: Map<string, PartialCallSite[]>, unresolved = 0): boolean {
    return this.replaceMatchingCallsFrom(caller, sites, unresolved, callSite => callSite.via !== "layout")
  }

  replaceLayoutYieldsFrom(layout: string, yields: YieldSite[]): boolean {
    const isYield = (callSite: PartialCallSite) => callSite.caller === layout && callSite.via === "layout"
    const replacements = yields.map(site => layoutCallSite(layout, site))

    let changed = this.setLayoutYields(layout, yields)

    for (const [file, callSites] of this.callSites) {
      if (!callSites.some(isYield)) continue
      if (this.replaceMatchingCallersOf(file, replacements, isYield)) changed = true
    }

    if (changed) this.contexts.clear()

    return changed
  }

  setLayoutYields(layout: string, yields: YieldSite[]): boolean {
    const callSites = yields.map(site => layoutCallSite(layout, site))

    if (sameCallSites(this.layoutYields.get(layout) ?? [], callSites)) return false

    if (callSites.length > 0) {
      this.layoutYields.set(layout, callSites)
    } else {
      this.layoutYields.delete(layout)
    }

    return this.replaceLayoutCallsTo(this.templates.filter(file => this.layoutsByFile.get(file) === layout))
  }

  assignLayouts(layoutsByFile: Map<string, string>): boolean {
    this.layoutsByFile = layoutsByFile

    return this.replaceLayoutCallsTo(this.templates)
  }

  removeCallsFrom(caller: string): boolean {
    return this.replaceCallsFrom(caller, new Map())
  }

  private replaceLayoutCallsTo(files: string[]): boolean {
    let changed = false

    for (const file of files) {
      const layout = this.layoutsByFile.get(file)
      const yields = layout === undefined ? [] : this.layoutYields.get(layout) ?? []

      if (this.replaceMatchingCallersOf(file, yields, callSite => callSite.via === "layout")) changed = true
    }

    if (changed) this.contexts.clear()

    return changed
  }

  private replaceMatchingCallsFrom(caller: string, sites: Map<string, PartialCallSite[]>, unresolved: number, matches: (callSite: PartialCallSite) => boolean): boolean {
    let changed = this.replaceUnresolvedFrom(caller, unresolved)

    for (const file of new Set([...this.callSites.keys(), ...sites.keys()])) {
      if (this.replaceMatchingCallersOf(file, sites.get(file) ?? [], callSite => callSite.caller === caller && matches(callSite))) changed = true
    }

    if (changed) this.contexts.clear()

    return changed
  }

  private replaceMatchingCallersOf(file: string, replacements: PartialCallSite[], matches: (callSite: PartialCallSite) => boolean): boolean {
    const callSites = this.callersOf(file)

    if (sameCallSites(callSites.filter(matches), replacements)) return false

    const remaining = [...callSites.filter(callSite => !matches(callSite)), ...replacements]

    if (remaining.length > 0) {
      this.callSites.set(file, remaining)
    } else {
      this.callSites.delete(file)
    }

    return true
  }

  private replaceUnresolvedFrom(caller: string, unresolved: number): boolean {
    const previous = this.unresolvedRenders.get(caller) ?? 0

    if (previous === unresolved) return false

    if (unresolved === 0) {
      this.unresolvedRenders.delete(caller)
    } else {
      this.unresolvedRenders.set(caller, unresolved)
    }

    return true
  }

  removeCallsTo(partialFile: string): boolean {
    if (!this.callSites.delete(partialFile)) return false

    this.contexts.clear()

    return true
  }

  inferSignature(partialFile: string): InferredSignature {
    const callers = this.callersOf(partialFile)
    const names: string[] = []

    for (const callSite of callers) {
      for (const local of callSite.locals) {
        if (!names.includes(local)) names.push(local)
      }
    }

    names.sort()

    return {
      locals: names.map(name => ({ name, required: false })),
      callSiteCount: callers.length,
      keywordRest: !this.isComplete
    }
  }

  contextOf(file: string): PartialContext {
    const cached = this.contexts.get(file)
    if (cached) return cached

    const context = this.resolveContext(file, new Set())

    this.contexts.set(file, context)

    return context
  }

  private resolveContext(file: string, visiting: Set<string>): PartialContext {
    if (this.documentRoots.has(file)) return DOCUMENT_ROOT
    if (visiting.has(file)) return UNRESOLVED

    const callSites = this.callersOf(file)
    if (callSites.length === 0) return UNRESOLVED

    visiting.add(file)

    const chains: AncestorChain[] = []
    const byKey = new Map<string, AncestorChain>()

    let resolved = true

    for (const callSite of callSites) {
      const parent = callSite.detached ? UNRESOLVED : this.resolveContext(callSite.caller, visiting)
      if (!parent.resolved) resolved = false

      const frame = this.frameFor(callSite)
      const prefixes = parent.chains.length > 0 ? parent.chains : [EMPTY_CHAIN]

      for (const prefix of prefixes) {
        const tags = [...prefix.tags, ...callSite.ancestors]
        const attributes = [
          ...(prefix.attributes ?? prefix.tags.map(() => ({}))),
          ...(callSite.ancestorAttributes ?? callSite.ancestors.map(() => ({}))),
        ]

        const opaqueAt = callSite.opaqueAt === undefined ? prefix.opaqueAt : prefix.tags.length + callSite.opaqueAt
        const key = JSON.stringify([tags, attributes, opaqueAt])
        const existing = byKey.get(key)

        if (existing) {
          existing.occurrences += prefix.occurrences

          continue
        }

        if (chains.length >= MAX_ANCESTOR_CHAINS) {
          resolved = false

          break
        }

        const chain: AncestorChain = {
          tags,
          ...(attributes.some(attribute => Object.keys(attribute).length > 0) ? { attributes } : {}),
          ...(opaqueAt === undefined ? {} : { opaqueAt }),
          frames: [...prefix.frames, frame],
          occurrences: prefix.occurrences,
        }

        byKey.set(key, chain)
        chains.push(chain)
      }
    }

    visiting.delete(file)

    return { chains, resolved }
  }

  get size(): number {
    return this.callSites.size
  }

  toJSON(): SerializedRenderGraph {
    return {
      callSites: Object.fromEntries(this.callSites),
      roots: Object.fromEntries(this.roots),
      documentRoots: [...this.documentRoots].sort(),
      unresolvedRenders: Object.fromEntries(this.unresolvedRenders),
      skippedFiles: [...this.skippedFiles].sort()
    }
  }

  private frameFor(callSite: PartialCallSite): CallFrame {
    return {
      file: callSite.caller,
      ancestors: callSite.ancestors,
      ...(callSite.ancestorAttributes ? { ancestorAttributes: callSite.ancestorAttributes } : {}),
      via: callSite.via ?? "render",
      location: callSite.location ?? null,
    }
  }
}
