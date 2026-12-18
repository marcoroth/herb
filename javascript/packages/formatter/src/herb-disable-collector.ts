import { IdentityPrinter } from "@herb-tools/printer"
import { Visitor, Node, ERBCommentNode, ERBContentNode, HTMLAttributeNode, HTMLOpenTagNode, HTMLElementNode, WhitespaceNode, isNode, isPureWhitespaceNode } from "@herb-tools/core"
import { isHerbDisableComment } from "./format-helpers.js"
import { getPreservedBodyTags, hasMultilinePreservedBody } from "./format-ignore.js"

export interface CollectedHerbDisable {
  node: ERBContentNode | ERBCommentNode
  anchor: Node | null
  parentNode: Node
  commentText: string
  shouldStayOnOpeningTag: boolean
  preservedSibling: HTMLElementNode | null
}

/**
 * HerbDisableCollector walks the AST before formatting, collects all
 * herb:disable comment nodes, finds their anchor nodes (the preceding
 * sibling on the same source line), and removes them from the AST.
 *
 * After formatting, the collected comments are spliced back onto the
 * correct output lines based on where their anchors ended up.
 */
export class HerbDisableCollector extends Visitor {
  readonly collected: CollectedHerbDisable[] = []

  visitHTMLElementNode(node: HTMLElementNode): void {
    if (getPreservedBodyTags(node)) {
      if (node.open_tag && !hasMultilinePreservedBody(node)) this.visit(node.open_tag)
      if (node.close_tag) this.visit(node.close_tag)
      return
    }

    super.visitHTMLElementNode(node)
  }

  visitChildNodes(node: Node): void {
    this.processArraysOnNode(node)
    super.visitChildNodes(node)
  }

  private processArraysOnNode(node: Node): void {
    for (const value of Object.values(node)) {
      if (!Array.isArray(value)) continue

      this.processArray(value, node)
    }
  }

  private processArray(array: Node[], parentNode: Node): void {
    for (let index = array.length - 1; index >= 0; index--) {
      const child = array[index]

      if (!isHerbDisableComment(child)) continue

      const preservedBody = this.findFollowingMultilinePreservedBody(array, index)
      const precedesPreservedBody = preservedBody !== null
      const anchor = this.findAnchor(array, index, parentNode)
      const anchorsOpeningTag = isNode(parentNode, HTMLElementNode) && anchor === parentNode.open_tag
      const openingTagHasAttributes = isNode(anchor, HTMLOpenTagNode) && anchor.children.some(child => isNode(child, HTMLAttributeNode))
      const shouldStayOnOpeningTag = precedesPreservedBody && anchorsOpeningTag && openingTagHasAttributes

      if (precedesPreservedBody && !shouldStayOnOpeningTag) continue

      this.collected.push({
        node: child,
        anchor,
        parentNode,
        commentText: IdentityPrinter.print(child).trim(),
        shouldStayOnOpeningTag,
        preservedSibling: preservedBody && array.includes(preservedBody) ? preservedBody : null,
      })

      array.splice(index, 1)
    }
  }

  /**
   * A multi-line preserved body ends its output line on a later source line, so a comment before it on the same
   * line stays in place instead of moving to the end of the output line.
   */
  private findFollowingMultilinePreservedBody(array: Node[], herbDisableIndex: number): HTMLElementNode | null {
    const line = array[herbDisableIndex].location.start.line
    const finder = new MultilinePreservedBodyFinder(line)

    for (const sibling of array.slice(herbDisableIndex + 1)) {
      if (sibling.location.start.line !== line) break

      finder.visit(sibling)

      if (finder.found) return finder.found
    }

    return null
  }

  private findAnchor(array: Node[], herbDisableIndex: number, parentNode: Node): Node | null {
    const herbDisableNode = array[herbDisableIndex]

    for (let index = herbDisableIndex - 1; index >= 0; index--) {
      const sibling = array[index]

      if (isPureWhitespaceNode(sibling) || isNode(sibling, WhitespaceNode)) continue
      if (isHerbDisableComment(sibling)) continue

      if (sibling.location.end.line === herbDisableNode.location.start.line) {
        return sibling
      }

      if (isNode(parentNode, HTMLElementNode)) {
        return sibling
      }

      break
    }

    if (isNode(parentNode, HTMLOpenTagNode)) {
      return parentNode
    }

    if (isNode(parentNode, HTMLElementNode)) {
      const openTag = parentNode.open_tag

      if (openTag && openTag.location.end.line === herbDisableNode.location.start.line) {
        return openTag
      }
    }

    return null
  }
}

class MultilinePreservedBodyFinder extends Visitor {
  found: HTMLElementNode | null = null

  constructor(private line: number) {
    super()
  }

  visitHTMLElementNode(node: HTMLElementNode): void {
    if (node.location.start.line !== this.line) return

    if (hasMultilinePreservedBody(node)) {
      this.found = node
      return
    }

    super.visitHTMLElementNode(node)
  }
}
