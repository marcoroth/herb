import { Range } from "vscode-languageserver-types"
import { Visitor, getHTMLAttribute, getHTMLElement, getTagLocalName, isLiteralNode } from "@herb-tools/core"

import { isPositionInRange, lspPosition, nodeToRange } from "./range_utils"

import type { Position } from "vscode-languageserver-types"
import type { HTMLAttributeInfo, HTMLAttributeNode, HTMLCloseTagNode, HTMLElementInfo, HTMLElementNode, HTMLOpenTagNode, Node } from "@herb-tools/core"

export interface LocatedHTMLAttribute {
  tagName: string
  attribute: HTMLAttributeInfo
  nameRange: Range
  valueRange: Range | null
}

export interface LocatedHTMLElement {
  element: HTMLElementInfo
  nameRange: Range
}

const FOREIGN_CONTENT_ELEMENTS = new Set(["svg", "math"])

class HTMLAttributeLocator extends Visitor {
  found: LocatedHTMLAttribute | null = null

  private readonly position: Position
  private tagName: string | null = null

  constructor(position: Position) {
    super()
    this.position = position
  }

  visitHTMLElementNode(node: HTMLElementNode): void {
    if (FOREIGN_CONTENT_ELEMENTS.has(getTagLocalName(node) ?? "")) return

    super.visitHTMLElementNode(node)
  }

  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    if (!isPositionInRange(this.position, nodeToRange(node))) return

    this.tagName = node.tag_name?.value.toLowerCase() ?? null
    this.visitChildNodes(node)
  }

  visitHTMLAttributeNode(node: HTMLAttributeNode): void {
    if (!this.tagName || !node.name) return
    if (!isPositionInRange(this.position, nodeToRange(node))) return
    if (!node.name.children.every(isLiteralNode)) return

    const name = node.name.children.map(child => child.content).join("")
    const attribute = getHTMLAttribute(this.tagName, name)

    if (!attribute) return

    this.found = {
      tagName: this.tagName,
      attribute,
      nameRange: nodeToRange(node.name),
      valueRange: this.staticValueRange(node),
    }
  }

  private staticValueRange({ value }: HTMLAttributeNode): Range | null {
    if (!value?.open_quote || !value.close_quote) return null
    if (!value.children.every(isLiteralNode)) return null

    return Range.create(
      lspPosition(value.open_quote.location.end),
      lspPosition(value.close_quote.location.start),
    )
  }
}

class HTMLTagNameLocator extends Visitor {
  found: LocatedHTMLElement | null = null

  private readonly position: Position

  constructor(position: Position) {
    super()
    this.position = position
  }

  visitHTMLElementNode(node: HTMLElementNode): void {
    if (!FOREIGN_CONTENT_ELEMENTS.has(getTagLocalName(node) ?? "")) return super.visitHTMLElementNode(node)

    if (node.open_tag) this.visit(node.open_tag)
    if (node.close_tag) this.visit(node.close_tag)
  }

  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    this.locate(node)
  }

  visitHTMLCloseTagNode(node: HTMLCloseTagNode): void {
    this.locate(node)
  }

  private locate({ tag_name }: HTMLOpenTagNode | HTMLCloseTagNode): void {
    if (!tag_name) return

    const nameRange = Range.create(lspPosition(tag_name.location.start), lspPosition(tag_name.location.end))
    if (!isPositionInRange(this.position, nameRange)) return

    const element = getHTMLElement(tag_name.value)
    if (element) this.found = { element, nameRange }
  }
}

export function locateHTMLElement(root: Node, position: Position): LocatedHTMLElement | null {
  const locator = new HTMLTagNameLocator(position)
  locator.visit(root)

  return locator.found
}

export function locateHTMLAttribute(root: Node, position: Position): LocatedHTMLAttribute | null {
  const locator = new HTMLAttributeLocator(position)
  locator.visit(root)

  return locator.found
}
