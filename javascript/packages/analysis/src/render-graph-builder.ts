import picomatch from "picomatch"

import { glob } from "tinyglobby"
import { join } from "node:path"
import { readFileSync } from "node:fs"

import { getTagLocalName, isERBBlockNode, isERBCaseNode, isERBIfNode, isERBNode, isERBOutputNode, isERBRenderNode, isERBUnlessNode, isHTMLConditionalElementNode, isHTMLConditionalOpenTagNode, isHTMLElementNode, isHTMLOpenTagNode, isHTMLTextNode, isPrismNodeType, isRubyRenderLocalNode } from "@herb-tools/core"
import { isDetachedBlock } from "./detached-blocks"
import { layoutCandidatesForRoots, templateNameForRoots, isPartialPath, compareForCaller, formatCompatible, LAYOUTS_DIRECTORY } from "./partial-resolution"
import { renderArgument, renderPartialExpression } from "./render-expression"
import { staticAncestorAttributes } from "./ancestor-attributes"

import { RenderGraph } from "./render-graph"

import type { PartialIndex } from "./partial-index"
import type { ERBRenderNode, ERBYieldNode, HerbBackend, Node } from "@herb-tools/core"
import type { CallSiteLocation, PartialCallSite, Placement, SerializedRenderGraph, StaticAttributeMap, TemplateRoots, YieldSite } from "./render-graph-utils"

import { NO_ROOTS, layoutCallSite } from "./render-graph-utils"
import { TEMPLATE_GLOB_PATTERN } from "./partial-resolution"

const RENDER_MARKER = "render"
const YIELD_MARKER = "yield"
const YIELD_KEYWORD = "yield"
const PARSER_OPTIONS = { render_nodes: true, prism_nodes: true, action_view_helpers: true } as const
const NOTHING_COLLECTED: CollectedCallSites = { unresolved: 0, isDocumentRoot: false, yields: [], roots: NO_ROOTS }

export interface RenderGraphOptions {
  include?: string[]
  exclude?: string[]
  resolveLayouts?: boolean
}

export interface CollectedCallSites {
  unresolved: number
  isDocumentRoot: boolean
  yields: YieldSite[]
  roots: TemplateRoots
}

interface RenderSite {
  node: ERBRenderNode
  placement: Placement
}

interface ScannedTemplate {
  sites: RenderSite[]
  yields: YieldSite[]
  isDocumentRoot: boolean
  roots: TemplateRoots
}

function templatePatterns(viewRoot: string, include: string[]): string[] {
  const base = viewRoot === "." ? `**/${TEMPLATE_GLOB_PATTERN}` : `${viewRoot}/**/${TEMPLATE_GLOB_PATTERN}`

  return [base, ...include]
}

function templatesIn(projectPath: string, viewRoot: string, include: string[]): Promise<string[]> {
  return glob(templatePatterns(viewRoot, include), { cwd: projectPath, onlyFiles: true, dot: false, absolute: false })
}

function isBareYield(node: Node): boolean {
  if (node.type !== "AST_ERB_YIELD_NODE") return false

  return (node as ERBYieldNode).content?.value.trim() === YIELD_KEYWORD
}

function callSiteLocation(node: Node): CallSiteLocation | undefined {
  const start = node.location?.start

  if (!start) return undefined

  return { line: start.line, column: start.column }
}

function hasBlockContents(node: ERBRenderNode): boolean {
  return node.body.length > 0 || !!node.rescue_clause || !!node.else_clause || !!node.ensure_clause
}

function isUnknownWrapper(node: Node): boolean {
  if (isHTMLConditionalElementNode(node)) return true
  if (isHTMLElementNode(node)) return getTagLocalName(node) === null
  if (isERBRenderNode(node)) return hasBlockContents(node)

  return isERBBlockNode(node) && isERBOutputNode(node)
}

function opensDynamicTag(node: Node, next: Node | null | undefined): boolean {
  return isHTMLTextNode(node) && node.content.endsWith("<") && !!next && isERBNode(next) && isERBOutputNode(next)
}

