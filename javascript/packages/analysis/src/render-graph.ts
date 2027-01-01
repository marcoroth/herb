import { EMPTY_CHAIN, NO_ROOTS, MAX_ANCESTOR_CHAINS } from "./render-graph-utils.js"
import { WILDCARD, matchesTarget } from "./render-targets.js"
import { partialNameForFile } from "./partial-resolution.js"

import type { PartialContext, PartialCallSite, PossibleCallSite, TemplateRoots, SerializedRenderGraph, InferredSignature, AncestorChain, CallFrame, YieldSite } from "./render-graph-utils.js"

function sameYield(left: PartialCallSite, right?: PartialCallSite): boolean {
  if (!right) return false

  return (
    left.location?.line === right.location?.line &&
    left.location?.column === right.location?.column &&
    left.ancestors.join(">") === right.ancestors.join(">") &&
    JSON.stringify(left.ancestorAttributes) === JSON.stringify(right.ancestorAttributes)
  )
}

interface PossibleTarget {
  segments: string[]
  tags: string[]
}

function sharedTags(tags: string[] | undefined, other: string[]): string[] {
  return tags ? tags.filter(tag => other.includes(tag)) : other
}

const UNRESOLVED: PartialContext = Object.freeze({ chains: [], resolved: false })
const DOCUMENT_ROOT: PartialContext = Object.freeze({ chains: [EMPTY_CHAIN], resolved: true })

export class RenderGraph {
  private readonly callSites: Map<string, PartialCallSite[]>
  private readonly roots: Map<string, TemplateRoots>
  private readonly documentRoots: Set<string>
  private readonly unresolvedRenders: Map<string, number>
  private readonly skippedFiles: Set<string>
  private readonly possibleCallSites: Map<string, PossibleCallSite[]>
  private readonly contexts: Map<string, PartialContext>
  private readonly possibleCallerTags: Map<string, string[] | undefined>
  private possibleTargets: PossibleTarget[] | null

  static from(data: SerializedRenderGraph): RenderGraph {
    return new RenderGraph(
      new Map(Object.entries(data.callSites)),
      new Map(Object.entries(data.roots ?? {})),
      new Set(data.documentRoots ?? []),
      new Map(Object.entries(data.unresolvedRenders ?? {})),
      new Set(data.skippedFiles ?? []),
      new Map(Object.entries(data.possibleCallSites ?? {}))
    )
  }

