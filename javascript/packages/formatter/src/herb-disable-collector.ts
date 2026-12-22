import { IdentityPrinter } from "@herb-tools/printer"
import { Visitor, Node, Token, ERBCommentNode, ERBContentNode, HTMLAttributeNode, HTMLOpenTagNode, HTMLElementNode, WhitespaceNode, isNode, isPureWhitespaceNode } from "@herb-tools/core"
import { isAsciiWhitespaceNode, isHerbDisableComment } from "./format-helpers.js"
import { getPreservedBodyTags, hasMultilinePreservedBody } from "./format-ignore.js"

export interface CollectedHerbDisable {
  node: ERBContentNode | ERBCommentNode
  anchor: Node | Token | null
  parentNode: Node
  commentText: string
  shouldStayOnOpeningTag: boolean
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
    const collected: CollectedHerbDisable[] = []

    for (let index = array.length - 1; index >= 0; index--) {
      const child = array[index]

      if (!isHerbDisableComment(child)) continue

      const precedesPreservedBody = this.precedesMultilinePreservedBody(array, index)
      const anchor = this.findAnchor(array, index, parentNode)
      const openTag = isNode(parentNode, HTMLElementNode) && anchor === parentNode.open_tag ? parentNode.open_tag : null
      const anchorsOpeningTag = openTag !== null
      const openingTagHasAttributes = isNode(openTag, HTMLOpenTagNode) && openTag.children.some(child => isNode(child, HTMLAttributeNode))
      const shouldStayOnOpeningTag = precedesPreservedBody && anchorsOpeningTag && openingTagHasAttributes

      if (precedesPreservedBody && !shouldStayOnOpeningTag) continue

      collected.push({
        node: child,
        anchor,
        parentNode,
        commentText: IdentityPrinter.print(child).trim(),
        shouldStayOnOpeningTag,
      })

      array.splice(index, 1)
    }

    this.collected.push(...collected.reverse())
  }

  /**
   * A multi-line preserved body ends its output line on a later source line, so a comment before it on the same
   * line stays in place instead of moving to the end of the output line.
   */
  private precedesMultilinePreservedBody(array: Node[], herbDisableIndex: number): boolean {
    const line = array[herbDisableIndex].location.start.line
    const finder = new MultilinePreservedBodyFinder(line)

    for (const sibling of array.slice(herbDisableIndex + 1)) {
      if (sibling.location.start.line !== line) break

      finder.visit(sibling)

      if (finder.found) return true
    }

    return false
  }

  /**
   * Find the node a lifted comment is placed after. Text made only of non-ASCII whitespace, such as a non-breaking space,
   * is the anchor only when no other node or opening tag ends on the comment's line, so the comment keeps the line it suppresses.
   */
  private findAnchor(array: Node[], herbDisableIndex: number, parentNode: Node): Node | Token | null {
    const herbDisableNode = array[herbDisableIndex]
    let whitespaceAnchor: Node | null = null

    for (let index = herbDisableIndex - 1; index >= 0; index--) {
      const sibling = array[index]

      if (isAsciiWhitespaceNode(sibling) || isNode(sibling, WhitespaceNode)) continue
      if (isHerbDisableComment(sibling)) continue

      if (isPureWhitespaceNode(sibling)) {
        whitespaceAnchor ??= sibling
        continue
      }

      if (sibling.location.end.line === herbDisableNode.location.start.line) {
        return sibling
      }

      if (whitespaceAnchor) return whitespaceAnchor

      if (isNode(parentNode, HTMLElementNode)) {
        return sibling
      }

      break
    }

    // Anchored on the tag name rather than the open tag: once the attributes wrap,
    // the open tag ends on a later line than `<tag <%# herb:disable ... %>`.
    if (isNode(parentNode, HTMLOpenTagNode)) {
      return parentNode.tag_name ?? parentNode
    }

    if (isNode(parentNode, HTMLElementNode)) {
      const openTag = parentNode.open_tag

      if (openTag && openTag.location.end.line === herbDisableNode.location.start.line) {
        return openTag
      }
    }

    if (whitespaceAnchor) return whitespaceAnchor

    return null
  }
}

class MultilinePreservedBodyFinder extends Visitor {
  found = false

  constructor(private line: number) {
    super()
  }

  visitHTMLElementNode(node: HTMLElementNode): void {
    if (node.location.start.line !== this.line) return

    if (hasMultilinePreservedBody(node)) {
      this.found = true
      return
    }

    super.visitHTMLElementNode(node)
  }
}
