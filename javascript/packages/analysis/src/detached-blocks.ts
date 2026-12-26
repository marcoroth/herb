import { PrismVisitor, isERBOutputNode, isPrismNodeType } from "@herb-tools/core"

import type { ERBBlockNode, PrismNode } from "@herb-tools/core"

const DETACHED_BLOCK_HELPERS = ["content_for", "javascript_tag", "provide"]
const DETACHED_SILENT_BLOCK_HELPERS = [...DETACHED_BLOCK_HELPERS, "capture"]

class OpenBlockVisitor extends PrismVisitor {
  readonly owners: PrismNode[] = []

  private readonly from: number
  private readonly to: number

  constructor(from: number, to: number) {
    super()

    this.from = from
    this.to = to
  }

  visitCallNode(node: PrismNode): void {
    if (isPrismNodeType(node.block, "BlockNode") && this.isLeftOpen(node.block)) {
      this.owners.push(node)
    }

    this.visitChildNodes(node)
  }

  private isLeftOpen(block: PrismNode): boolean {
    const { startOffset, length } = block.location

    return startOffset >= this.from && startOffset < this.to && startOffset + length > this.to
  }
}

function openBlockOwners(node: ERBBlockNode): PrismNode[] {
  const range = node.content?.range
  const prismNode = node.prismNode

  if (!range || !prismNode) return []

  const visitor = new OpenBlockVisitor(range.from, range.to)
  visitor.visit(prismNode)

  return visitor.owners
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

  const owners = openBlockOwners(node)
  if (owners.length === 0) return true

  return owners.some(owner => !owner.receiver && helpers.includes(owner.name))
}