  constructor(callSites: Map<string, PartialCallSite[]>, roots: Map<string, TemplateRoots>, documentRoots: Set<string>, unresolvedRenders: Map<string, number>, skippedFiles: Set<string>, possibleCallSites: Map<string, PossibleCallSite[]> = new Map()) {
    this.callSites = callSites
    this.roots = roots
    this.documentRoots = documentRoots
    this.contexts = new Map()
    this.unresolvedRenders = unresolvedRenders
    this.skippedFiles = skippedFiles
    this.possibleCallSites = possibleCallSites
    this.possibleCallerTags = new Map()
    this.possibleTargets = null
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

  setRoots(file: string, roots: TemplateRoots): void {
    this.roots.set(file, roots)
  }

  callersOf(partialFile: string): PartialCallSite[] {
    return this.callSites.get(partialFile) ?? []
  }

  replaceCallsFrom(caller: string, sites: Map<string, PartialCallSite[]>, unresolved = 0, possible: PossibleCallSite[] = []): boolean {
    let changed = this.replaceUnresolvedFrom(caller, unresolved)

    if (this.replacePossibleCallSitesFrom(caller, possible)) changed = true

    if (this.dropCallsFrom(caller, callSite => (callSite.via ?? "render") === "render")) changed = true

    for (const [partialFile, callSites] of sites) {
      if (callSites.length === 0) continue

      changed = true

      this.callSites.set(partialFile, [...this.callersOf(partialFile), ...callSites])
    }

    if (changed) this.clearContexts()

    return changed
  }

  replaceLayoutYieldsFrom(layout: string, yields: YieldSite[]): boolean {
    let changed = false

    for (const [partialFile, callSites] of this.callSites) {
      const isYield = (callSite: PartialCallSite) => callSite.caller === layout && (callSite.via ?? "render") === "layout"
      const previous = callSites.filter(isYield)

      if (previous.length === 0) continue

      const kept = callSites.filter(callSite => !isYield(callSite))

      const replacements: PartialCallSite[] = yields.map(({ ancestors, ancestorAttributes, location }) => ({
        caller: layout,
        locals: [],
        ancestors,
        ancestorAttributes,
        via: "layout",
        location,
      }))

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

    if (changed) this.clearContexts()

    return changed
  }

  removeCallsFrom(caller: string): boolean {
    let changed = this.replaceUnresolvedFrom(caller, 0)

    if (this.replacePossibleCallSitesFrom(caller, [])) changed = true

    if (this.dropCallsFrom(caller, () => true)) changed = true

    if (changed) this.clearContexts()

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

  private replacePossibleCallSitesFrom(caller: string, possible: PossibleCallSite[]): boolean {
    const previous = this.possibleCallSites.get(caller) ?? []

    if (JSON.stringify(previous) === JSON.stringify(possible)) return false

    if (possible.length === 0) {
      this.possibleCallSites.delete(caller)
    } else {
      this.possibleCallSites.set(caller, possible)
    }

    return true
  }

  removeCallsTo(partialFile: string): boolean {
    if (!this.callSites.delete(partialFile)) return false

    this.clearContexts()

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
    let missingCallerTags = this.tagsAroundPossibleCallersOf(file)

    for (const callSite of callSites) {
      const parent = this.resolveContext(callSite.caller, visiting)
      if (!parent.resolved) resolved = false

      if (parent.missingCallerTags) {
        missingCallerTags = sharedTags(missingCallerTags, [...parent.missingCallerTags, ...callSite.ancestors])
      }

      const frame = this.frameFor(callSite)
      const prefixes = parent.chains.length > 0 ? parent.chains : [EMPTY_CHAIN]

      for (const prefix of prefixes) {
        const tags = [...prefix.tags, ...callSite.ancestors]
        const attributes = [
          ...(prefix.attributes ?? prefix.tags.map(() => ({}))),
          ...(callSite.ancestorAttributes ?? callSite.ancestors.map(() => ({}))),
        ]

        const key = JSON.stringify([tags, attributes])
        const existing = byKey.get(key)

        if (existing) {
          existing.occurrences += prefix.occurrences

          continue
        }

        if (chains.length >= MAX_ANCESTOR_CHAINS) {
          resolved = false
          missingCallerTags = sharedTags(missingCallerTags, [...prefixes.map(({ tags }) => tags).reduce(sharedTags), ...callSite.ancestors])

          break
        }

        const chain: AncestorChain = {
          tags,
          ...(attributes.some(attribute => Object.keys(attribute).length > 0) ? { attributes } : {}),
          frames: [...prefix.frames, frame],
          occurrences: prefix.occurrences,
        }

        byKey.set(key, chain)
        chains.push(chain)
      }
    }

    visiting.delete(file)

    return { chains, resolved, ...(missingCallerTags ? { missingCallerTags } : {}) }
  }

  private tagsAroundPossibleCallersOf(file: string): string[] | undefined {
    if (this.possibleCallerTags.has(file)) return this.possibleCallerTags.get(file)

    const name = partialNameForFile(file, ".")

    let tags: string[] | undefined

    if (name !== null) {
      this.possibleTargets ??= this.collectPossibleTargets()

      for (const target of this.possibleTargets) {
        if (tags?.length === 0) break
        if (matchesTarget(target.segments, name)) tags = sharedTags(tags, target.tags)
      }
    }

    this.possibleCallerTags.set(file, tags)

    return tags
  }

  private collectPossibleTargets(): PossibleTarget[] {
    const targets = new Map<string, string[]>()

    for (const callSites of this.possibleCallSites.values()) {
      for (const { path, ancestors } of callSites) {
        targets.set(path, sharedTags(targets.get(path), ancestors))
      }
    }

    return [...targets].map(([path, tags]) => ({ segments: path.split(WILDCARD), tags }))
  }

  private clearContexts(): void {
    this.contexts.clear()
    this.possibleCallerTags.clear()
    this.possibleTargets = null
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
      skippedFiles: [...this.skippedFiles].sort(),
      possibleCallSites: Object.fromEntries(this.possibleCallSites)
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
