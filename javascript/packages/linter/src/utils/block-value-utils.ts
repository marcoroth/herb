import { PrismVisitor, isERBCommentNode, isERBContentNode, isERBEscapedNode, isERBOutputNode, isPrismNodeType, stringIndexFromByteOffset } from "@herb-tools/core"
import { ignoresBlockValue, openedBlockCall, unwrapModifierStatement } from "./prism-rule-utils.js"

import type { DocumentNode, ERBBlockNode, ERBContentNode, Node, PrismNode, PrismNodes, Token } from "@herb-tools/core"

const BLANK_LINE_AFTER_TAG = /^[ \t]*\r?\n/
const TRAILING_INDENTATION = /[ \t]*$/

interface TagTokens {
  tag_opening: Token | null
  tag_closing: Token | null
}

/**
 * The expressions in a template that a block returns, when the called method can use that value. A block that
 * ends in a conditional returns the last expression of the branch that ran, so every branch has one.
 *
 * This only looks at the Ruby. Text rendered after the expression makes the block return the output buffer
 * instead, see `tagsEndingBlock`.
 */
export class BlockValues {
  static collect(document: DocumentNode): BlockValues {
    const collector = new BlockValueCollector()
    if (document.prismNode) collector.visit(document.prismNode)

    return new BlockValues(collector.locations)
  }

  private constructor(private readonly locations: Set<string>) {}

  has(node: PrismNode): boolean {
    return this.locations.has(locationKey(node))
  }
}

/**
 * The silent ERB tags at the end of a block that nothing is rendered after.
 */
export function tagsEndingBlock(node: ERBBlockNode): ERBContentNode[] {
  const tags: ERBContentNode[] = []
  const source = node.source

  let nextTag: TagTokens | null = node.rescue_clause ?? node.ensure_clause ?? node.end_node
  if (!source) return tags

  for (const child of [...node.body].reverse()) {
    if (!isSilentTag(child)) continue
    if (!nextTag || rendersTextBetween(source, child, nextTag)) break

    if (isERBContentNode(child)) tags.push(child)
    nextTag = child
  }

  return tags
}

/**
 * Whether the Ruby around a block call uses what the call returns, as in `rows = items.map do |item|` or
 * `end.to_h`. The result of a call that is the whole statement, as in `card do |card|` or `show? && card do |card|`,
 * is only output or discarded.
 */
export function usesBlockCallResult(node: ERBBlockNode): boolean {
  if (!node.prismNode) return false

  const call = openedBlockCall(node)
  if (!call) return true

  let statement = unwrapModifierStatement(node.prismNode)

  while (isPrismNodeType(statement, "AndNode") || isPrismNodeType(statement, "OrNode")) {
    statement = statement.right
  }

  return locationKey(call) !== locationKey(statement)
}

class BlockValueCollector extends PrismVisitor {
  readonly locations = new Set<string>()
  private readonly ignoredBlocks = new Set<PrismNode>()

  visitCallNode(node: PrismNodes.CallNode): void {
    if (node.block && ignoresBlockValue(node)) this.ignoredBlocks.add(node.block)

    this.visitChildNodes(node)
  }

  visitBlockNode(node: PrismNodes.BlockNode): void {
    if (!this.ignoredBlocks.has(node)) this.addValuesOf(node.body)

    this.visitChildNodes(node)
  }

  visitLambdaNode(node: PrismNodes.LambdaNode): void {
    this.addValuesOf(node.body)

    this.visitChildNodes(node)
  }

  private addValuesOf(node: PrismNode | null | undefined): void {
    if (!node) return

    if (isPrismNodeType(node, "StatementsNode")) {
      this.addValuesOf(node.body.at(-1))
    } else if (isPrismNodeType(node, "ParenthesesNode")) {
      this.addValuesOf(node.body)
    } else if (isPrismNodeType(node, "BeginNode")) {
      this.addValuesOf(node.elseClause ?? node.statements)
      this.addValuesOf(node.rescueClause)
    } else if (isPrismNodeType(node, "IfNode") || isPrismNodeType(node, "RescueNode")) {
      this.addValuesOf(node.statements)
      this.addValuesOf(node.subsequent)
    } else if (isPrismNodeType(node, "UnlessNode")) {
      this.addValuesOf(node.statements)
      this.addValuesOf(node.elseClause)
    } else if (isPrismNodeType(node, "CaseNode") || isPrismNodeType(node, "CaseMatchNode")) {
      node.conditions.forEach((condition: PrismNode) => this.addValuesOf(condition))

      this.addValuesOf(node.elseClause)
    } else if (isPrismNodeType(node, "WhenNode") || isPrismNodeType(node, "InNode") || isPrismNodeType(node, "ElseNode")) {
      this.addValuesOf(node.statements)
    } else if (isPrismNodeType(node, "AndNode")) {
      this.addValuesOf(node.right)
    } else if (isPrismNodeType(node, "OrNode")) {
      this.addValuesOf(node.left)
      this.addValuesOf(node.right)
    } else if (isPrismNodeType(node, "RescueModifierNode")) {
      this.addValuesOf(node.expression)
      this.addValuesOf(node.rescueExpression)
    } else if (!isPrismNodeType(node, "WhileNode") && !isPrismNodeType(node, "UntilNode")) {
      this.locations.add(locationKey(node))
    }
  }
}

function locationKey(node: PrismNode): string {
  return `${node.location.startOffset}:${node.location.length}`
}

function isSilentTag(node: Node): node is ERBContentNode {
  if (isERBCommentNode(node)) return true

  return isERBContentNode(node) && !isERBOutputNode(node) && !isERBEscapedNode(node)
}

/**
 * Whether anything between two silent ERB tags ends up in the output buffer. The whitespace around a
 * silent tag is only trimmed when the tag is alone on its line.
 */
function rendersTextBetween(source: string, tag: TagTokens, nextTag: TagTokens): boolean {
  if (!tag.tag_closing || !nextTag.tag_opening) return true

  let between = source.slice(
    stringIndexFromByteOffset(source, tag.tag_closing.range.to),
    stringIndexFromByteOffset(source, nextTag.tag_opening.range.from),
  )

  if (isAloneOnLine(source, tag)) between = between.replace(BLANK_LINE_AFTER_TAG, "")
  if (isAloneOnLine(source, nextTag)) between = between.replace(TRAILING_INDENTATION, "")

  return between !== ""
}

function isAloneOnLine(source: string, tag: TagTokens): boolean {
  if (!tag.tag_opening || !tag.tag_closing) return false

  let index = stringIndexFromByteOffset(source, tag.tag_opening.range.from) - 1
  while (source[index] === " " || source[index] === "\t") index--

  if (index >= 0 && source[index] !== "\n") return false

  return BLANK_LINE_AFTER_TAG.test(source.slice(stringIndexFromByteOffset(source, tag.tag_closing.range.to)))
}
