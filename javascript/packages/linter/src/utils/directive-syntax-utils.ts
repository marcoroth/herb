import type { BaseAutofixContext, Mutable } from "../types.js"
import type { ERBCommentNode, HerbDirectiveNode, HerbStateDirectiveNode } from "@herb-tools/core"

export const NON_CANONICAL_DIRECTIVE_ERROR = "HERB_NON_CANONICAL_DIRECTIVE_ERROR"

const CANONICAL_TAG_OPENING = "<%#"
const CANONICAL_TAG_CLOSING = "%>"

export type DirectiveNode = ERBCommentNode | HerbDirectiveNode | HerbStateDirectiveNode

export interface DirectiveSyntaxAutofixContext extends BaseAutofixContext {
  node: Mutable<DirectiveNode>
  expected: string
}

export function directiveContentOf(expected: string): string | null {
  if (!expected.startsWith(CANONICAL_TAG_OPENING)) return null
  if (!expected.endsWith(CANONICAL_TAG_CLOSING)) return null

  return expected.slice(CANONICAL_TAG_OPENING.length, expected.length - CANONICAL_TAG_CLOSING.length)
}

export function applyCanonicalDirective(node: Mutable<DirectiveNode>, expected: string): boolean {
  if (!node.tag_opening) return false
  if (!node.content) return false
  if (!node.tag_closing) return false

  const content = directiveContentOf(expected)

  if (content === null) return false

  const unchanged =
    node.tag_opening.value === CANONICAL_TAG_OPENING &&
    node.content.value === content &&
    node.tag_closing.value === CANONICAL_TAG_CLOSING

  if (unchanged) return false

  node.tag_opening.value = CANONICAL_TAG_OPENING
  node.content.value = content
  node.tag_closing.value = CANONICAL_TAG_CLOSING

  return true
}
