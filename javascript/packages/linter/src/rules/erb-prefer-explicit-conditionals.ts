import { ParserRule, BaseAutofixContext } from "../types.js"
import { BaseRuleVisitor, locationFromContentRange, locationFromPrismLocation } from "../utils/rule-utils.js"
import { IdentityPrinter } from "@herb-tools/printer"

import { findParentArray, isERBContentNode, isERBIfNode, isHTMLTextNode, isLiteralNode, isPositionEqual, PrismVisitor, SourceOffsets } from "@herb-tools/core"

import type { Mutable } from "@herb-tools/rewriter"
import type { ERBContentNode, ERBIfNode, ERBUnlessNode, Location, Node, ParseResult, ParserOptions, PrismLocation, PrismNodes } from "@herb-tools/core"
import type { FullRuleConfig, LintContext, LintOffense, UnboundLintOffense } from "../types.js"

interface PreferExplicitConditionalsAutofixContext extends BaseAutofixContext {
  node: Mutable<ERBIfNode> | Mutable<ERBUnlessNode>
  replacement: ERBIfNode | ERBUnlessNode
}

function isSynthesizedConditional(node: ERBIfNode | ERBUnlessNode): boolean {
  const opening = node.tag_opening

  if (!opening) return false

  const { start, end } = opening.location

  return isPositionEqual(start, end)
}

function isInlineConditional(node: ERBIfNode | ERBUnlessNode): boolean {
  if (!isSynthesizedConditional(node)) return false
  if (isERBIfNode(node) && node.subsequent !== null) return false

  return true
}

function isAutofixable(node: ERBIfNode | ERBUnlessNode): boolean {
  if (node.statements.length > 1) return false

  const [body] = node.statements

  if (body === undefined) return true

  return isERBContentNode(body) || isLiteralNode(body) || isHTMLTextNode(body)
}

class ConditionalKeywordCollector extends PrismVisitor {
  public readonly keywords: PrismLocation[] = []

  visitIfNode(node: PrismNodes.IfNode): void {
    this.collect(node.ifKeywordLoc)
    this.visitChildNodes(node)
  }

  visitUnlessNode(node: PrismNodes.UnlessNode): void {
    this.collect(node.unlessKeywordLoc)
    this.visitChildNodes(node)
  }

  private collect(keyword: PrismLocation | null): void {
    if (keyword) this.keywords.push(keyword)
  }
}

class PreferExplicitConditionalsVisitor extends BaseRuleVisitor<PreferExplicitConditionalsAutofixContext> {
  constructor(ruleName: string, private readonly keywords: PrismLocation[], private readonly source: string | null, context?: Partial<LintContext>) {
    super(ruleName, context)
  }

  visitERBIfNode(node: ERBIfNode): void {
    this.checkInlineConditional(node, "if")

    this.visitChildNodes(node)
  }

  visitERBUnlessNode(node: ERBUnlessNode): void {
    this.checkInlineConditional(node, "unless")

    this.visitChildNodes(node)
  }

  private checkInlineConditional(node: ERBIfNode | ERBUnlessNode, keyword: string): void {
    if (!isInlineConditional(node)) return

    const suggestion = IdentityPrinter.print(node).replace(/\s*\n\s*/g, " ")

    const autofixContext = isAutofixable(node)
      ? { node: node as Mutable<ERBIfNode | ERBUnlessNode>, nodeType: "AST_ERB_CONTENT_NODE", replacement: node }
      : undefined

    this.addOffense(
      `Prefer an explicit \`<% ${keyword} %>\` block over an inline \`${keyword}\` condition. Use \`${suggestion}\` instead.`,
      this.keywordLocation(node),
      autofixContext,
    )
  }

  private keywordLocation(node: ERBIfNode | ERBUnlessNode): Location {
    if (!this.source) return node.location

    const offsets = SourceOffsets.for(this.source)

    const start = offsets.stringIndexFromCharacterPosition(node.location.start)
    const end = offsets.stringIndexFromCharacterPosition(node.location.end)

    if (start === null || end === null) return node.location

    const startOffset = offsets.byteOffsetFromStringIndex(start)
    const endOffset = offsets.byteOffsetFromStringIndex(end)
    const keyword = this.keywords.find(location => location.startOffset >= startOffset && location.startOffset < endOffset)

    if (!keyword) return node.location

    const location = locationFromPrismLocation(this.source, keyword)
    if (location.start.line === node.location.start.line) return location

    const [opening] = this.source.slice(start, end).match(/^<%[=-]*/) ?? []

    return opening ? locationFromContentRange(node.location.start, opening, 0, opening.length) : node.location
  }
}

export class ERBPreferExplicitConditionalsRule extends ParserRule<PreferExplicitConditionalsAutofixContext> {
  static ruleName = "erb-prefer-explicit-conditionals"
  static introducedIn = this.version("0.11.0")
  static autocorrectable = true

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: false,
      severity: "error"
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      transform_conditionals: true,
      prism_program: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense<PreferExplicitConditionalsAutofixContext>[] {
    const { source, prismNode } = result.value
    const collector = new ConditionalKeywordCollector()

    if (prismNode) collector.visit(prismNode)

    const visitor = new PreferExplicitConditionalsVisitor(this.ruleName, collector.keywords, source, context)

    visitor.visit(result.value)

    return visitor.offenses
  }

  autofix(offense: LintOffense<PreferExplicitConditionalsAutofixContext>, result: ParseResult): ParseResult | null {
    if (!offense.autofixContext) return null

    const { node, replacement } = offense.autofixContext
    const original = node as unknown as ERBContentNode

    if (!isERBContentNode(original)) return null
    if (original.tag_closing?.value !== "%>") return null

    const parentInfo = findParentArray(result.value, original)

    if (!parentInfo) return null

    parentInfo.array.splice(parentInfo.index, 1, replacement as unknown as Node)

    return result
  }
}
