import { Range } from "vscode-languageserver-types"
import { Visitor, getHTMLAttribute, getHTMLElement, getTagLocalName, isHTMLAttributeNode, isLiteralNode, isPositionEqual } from "@herb-tools/core"

import { isPositionInRange, lspPosition, nodeToRange } from "./range_utils"

import type { Position } from "vscode-languageserver-types"
import type { ERBOpenTagNode, HTMLAttributeInfo, HTMLAttributeNode, HTMLCloseTagNode, HTMLElementInfo, HTMLElementNode, HTMLOpenTagNode, Node, WhitespaceNode } from "@herb-tools/core"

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

export interface AttributeNamePosition {
  tagName: string
  range: Range
  hasValue: boolean
  writtenNames: Set<string>
}

const FOREIGN_CONTENT_ELEMENTS = new Set(["svg", "math"])

function staticAttributeName({ name }: HTMLAttributeNode): string | null {
  if (!name || !name.children.every(isLiteralNode)) return null

  return name.children.map(child => child.content).join("")
}

/**
 * Attributes that Action View helpers derive from a positional argument have no name in the template.
 */
function isWrittenAttribute({ name, value }: HTMLAttributeNode): boolean {
  if (!name) return false

  return !value || !isPositionEqual(name.location.start, value.location.start)
}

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
    this.visitOpenTag(node)
  }

  visitERBOpenTagNode(node: ERBOpenTagNode): void {
    this.visitOpenTag(node)
  }

  private visitOpenTag(node: HTMLOpenTagNode | ERBOpenTagNode): void {
    if (!isPositionInRange(this.position, nodeToRange(node))) return

    this.tagName = node.tag_name?.value.toLowerCase() ?? null
    this.visitChildNodes(node)
  }

  visitHTMLAttributeNode(node: HTMLAttributeNode): void {
    if (!this.tagName || !node.name) return
    if (!isPositionInRange(this.position, nodeToRange(node))) return
    if (!isWrittenAttribute(node)) return

    const name = staticAttributeName(node)
    if (!name) return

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

class AttributeNamePositionLocator extends Visitor {
  found: AttributeNamePosition | null = null

  private readonly position: Position
  private openTag: HTMLOpenTagNode | null = null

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

    this.openTag = node
    this.visitChildNodes(node)
    this.openTag = null
  }

  visitWhitespaceNode(node: WhitespaceNode): void {
    if (!this.isAfterStartOf(node)) return

    this.locate(Range.create(this.position, this.position), false)
  }

  visitHTMLAttributeNode(node: HTMLAttributeNode): void {
    if (!node.name) return

    if (this.isAtStartOf(node)) {
      this.found = null
      return
    }

    if (!this.isAfterStartOf(node.name)) return
    if (staticAttributeName(node) === null) return

    this.locate(nodeToRange(node.name), node.equals !== null, node)
  }

  private isAfterStartOf(node: Node): boolean {
    return isPositionInRange(this.position, nodeToRange(node)) && !this.isAtStartOf(node)
  }

  private isAtStartOf(node: Node): boolean {
    const { line, character } = nodeToRange(node).start

    return this.position.line === line && this.position.character === character
  }

  private locate(range: Range, hasValue: boolean, current?: HTMLAttributeNode): void {
    const tagName = this.openTag?.tag_name?.value.toLowerCase()
    if (!this.openTag || !tagName) return

    const written = this.openTag.children
      .filter(isHTMLAttributeNode)
      .filter(attribute => attribute !== current)
      .map(attribute => staticAttributeName(attribute)?.toLowerCase())
      .filter(name => name !== undefined)

    this.found = { tagName, range, hasValue, writtenNames: new Set(written) }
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

export function locateAttributeNamePosition(root: Node, position: Position): AttributeNamePosition | null {
  const locator = new AttributeNamePositionLocator(position)
  locator.visit(root)

  return locator.found
}