function scanTemplate(node: Node): ScannedTemplate {
  const sites: RenderSite[] = []
  const yields: YieldSite[] = []
  const tags: string[] = []
  const conditionalTags: string[] = []
  const renders: string[] = []

  let isDocumentRoot = false
  let conditionalDepth = 0
  let rootsResolved = true
  let stack: { tagName: string, attributes: StaticAttributeMap }[] = []
  let opaqueAt: number | undefined = undefined
  let detached = false

  const isAtRoot = () => stack.length === 0 && !detached

  const markOpaque = () => {
    if (isAtRoot()) rootsResolved = false

    opaqueAt = stack.length
  }

  const placement = (): Placement => {
    const attributes = stack.map(ancestor => ancestor.attributes)

    return {
      ancestors: stack.map(ancestor => ancestor.tagName),
      ancestorAttributes: attributes.some(attribute => Object.keys(attribute).length > 0) ? attributes : undefined,
      ...(opaqueAt === undefined ? {} : { opaqueAt }),
      ...(detached ? { detached } : {}),
    }
  }

  const walkChildren = (current: Node) => {
    const children = current.childNodes()
    const ownOpenTag = isHTMLElementNode(current) ? current.open_tag : null

    children.forEach((child, index) => {
      if (!child) return

      const isStrayOpenTag = isHTMLOpenTagNode(child) && child !== ownOpenTag

      if (isStrayOpenTag || opensDynamicTag(child, children[index + 1])) markOpaque()

      walk(child)
    })
  }

  const withinDetachedBlock = (walkContents: () => void) => {
    const outer = { stack, opaqueAt, detached }

    stack = []
    opaqueAt = undefined
    detached = true

    walkContents()

    stack = outer.stack
    opaqueAt = outer.opaqueAt
    detached = outer.detached
  }

  const walk = (current: Node) => {
    if (isERBBlockNode(current) && isDetachedBlock(current)) {
      withinDetachedBlock(() => walkChildren(current))
    } else if (isERBRenderNode(current) && !isERBOutputNode(current)) {
      withinDetachedBlock(() => walkNode(current))
    } else {
      walkNode(current)
    }
  }

  const walkNode = (current: Node) => {
    const element = isHTMLElementNode(current) ? current : null
    const tagName = element ? getTagLocalName(element) : null
    const conditional = isERBIfNode(current) || isERBUnlessNode(current) || isERBCaseNode(current)

    if (conditional) conditionalDepth += 1

    if (isAtRoot() && opaqueAt === undefined) {
      if (tagName) {
        (conditionalDepth > 0 ? conditionalTags : tags).push(tagName)
      } else if (isERBRenderNode(current)) {
        const rendered = partialNameRenderedBy(current as ERBRenderNode)

        if (rendered) {
          renders.push(rendered)
        } else {
          rootsResolved = false
        }
      }
    }

    if (tagName === "html" && !detached) {
      isDocumentRoot = true
    }

    if (isERBRenderNode(current)) {
      sites.push({ node: current, placement: placement() })
    }

    if (isBareYield(current)) {
      yields.push({ placement: placement(), location: callSiteLocation(current) })
    }

    const outerOpaqueAt = opaqueAt
    const isUnknown = isUnknownWrapper(current)

    if (isUnknown) markOpaque()
    if (tagName) stack.push({ tagName, attributes: staticAncestorAttributes(element!) })

    walkChildren(current)

    if (tagName) stack.pop()
    if (isUnknown || element || isHTMLConditionalOpenTagNode(current)) opaqueAt = outerOpaqueAt

    if (conditional) conditionalDepth -= 1
  }

  walk(node)

  return { sites, yields, isDocumentRoot, roots: { tags, conditionalTags, renders, resolved: rootsResolved } }
}

function localsPassedBy(node: ERBRenderNode): string[] {
  const locals: string[] = []

  for (const local of node.keywords?.locals ?? []) {
    if (!isRubyRenderLocalNode(local)) continue

    const name = local.name?.value

    if (name) {
      locals.push(name)
    }
  }

  return locals
}

function objectLocalPassedBy(node: ERBRenderNode, name: string): string | null {
  const keywords = node.keywords

  if (!keywords?.object && !keywords?.collection) return null

  if (!keywords.as_name) return name.split("/").pop() ?? null

  const alias = renderArgument(node.prismNode, "as")

  if (!isPrismNodeType(alias, "SymbolNode") && !isPrismNodeType(alias, "StringNode")) return null

  return alias.unescaped?.value ?? null
}

function partialNameRenderedBy(node: ERBRenderNode): string | null {
  const call = node.prismNode
  if (!call) return null

  const expression = renderPartialExpression(call)
  if (!expression) return null

  if (!isPrismNodeType(expression.node, "StringNode")) return null

  return expression.node.unescaped?.value ?? null
}

