import { isERBContentNode, isPrismNodeType, stringIndexFromByteOffset, substringFromByteOffset } from "@herb-tools/core"
import { ignoresBlockValue, openedBlockCall, unwrapModifierStatement } from "./prism-rule-utils.js"

import type { ERBBlockNode, ERBContentNode, Token } from "@herb-tools/core"

const BLANK_BEFORE_TAG = /(^|\n)[ \t]*$/
const BLANK_LINE_AFTER_TAG = /^[ \t]*\r?\n/

/**
 * The ERB tag holding the last expression of a block, when the called method can use that value.
 */
export function blockValueTag(node: ERBBlockNode): ERBContentNode | null {
  if (node.else_clause) return null
  if (ignoresBlockValue(openedBlockCall(node))) return null

  const tag = node.body.filter(isERBContentNode).at(-1)
  const nextTag = node.rescue_clause ?? node.ensure_clause ?? node.end_node

  if (!tag?.source || !tag.tag_opening || !tag.tag_closing || !nextTag?.tag_opening || !nextTag.tag_closing) return null
  if (rendersTextBetween(tag.source, tag.tag_opening, tag.tag_closing, nextTag.tag_opening, nextTag.tag_closing)) return null

  return hasSingleStatement(tag) ? tag : null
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

  const { startOffset, length } = statement.location

  return call.location.startOffset !== startOffset || call.location.length !== length
}

/**
 * Whether the Ruby in an ERB tag is one statement. `prismNode` only holds the first statement of a tag,
 * so a literal in `<% "unused"; value %>` isn't the last expression.
 */
function hasSingleStatement(node: ERBContentNode): boolean {
  if (!node.prismNode || !node.source || !node.tag_closing) return false

  const { startOffset, length } = node.prismNode.location
  const end = startOffset + length
  const rest = substringFromByteOffset(node.source, end, node.tag_closing.range.from - end)

  return /^[\s;]*$/.test(rest.replace(/#.*/g, ""))
}

/**
 * Whether anything between two silent ERB tags ends up in the output buffer. The whitespace around a
 * silent tag is only trimmed when the tag is alone on its line.
 */
function rendersTextBetween(source: string, opening: Token, closing: Token, nextOpening: Token, nextClosing: Token): boolean {
  const before = source.slice(0, stringIndexFromByteOffset(source, opening.range.from))
  const between = source.slice(stringIndexFromByteOffset(source, closing.range.to), stringIndexFromByteOffset(source, nextOpening.range.from))
  const after = source.slice(stringIndexFromByteOffset(source, nextClosing.range.to))

  if (between === "") return false
  if (!BLANK_LINE_AFTER_TAG.test(between)) return true
  if (!BLANK_BEFORE_TAG.test(before)) return true

  const indentation = between.replace(BLANK_LINE_AFTER_TAG, "")

  if (indentation === "") return false
  if (!/^[ \t]+$/.test(indentation)) return true

  return !BLANK_LINE_AFTER_TAG.test(after)
}
