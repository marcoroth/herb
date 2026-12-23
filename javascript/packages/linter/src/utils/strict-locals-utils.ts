import { Visitor } from "@herb-tools/core"

import { isPrismNodeType, isRubyKeyword, isRubyParameterNode } from "@herb-tools/core"

import type { DocumentNode, ERBStrictLocalsNode, HerbBackend, PrismNode, PrismNodes, RubyParameterNode, SourceOffsets } from "@herb-tools/core"

export function extractRubyCommentContent(content: string): string | null {
  const match = content.match(/^\s*#\s*(.*)$/)

  return match ? match[1].trim() : null
}

export function looksLikeLocalsDeclaration(content: string): boolean {
  return /^locals?\b/.test(content) && /[(:)]/.test(content)
}

export const LOCAL_ASSIGNS = "local_assigns"

const LOCAL_VARIABLE_NAME = /^(?:_|(?![\p{Lu}\p{Lt}])\p{L})[\p{L}\p{M}\p{N}_]*$/u
const NUMBERED_PARAMETER_NAME = /^_[1-9]$/

const KEYWORD_KIND = "keyword"
const KEYWORD_REST_KIND = "keyword_rest"

const VALUE_LOOKUPS = ["[]", "fetch", "dig"]
const PRESENCE_LOOKUPS = ["key?", "has_key?", "include?", "member?"]

export interface LocalAssignsLookup {
  name: string
  method: string
  presence: boolean
  extraArguments: boolean
  startOffset: number
  length: number
}

export class StrictLocalsDeclarationCollector extends Visitor {
  hasDeclaration = false
  hasKeywordRest = false
  keywordRestName: string | null = null

  readonly locals = new Map<string, RubyParameterNode>()

  visitERBStrictLocalsNode(node: ERBStrictLocalsNode): void {
    this.hasDeclaration = true

    for (const local of node.locals) {
      if (!isRubyParameterNode(local)) continue

      if (local.kind === KEYWORD_REST_KIND) {
        this.hasKeywordRest = true
        this.keywordRestName = local.name?.value ?? null
        continue
      }

      if (local.kind !== KEYWORD_KIND) continue

      const name = local.name?.value

      if (name) this.locals.set(name, local)
    }
  }
}

export function strictLocalsDeclarationOf(document: DocumentNode): StrictLocalsDeclarationCollector {
  const collector = new StrictLocalsDeclarationCollector()

  collector.visit(document)

  return collector
}

export interface StrictLocalsDefault {
  local: string
  program: PrismNode
  startOffset: number
}

const PARAMETERS_PREFIX = "def _("
const PARAMETERS_SUFFIX = "\n); end"

class StrictLocalsDefaultCollector extends Visitor {
  readonly defaults: StrictLocalsDefault[] = []

  constructor(private readonly herb: HerbBackend, private readonly source: string, private readonly offsets: SourceOffsets) {
    super()
  }

  visitERBStrictLocalsNode(node: ERBStrictLocalsNode): void {
    const parameters = node.locals.filter(isRubyParameterNode)
    const start = parameters[0]?.location?.start
    const end = parameters[parameters.length - 1]?.location?.end

    if (!start || !end) return

    const startIndex = this.offsets.stringIndexFromCharacterPosition(start)
    const endIndex = this.offsets.stringIndexFromCharacterPosition(end)

    if (startIndex === null || endIndex === null) return

    const program = this.parseRuby(`${PARAMETERS_PREFIX}${this.source.slice(startIndex, endIndex)}${PARAMETERS_SUFFIX}`)
    const definition = program?.statements?.body?.[0]

    if (!isPrismNodeType(definition, "DefNode")) return

    const startOffset = this.offsets.byteOffsetFromStringIndex(startIndex) - PARAMETERS_PREFIX.length

    for (const keyword of definition.parameters?.keywords ?? []) {
      if (!isPrismNodeType(keyword, "OptionalKeywordParameterNode")) continue

      this.defaults.push({ local: keyword.name, program: keyword.value, startOffset })
    }
  }

  private parseRuby(source: string): PrismNode | null {
    try {
      return this.herb.parseRuby(source).value
    } catch {
      return null
    }
  }
}

export function strictLocalsDefaultsOf(document: DocumentNode, herb: HerbBackend, offsets: SourceOffsets): StrictLocalsDefault[] {
  const source = document.source

  if (!source) return []

  const collector = new StrictLocalsDefaultCollector(herb, source, offsets)

  collector.visit(document)

  return collector.defaults
}

export function localVariableName(name: string | null): string | null {
  if (!name || !LOCAL_VARIABLE_NAME.test(name) || NUMBERED_PARAMETER_NAME.test(name)) return null
  if (isRubyKeyword(name)) return null

  return name
}

export function isLocalAssignsRead(node: PrismNodes.Node | null): node is PrismNodes.CallNode {
  if (!isPrismNodeType(node, "CallNode")) return false
  if (node.receiver !== null) return false
  if (node.arguments_ !== null) return false

  return node.name === LOCAL_ASSIGNS
}

export function localAssignsLookupFor(node: PrismNodes.CallNode): LocalAssignsLookup | null {
  const presence = PRESENCE_LOOKUPS.includes(node.name)

  if (!presence && !VALUE_LOOKUPS.includes(node.name)) return null
  if (!isLocalAssignsRead(node.receiver)) return null

  const argumentNodes = node.arguments_?.arguments_ ?? []
  const [first, ...rest] = argumentNodes

  if (!isPrismNodeType(first, "SymbolNode")) return null
  if (rest.length > 0 && node.name !== "fetch") return null
  if (rest.length > 1) return null

  const name = first.unescaped?.value

  if (!name) return null

  return {
    name,
    method: node.name,
    presence,
    extraArguments: rest.length > 0,
    startOffset: node.location.startOffset,
    length: node.location.length,
  }
}

export function isRedundantLocalAssignsLookup(lookup: LocalAssignsLookup, declaration: StrictLocalsDeclarationCollector): boolean {
  const local = declaration.locals.get(lookup.name)

  if (!local) return !declaration.hasKeywordRest

  return local.required
}
