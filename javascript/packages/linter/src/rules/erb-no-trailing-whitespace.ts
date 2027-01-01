import { Location, Position, SourceOffsets, Visitor, isPositionEqual } from "@herb-tools/core"
import { ParserRule, Mutable, BaseAutofixContext } from "../types.js"

import { isHTMLOpenTagNode, isHTMLTextNode, isLiteralNode, isWhitespaceNode, getTagLocalName } from "@herb-tools/core"
import { findNodeAtPosition } from "../utils/rule-utils.js"

import type { UnboundLintOffense, LintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { HTMLElementNode, HTMLTextNode, LiteralNode, WhitespaceNode, ParseResult, DocumentNode, ERBNode } from "@herb-tools/core"

const WHITESPACE_CHARACTERS = new Set([" ", "\t", "\r", "\v", "\f", "\u00A0"])

const LINE_BREAK = /(\r(?!\n)|\n)/

function trailingWhitespaceStart(value: string): number {
  let start = value.length

  while (start > 0 && WHITESPACE_CHARACTERS.has(value[start - 1])) start--

  return start
}

function trimLine(line: string, breakBefore: string | undefined, breakAfter: string | undefined): string {
  const trimmed = line.slice(0, trailingWhitespaceStart(line))
  const joinsLineBreaks = trimmed === "" && line !== "" && breakBefore === "\r" && breakAfter === "\n"

  return joinsLineBreaks ? "\r" : trimmed
}

function isOnlyWhitespace(value: string): boolean {
  return value.length > 0 && trailingWhitespaceStart(value) === 0
}

interface SkipZone {
  startLine: number
  startColumn: number
  endLine: number
  endColumn: number
}

type TrailingWhitespaceNode = Mutable<HTMLTextNode> | Mutable<LiteralNode> | Mutable<WhitespaceNode>

interface ERBNoTrailingWhitespaceAutofixContext extends BaseAutofixContext {
  node: TrailingWhitespaceNode
}

class SkipZoneCollector extends Visitor {
  skipZones: SkipZone[] = []

  SKIP_TAGS = new Set(["pre", "textarea", "script", "style"])

  visitHTMLElementNode(node: HTMLElementNode): void {
    if (isHTMLOpenTagNode(node.open_tag)) {
      const tagName = getTagLocalName(node.open_tag)

      if (tagName && this.SKIP_TAGS.has(tagName)) {
        this.skipZones.push({
          startLine: node.location.start.line,
          startColumn: node.location.start.column,
          endLine: node.location.end.line,
          endColumn: node.location.end.column
        })

        return
      }
    }

    super.visitHTMLElementNode(node)
  }

  visitERBNode(node: ERBNode) {
    if (!node.tag_opening) return
    if (!node.tag_closing) return

    this.skipZones.push({
      startLine: node.tag_opening.location.start.line,
      startColumn: node.tag_opening.location.start.column,
      endLine: node.tag_closing.location.end.line,
      endColumn: node.tag_closing.location.end.column
    })
  }
}

export class ERBNoTrailingWhitespaceRule extends ParserRule<ERBNoTrailingWhitespaceAutofixContext> {
  static autocorrectable = true
  static ruleName = "erb-no-trailing-whitespace"
  static introducedIn = this.version("0.9.0")
  static defaultEnabledIn = this.version("0.9.0")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: {
        cli: "error",
        editor: "info",
      },
    }
  }

  check(result: ParseResult, _context?: Partial<LintContext>): UnboundLintOffense<ERBNoTrailingWhitespaceAutofixContext>[] {
    const offenses: UnboundLintOffense<ERBNoTrailingWhitespaceAutofixContext>[] = []
    const candidates = this.findTrailingWhitespaceCandidates(result.source)

    if (candidates.length === 0) return offenses

    const skipZones = this.collectSkipZones(result.value)

    for (const candidate of candidates) {
      if (!this.isInSkipZone(candidate, skipZones)) {
        const { line, column } = candidate.start
        const node = findNodeAtPosition(result.value, line, column, (n) => isHTMLTextNode(n) || isLiteralNode(n) || isWhitespaceNode(n)) as HTMLTextNode | LiteralNode | WhitespaceNode | null

        offenses.push(this.createOffense("Extra whitespace detected at end of line.", candidate, node ? { node } : undefined))
      }
    }

    return offenses
  }

  private findTrailingWhitespaceCandidates(source: string): Location[] {
    const offsets = SourceOffsets.for(source)
    const candidates: Location[] = []

    const segments = source.split(LINE_BREAK)

    let lineStart = 0

    for (let index = 0; index < segments.length; index += 2) {
      const line = segments[index]
      const lineBreak = segments[index + 1]

      if (trimLine(line, segments[index - 1], lineBreak) !== line) {
        candidates.push(new Location(
          offsets.characterPositionFromStringIndex(lineStart + trailingWhitespaceStart(line)),
          offsets.characterPositionFromStringIndex(lineStart + line.length),
        ))
      }

      lineStart += line.length + (lineBreak ?? "").length
    }

    return candidates
  }

  private collectSkipZones(root: DocumentNode): SkipZone[] {
    const collector = new SkipZoneCollector()

    collector.visit(root)

    return collector.skipZones
  }

  private isInSkipZone(candidate: Location, skipZones: SkipZone[]): boolean {
    const { line, column } = candidate.start

    for (const zone of skipZones) {
      if (line < zone.startLine || line > zone.endLine) continue
      if (line === zone.endLine && column >= zone.endColumn) continue
      if (line === zone.startLine && column < zone.startColumn) continue

      return true
    }

    return false
  }

  autofix(offense: LintOffense<ERBNoTrailingWhitespaceAutofixContext>, result: ParseResult, _context?: Partial<LintContext>): ParseResult | null {
    if (!offense.autofixContext) return null

    const { node } = offense.autofixContext

    if (node.type === "AST_WHITESPACE_NODE") {
      return this.autofixWhitespaceNode(offense, node, result)
    }

    if (node.type === "AST_HTML_TEXT_NODE" || node.type === "AST_LITERAL_NODE") {
      const { segments, breakBefore, breakAfter } = this.trimLinesBeforeLineBreaks(node.content, node, result)

      if (this.isOffenseAtEndOfContent(offense, node)) {
        const last = segments.length - 1
        const lastLine = segments[last]
        const isIndentation = isOnlyWhitespace(lastLine)

        if (!isIndentation || this.isNodeAtEndOfDocument(node, result) || (last === 0 && node.location.start.column !== 0)) {
          segments[last] = trimLine(lastLine, last === 0 ? breakBefore : segments[last - 1], breakAfter)
        }
      }

      node.content = segments.join("")
    }

    return result
  }

  private autofixWhitespaceNode(offense: LintOffense<ERBNoTrailingWhitespaceAutofixContext>, node: Mutable<WhitespaceNode>, result: ParseResult): ParseResult | null {
    if (!node.value) return null

    const originalValue = node.value.value
    const { segments, breakBefore, breakAfter } = this.trimLinesBeforeLineBreaks(originalValue, node, result)

    if (this.isOffenseAtEndOfContent(offense, node)) {
      const last = segments.length - 1

      segments[last] = trimLine(segments[last], last === 0 ? breakBefore : segments[last - 1], breakAfter)
    }

    const fixedValue = segments.join("")

    if (fixedValue === originalValue) return null

    node.value.value = fixedValue

    return result
  }

  private trimLinesBeforeLineBreaks(content: string, node: TrailingWhitespaceNode, result: ParseResult): { segments: string[], breakBefore: string | undefined, breakAfter: string | undefined } {
    const offsets = SourceOffsets.for(result.source)
    const start = offsets.stringIndexFromCharacterPosition(Position.from(node.location.start))
    const end = offsets.stringIndexFromCharacterPosition(Position.from(node.location.end))
    const breakBefore = start ? result.source[start - 1] : undefined
    const breakAfter = end === null ? undefined : result.source[end]
    const segments = content.split(LINE_BREAK)

    for (let index = 0; index < segments.length - 1; index += 2) {
      segments[index] = trimLine(segments[index], index === 0 ? breakBefore : segments[index - 1], segments[index + 1])
    }

    return { segments, breakBefore, breakAfter }
  }

  private isOffenseAtEndOfContent(offense: LintOffense<ERBNoTrailingWhitespaceAutofixContext>, node: TrailingWhitespaceNode): boolean {
    return isPositionEqual(offense.location.end, node.location.end)
  }

  private isNodeAtEndOfDocument(node: Mutable<HTMLTextNode> | Mutable<LiteralNode>, result: ParseResult): boolean {
    return isPositionEqual(node.location.end, result.value.location.end)
  }
}
