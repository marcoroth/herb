import { PrismVisitor, isERBOutputNode, isPrismNodeType } from "@herb-tools/core"

import type { ERBBlockNode, PrismNode } from "@herb-tools/core"

const DETACHED_BLOCK_HELPERS = ["content_for", "javascript_tag", "provide"]
const DETACHED_SILENT_BLOCK_HELPERS = [...DETACHED_BLOCK_HELPERS, "capture"]

class OpenBlockVisitor extends PrismVisitor {
  readonly calls: PrismNode[] = []

  private readonly from: number
  private readonly to: number

  constructor(from: number, to: number) {
    super()

    this.from = from
    this.to = to
  }

  visitCallNode(node: PrismNode): void {
    if (isPrismNodeType(node.block, "BlockNode") && this.isLeftOpen(node.block)) {
      this.calls.push(node)
    }

    this.visitChildNodes(node)
  }

  private isLeftOpen(block: PrismNode): boolean {
    const { startOffset, length } = block.location

    return startOffset >= this.from && startOffset < this.to && startOffset + length > this.to
  }
}

function openedBlockCalls(node: ERBBlockNode): PrismNode[] {
  const range = node.content?.range
  const prismNode = node.prismNode

  if (!range || !prismNode) return []

  const visitor = new OpenBlockVisitor(range.from, range.to)
  visitor.visit(prismNode)

  return visitor.calls
}

/**
 * The call that an ERB block tag opens a block for, as in `capture` for `<% body = capture do %>`. The
 * Prism node of the tag covers everything up to the closing tag, so an assignment before the call or Ruby
 * after `end`, such as `end.html_safe` or `end || fallback`, makes the outer node a different one. The call
 * is found by its block, which is still open where the tag ends.
 */
export function openedBlockCall(node: ERBBlockNode): PrismNode | null {
  return openedBlockCalls(node).at(-1) ?? null
}

/**
 * Whether the contents of a block render somewhere other than where the block
 * is written, such as `content_for` or an assigned `capture`. The markup around
 * the block says nothing about where its contents end up.
 *
 * The calls that own the blocks a tag leaves open are read from the Prism node,
 * so the template has to be parsed with `prism_nodes`. A block that mentions one
 * of the helpers counts as detached when no such call can be found.
 */
export function isDetachedBlock(node: ERBBlockNode): boolean {
  const words: string[] = node.content?.value.match(/\w+/g) ?? []
  const helpers = isERBOutputNode(node) ? DETACHED_BLOCK_HELPERS : DETACHED_SILENT_BLOCK_HELPERS

  if (!helpers.some(helper => words.includes(helper))) return false

  const calls = openedBlockCalls(node)
  if (calls.length === 0) return true

  return calls.some(call => !call.receiver && helpers.includes(call.name))
}
