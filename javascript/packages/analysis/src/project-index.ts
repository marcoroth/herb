import { join, relative } from "node:path"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

import { isPartialPath, isTemplatePath } from "./partial-resolution"
import { buildPartialIndex, declarationFromFile, declarationFromSource } from "./partial-index-builder"
import { buildRenderGraph, collectCallSites, layoutsByFile } from "./render-graph-builder"

import type { HerbBackend } from "@herb-tools/core"
import type { PartialIndex } from "./partial-index"
import type { RenderGraph } from "./render-graph"
import type { PartialCallSite, TemplateRoots, YieldSite } from "./render-graph-utils"

const FILE_SCHEME = "file://"

export interface AnalysisLogger {
  log(message: string): void
  warn(message: string): void
}

export interface ProjectIndexOptions {
  root: string
  backend: HerbBackend
  resolveLayouts?: boolean
  logger?: AnalysisLogger
}

/**
 * The front door to a project's analysis. It owns the indexes, which have to
 * be built in order because call sites are resolved against the declarations,
 * and keeps them in step as files change.
 *
 * Indexing a project reads from disk, which is why this lives behind the `node`
 * entry point rather than the browser-safe root.
 */
export class ProjectIndex {
  public readonly root: string

  private readonly backend: HerbBackend
  private readonly resolveLayouts: boolean
  private readonly logger?: AnalysisLogger

  private partialIndex?: PartialIndex
  private callerIndex?: RenderGraph
  private readonly sources = new Map<string, string>()

  constructor({ root, backend, resolveLayouts = false, logger }: ProjectIndexOptions) {
    this.root = root
    this.backend = backend
    this.resolveLayouts = resolveLayouts
    this.logger = logger
  }

  get partials(): PartialIndex | undefined {
    return this.partialIndex
  }

  get callers(): RenderGraph | undefined {
    return this.callerIndex
  }

  get viewRoots(): string[] | undefined {
    return this.partialIndex?.viewRoots
  }

  async indexAll(): Promise<void> {
    await this.indexPartials()
    await this.indexCallers()
  }

  async indexPartials(): Promise<void> {
    try {
      this.partialIndex = await buildPartialIndex(this.backend, this.root)

      this.logger?.log(`[Partials] Indexed ${this.partialIndex.size} partials under ${this.partialIndex.viewRoots.join(", ")}`)
    } catch (error) {
      this.logger?.warn(`[Partials] Failed to index partials: ${this.messageFor(error)}`)
    }
  }

  async indexCallers(): Promise<void> {
    if (!this.partialIndex) {
      this.callerIndex = undefined

      return
    }

    try {
      this.callerIndex = await buildRenderGraph(this.backend, this.root, this.partialIndex, {
        resolveLayouts: this.resolveLayouts,
      })

      this.logger?.log(`[Partials] Indexed call sites for ${this.callerIndex.size} partials`)
    } catch (error) {
      this.logger?.warn(`[Partials] Failed to index partial call sites: ${this.messageFor(error)}`)
    }
  }

  async handleCreate(uri: string, source?: string): Promise<boolean> {
    this.updatePartial(uri, source)

    await this.indexCallers()

    for (const file of this.sources.keys()) this.recollectCallSites(file)

    return true
  }

  forget(uri: string): boolean {
    const file = this.templateFileFor(uri)

    if (!file || !this.sources.delete(file)) return false
    if (this.read(join(this.root, file)) === null) return this.remove(uri)

    return this.recollectCallSites(file)
  }

  handleChange(uri: string, source?: string): boolean {
    const declarationChanged = this.updatePartial(uri, source)
    const callsChanged = this.updateCallSites(uri, source)

    return declarationChanged || callsChanged
  }

  remove(uri: string): boolean {
    const affected = this.callersReaching(uri)
    const stoppedCalling = this.removeCallSites(uri)
    const removed = this.removePartial(uri)

    let recollected = false

    for (const caller of affected) {
      recollected = this.recollectCallSites(caller) || recollected
    }

    return removed || stoppedCalling || recollected
  }

