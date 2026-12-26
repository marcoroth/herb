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

function sameYield(left: PartialCallSite, right?: PartialCallSite): boolean {
  if (!right) return false

  return (
    left.location?.line === right.location?.line &&
    left.location?.column === right.location?.column &&
    left.ancestors.join(">") === right.ancestors.join(">") &&
    left.opaqueAt === right.opaqueAt &&
    left.detached === right.detached &&
    JSON.stringify(left.ancestorAttributes) === JSON.stringify(right.ancestorAttributes)
  )
}

const UNRESOLVED: PartialContext = Object.freeze({ chains: [], resolved: false })
const DOCUMENT_ROOT: PartialContext = Object.freeze({ chains: [EMPTY_CHAIN], resolved: true })

export class RenderGraph {
  private readonly callSites: Map<string, PartialCallSite[]>
  private readonly roots: Map<string, TemplateRoots>
  private readonly documentRoots: Set<string>
  private readonly unresolvedRenders: Map<string, number>
  private readonly skippedFiles: Set<string>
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
    let changed = false

    for (const [partialFile, callSites] of this.callSites) {
      const isYield = (callSite: PartialCallSite) => callSite.caller === layout && callSite.via === "layout"
      const previous = callSites.filter(isYield)

      if (previous.length === 0) continue

      const kept = callSites.filter(callSite => !isYield(callSite))

      const replacements = yields.map(site => layoutCallSite(layout, site))

      if (previous.length === replacements.length && replacements.every((replacement, index) => sameYield(replacement, previous[index]))) {
        continue
      }

      changed = true

      if (kept.length + replacements.length > 0) {
        this.callSites.set(partialFile, [...kept, ...replacements])
      } else {
        this.callSites.delete(partialFile)
      }
    }

    if (changed) this.contexts.clear()

    return changed
  }

  isLayoutUsed(layout: string): boolean {
    for (const callSites of this.callSites.values()) {
      if (callSites.some(callSite => callSite.caller === layout && callSite.via === "layout")) return true
    }

    return false
  }

  assignLayoutYields(layout: string, files: string[], yields: YieldSite[]): boolean {
    if (files.length === 0) return false

    for (const file of files) {
      const kept = this.callersOf(file).filter(callSite => callSite.via !== "layout")

      this.callSites.set(file, [...kept, ...yields.map(site => layoutCallSite(layout, site))])
    }

    this.contexts.clear()

    return true
  }

  private replaceMatchingCallsFrom(caller: string, sites: Map<string, PartialCallSite[]>, unresolved: number, matches: (callSite: PartialCallSite) => boolean): boolean {
    let changed = this.replaceUnresolvedFrom(caller, unresolved)

    if (this.dropCallsFrom(caller, matches)) changed = true

    for (const [partialFile, callSites] of sites) {
      if (callSites.length === 0) continue

      changed = true

      this.callSites.set(partialFile, [...this.callersOf(partialFile), ...callSites])
    }

    if (changed) this.contexts.clear()

    return changed
  }

  private dropCallsFrom(caller: string, matches: (callSite: PartialCallSite) => boolean): boolean {
    let changed = false

    for (const [partialFile, callSites] of this.callSites) {
      const remaining = callSites.filter(callSite => callSite.caller !== caller || !matches(callSite))

      if (remaining.length === callSites.length) continue

      changed = true

      if (remaining.length > 0) {
        this.callSites.set(partialFile, remaining)
      } else {
        this.callSites.delete(partialFile)
      }
    }

    return changed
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
