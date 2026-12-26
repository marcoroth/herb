import { isERBOutputNode } from "@herb-tools/core"

import type { ERBBlockNode } from "@herb-tools/core"

const DETACHED_BLOCK_HELPERS = new Set(["content_for", "javascript_tag", "provide"])
const CAPTURE_HELPER = "capture"
const HELPER_CALL_PATTERN = /^(?:@{0,2}[a-z_]\w*\s*(?:\|\|)?=\s*)?([a-z_]\w*)(?=[\s({]|$)(?!\s*(?:[-+*/|&]*=|\|\||&&|![=~]|[-+*/%|&^<>=?]+\s))/

/**
 * Whether the contents of a block render somewhere other than where the block
 * is written, such as `content_for` or an assigned `capture`. The markup around
 * the block says nothing about where its contents end up.
 */
export function isDetachedBlock(node: ERBBlockNode): boolean {
  const helper = (node.content?.value ?? "").trim().match(HELPER_CALL_PATTERN)?.[1]

  if (!helper) return false
  if (helper === CAPTURE_HELPER) return !isERBOutputNode(node)

  return DETACHED_BLOCK_HELPERS.has(helper)
}