  private callersReaching(uri: string): Set<string> {
    const file = this.templateFileFor(uri)

    if (!this.callerIndex || !file) return new Set()

    return new Set(this.callerIndex.callersOf(file).map(site => site.caller))
  }

  relativePathFor(uri: string): string | null {
    if (!uri.startsWith(FILE_SCHEME)) return null

    try {
      const path = relative(this.root, fileURLToPath(uri))

      return path.startsWith("..") ? null : path
    } catch {
      return null
    }
  }

  private updatePartial(uri: string, source?: string): boolean {
    const file = this.partialFileFor(uri)

    if (!this.partialIndex || !file) return false

    const declaration = (source === undefined) ? declarationFromFile(this.backend, this.root, file) : declarationFromSource(this.backend, file, source)
    if (!declaration) return false

    return this.partialIndex.update(declaration) !== null
  }

  private updateCallSites(uri: string, source?: string): boolean {
    const file = this.templateFileFor(uri)

    if (!file) return false

    if (source === undefined) {
      this.sources.delete(file)
    } else {
      this.sources.set(file, source)
    }

    return this.recollectCallSites(file, source)
  }

  private recollectCallSites(file: string, source?: string): boolean {
    if (!this.callerIndex) return false

    const contents = source ?? this.sources.get(file) ?? this.read(join(this.root, file))
    if (contents === null) return false

    const collected = this.callSitesIn(file, contents)
    if (!collected) return false

    const added = !this.callerIndex.isTemplate(file)
    const callsChanged = this.callerIndex.replaceRenderCallsFrom(file, collected.sites, collected.unresolved)
    const documentRootChanged = collected.isDocumentRoot ? this.callerIndex.addDocumentRoot(file) : this.callerIndex.removeDocumentRoot(file)
    const rootsChanged = this.callerIndex.setRoots(file, collected.roots)
    const yieldsChanged = this.callerIndex.setLayoutYields(file, collected.yields)
    const layoutsChanged = added && this.assignLayouts()

    return callsChanged || documentRootChanged || rootsChanged || yieldsChanged || layoutsChanged
  }

  private assignLayouts(): boolean {
    if (!this.callerIndex || !this.partialIndex || !this.resolveLayouts) return false

    return this.callerIndex.assignLayouts(layoutsByFile(this.callerIndex.templates, this.partialIndex))
  }

  private removePartial(uri: string): boolean {
    const file = this.partialFileFor(uri)

    if (!this.partialIndex || !file) {
      return false
    }

    return this.partialIndex.remove(file) !== null
  }

  private removeCallSites(uri: string): boolean {
    const file = this.templateFileFor(uri)

    if (file) this.sources.delete(file)

    if (!this.callerIndex || !file) {
      return false
    }

    const rootsRemoved = this.callerIndex.removeRoots(file)
    const stoppedCalling = this.callerIndex.replaceCallsFrom(file, new Map())

    const callsRemoved = this.callerIndex.removeCallsTo(file)

    this.callerIndex.setLayoutYields(file, [])

    return this.assignLayouts() || callsRemoved || stoppedCalling || rootsRemoved
  }

  private callSitesIn(file: string, source: string): { sites: Map<string, PartialCallSite[]>, unresolved: number, yields: YieldSite[], isDocumentRoot: boolean, roots: TemplateRoots } | null {
    if (!this.partialIndex) return null

    const sites = new Map<string, PartialCallSite[]>()

    try {
      const collected = collectCallSites(this.backend, this.partialIndex, file, source, sites)

      return { sites, unresolved: collected.unresolved, yields: collected.yields, isDocumentRoot: collected.isDocumentRoot, roots: collected.roots }
    } catch {
      return null
    }
  }

  private read(path: string): string | null {
    try {
      return readFileSync(path, "utf-8")
    } catch {
      return null
    }
  }

  private partialFileFor(uri: string): string | null {
    return isPartialPath(uri) ? this.relativePathFor(uri) : null
  }

  private templateFileFor(uri: string): string | null {
    return isTemplatePath(uri) ? this.relativePathFor(uri) : null
  }

  private messageFor(error: unknown): string {
    return error instanceof Error ? error.message : String(error)
  }
}