export function collectCallSites(herb: HerbBackend, partials: PartialIndex, file: string, source: string, callSites: Map<string, PartialCallSite[]>): CollectedCallSites {
  const rendersNothing = !source.includes(RENDER_MARKER) && !source.includes(YIELD_MARKER)

  if (rendersNothing && !isPartialPath(file)) return NOTHING_COLLECTED

  let unresolved = 0

  const { sites, yields, isDocumentRoot, roots } = scanTemplate(herb.parse(source, PARSER_OPTIONS).value)

  for (const { node, placement } of sites) {
    const name = partialNameRenderedBy(node)

    if (name === null) {
      unresolved++

      continue
    }

    const declaration = partials.lookup(name, file)

    if (!declaration) {
      unresolved++

      continue
    }

    const existing = callSites.get(declaration.file) ?? []
    const objectLocal = objectLocalPassedBy(node, name)

    existing.push({ caller: file, locals: localsPassedBy(node), ...(objectLocal ? { objectLocal } : {}), ...placement, via: "render", location: callSiteLocation(node) })
    callSites.set(declaration.file, existing)
  }

  const rootRenders: string[] = []
  let rootsResolved = roots.resolved

  for (const name of roots.renders) {
    const target = partials.lookup(name, file)

    if (target) {
      rootRenders.push(target.file)
    } else {
      rootsResolved = false
    }
  }

  return { unresolved, isDocumentRoot, yields, roots: { ...roots, renders: rootRenders, resolved: rootsResolved } }
}

function isLayoutFile(file: string, viewRoots: string[]): boolean {
  return templateNameForRoots(file, viewRoots)?.startsWith(`${LAYOUTS_DIRECTORY}/`) ?? false
}

function layoutFor(file: string, layouts: Map<string, string[]>, viewRoots: string[]): string | null {
  for (const candidate of layoutCandidatesForRoots(file, viewRoots)) {
    const available = (layouts.get(candidate) ?? []).filter(layout => formatCompatible(layout, file))
    const [layout] = available.sort((left, right) => compareForCaller(left, right, file, viewRoots))

    if (layout && layout !== file) return layout
  }

  return null
}

function layoutsByFile(files: string[], viewRoots: string[]): Map<string, string> {
  const layouts = new Map<string, string[]>()
  const assigned = new Map<string, string>()

  for (const file of files) {
    const name = templateNameForRoots(file, viewRoots)

    if (name === null || !isLayoutFile(file, viewRoots)) continue

    layouts.set(name, [...(layouts.get(name) ?? []), file])
  }

  for (const file of files) {
    const layout = layoutFor(file, layouts, viewRoots)

    if (layout) assigned.set(file, layout)
  }

  return assigned
}

function searchRootsFor(partials: PartialIndex): string[] {
  return partials.viewRoots.length > 0 ? partials.viewRoots : ["."]
}

export function filesUsingLayout(layout: string, files: string[], partials: PartialIndex): string[] {
  const viewRoots = searchRootsFor(partials)

  if (!isLayoutFile(layout, viewRoots)) return []

  return [...layoutsByFile(files, viewRoots)].filter(([, assigned]) => assigned === layout).map(([file]) => file)
}

function addLayoutCallSites(files: string[], layoutYields: Map<string, YieldSite[]>, viewRoots: string[], callSites: Map<string, PartialCallSite[]>): void {
  for (const [file, layout] of layoutsByFile(files, viewRoots)) {
    const yields = layoutYields.get(layout) ?? []

    if (yields.length === 0) continue

    callSites.set(file, [...(callSites.get(file) ?? []), ...yields.map(site => layoutCallSite(layout, site))])
  }
}

export async function buildRenderGraph(herb: HerbBackend, projectPath: string, partials: PartialIndex, options: RenderGraphOptions = {}): Promise<RenderGraph> {
  const searchRoots = searchRootsFor(partials)
  const discovered = await Promise.all(searchRoots.map(root => templatesIn(projectPath, root, options.include ?? [])))
  const files = [...new Set(discovered.flat())]
  const excluded = options.exclude?.length ? picomatch(options.exclude) : null
  const callSites = new Map<string, PartialCallSite[]>()
  const documentRoots = new Set<string>()
  const roots = new Map<string, TemplateRoots>()
  const layoutYields = new Map<string, YieldSite[]>()
  const scanned: string[] = []

  const unresolvedRenders = new Map<string, number>()
  const skippedFiles = new Set<string>()

  for (const file of files.sort()) {
    if (excluded?.(file)) {
      skippedFiles.add(file)

      continue
    }

    let source: string

    try {
      source = readFileSync(join(projectPath, file), "utf-8")
    } catch {
      continue
    }

    try {
      const collected = collectCallSites(herb, partials, file, source, callSites)

      if (collected.unresolved > 0) {
        unresolvedRenders.set(file, collected.unresolved)
      }

      scanned.push(file)

      if (collected.isDocumentRoot) {
        documentRoots.add(file)
      }

      roots.set(file, collected.roots)

      if (collected.yields.length > 0) {
        layoutYields.set(file, collected.yields)
      }
    } catch {
      continue
    }
  }

  if (options.resolveLayouts !== false) {
    addLayoutCallSites(scanned, layoutYields, searchRoots, callSites)
  }

  return new RenderGraph(callSites, roots, documentRoots, unresolvedRenders, skippedFiles)
}

export function renderGraphFrom(data: SerializedRenderGraph | undefined): RenderGraph | undefined {
  return data ? RenderGraph.from(data) : undefined
}
