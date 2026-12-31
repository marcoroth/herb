import { Range } from "vscode-languageserver-types"
import { Visitor, getHTMLAttribute, getHTMLElement, getTagLocalName, isHTMLAttributeNode, isLiteralNode, isPositionEqual } from "@herb-tools/core"

import { documentPosition, documentRange, isPositionInRange } from "./range_utils"

import type { Position } from "vscode-languageserver-types"
import type { TextDocument } from "vscode-languageserver-textdocument"
import type { ERBNode, ERBOpenTagNode, HTMLAttributeInfo, HTMLAttributeNode, HTMLCloseTagNode, HTMLElementInfo, HTMLElementNode, HTMLOpenTagNode, Node, WhitespaceNode } from "@herb-tools/core"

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

export interface HelperAttributeKey {
  tagName: string
  name: string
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

function writtenAttributeNames(openTag: HTMLOpenTagNode | ERBOpenTagNode, current?: HTMLAttributeNode): Set<string> {
  const names = openTag.children
    .filter(isHTMLAttributeNode)
    .filter(attribute => attribute !== current)
    .map(attribute => staticAttributeName(attribute)?.toLowerCase())
    .filter(name => name !== undefined)

  return new Set(names)
}

class HTMLAttributeLocator extends Visitor {
  found: LocatedHTMLAttribute | null = null

  private readonly document: TextDocument
  private readonly position: Position
  private tagName: string | null = null

  constructor(document: TextDocument, position: Position) {
    super()
    this.document = document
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
    if (!isPositionInRange(this.position, documentRange(this.document, node.location))) return

    this.tagName = node.tag_name?.value.toLowerCase() ?? null
    this.visitChildNodes(node)
  }

  visitHTMLAttributeNode(node: HTMLAttributeNode): void {
    if (!this.tagName || !node.name) return
    if (!isPositionInRange(this.position, documentRange(this.document, node.location))) return
    if (!isWrittenAttribute(node)) return

    const name = staticAttributeName(node)
    if (!name) return

    const attribute = getHTMLAttribute(this.tagName, name)

    if (!attribute) return

    this.found = {
      tagName: this.tagName,
      attribute,
      nameRange: documentRange(this.document, node.name.location),
      valueRange: this.staticValueRange(node),
    }
  }

  private staticValueRange({ value }: HTMLAttributeNode): Range | null {
    if (!value?.open_quote || !value.close_quote) return null
    if (!value.children.every(isLiteralNode)) return null

    return Range.create(
      documentPosition(this.document, value.open_quote.location.end),
      documentPosition(this.document, value.close_quote.location.start),
    )
  }
}

class AttributeNamePositionLocator extends Visitor {
  found: AttributeNamePosition | null = null

  private readonly document: TextDocument
  private readonly position: Position
  private openTag: HTMLOpenTagNode | null = null

  constructor(document: TextDocument, position: Position) {
    super()
    this.document = document
    this.position = position
  }

  visitHTMLElementNode(node: HTMLElementNode): void {
    if (FOREIGN_CONTENT_ELEMENTS.has(getTagLocalName(node) ?? "")) return

    super.visitHTMLElementNode(node)
  }

  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    if (!isPositionInRange(this.position, documentRange(this.document, node.location))) return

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

    this.locate(documentRange(this.document, node.name.location), node.equals !== null, node)
  }

  private isAfterStartOf(node: Node): boolean {
    return isPositionInRange(this.position, documentRange(this.document, node.location)) && !this.isAtStartOf(node)
  }

  private isAtStartOf(node: Node): boolean {
    const { line, character } = documentRange(this.document, node.location).start

    return this.position.line === line && this.position.character === character
  }

  private locate(range: Range, hasValue: boolean, current?: HTMLAttributeNode): void {
    const tagName = this.openTag?.tag_name?.value.toLowerCase()
    if (!this.openTag || !tagName) return

    this.found = { tagName, range, hasValue, writtenNames: writtenAttributeNames(this.openTag, current) }
  }
}

class HelperAttributeKeyLocator extends Visitor {
  found: HelperAttributeKey | null = null

  private readonly names: Set<string>
  private openTag: HTMLOpenTagNode | ERBOpenTagNode | null = null

  constructor(names: string[]) {
    super()
    this.names = new Set(names)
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
    this.openTag = node
    this.visitChildNodes(node)
    this.openTag = null
  }

  visitHTMLAttributeNode(node: HTMLAttributeNode): void {
    const tagName = this.openTag?.tag_name?.value.toLowerCase()
    if (!this.openTag || !tagName || !isWrittenAttribute(node)) return

    const name = staticAttributeName(node)
    if (!name || !this.names.has(name)) return

    this.found = { tagName, name, writtenNames: writtenAttributeNames(this.openTag, node) }
  }
}

class ERBTagLocator extends Visitor {
  found = false

  private readonly document: TextDocument
  private readonly position: Position

  constructor(document: TextDocument, position: Position) {
    super()
    this.document = document
    this.position = position
  }

  visitERBNode({ content }: ERBNode): void {
    if (content && isPositionInRange(this.position, documentRange(this.document, content.location))) this.found = true
  }
}

class HTMLTagNameLocator extends Visitor {
  found: LocatedHTMLElement | null = null

  private readonly document: TextDocument
  private readonly position: Position

  constructor(document: TextDocument, position: Position) {
    super()
    this.document = document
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

    const nameRange = documentRange(this.document, tag_name.location)
    if (!isPositionInRange(this.position, nameRange)) return

    const element = getHTMLElement(tag_name.value)
    if (element) this.found = { element, nameRange }
  }
}

export function locateHTMLElement(root: Node, document: TextDocument, position: Position): LocatedHTMLElement | null {
  const locator = new HTMLTagNameLocator(document, position)
  locator.visit(root)

  return locator.found
}

export function locateHTMLAttribute(root: Node, document: TextDocument, position: Position): LocatedHTMLAttribute | null {
  const locator = new HTMLAttributeLocator(document, position)
  locator.visit(root)

  return locator.found
}

export function locateAttributeNamePosition(root: Node, document: TextDocument, position: Position): AttributeNamePosition | null {
  const locator = new AttributeNamePositionLocator(document, position)
  locator.visit(root)

  return locator.found
}

/**
 * Finds the attribute that an Action View helper renders for one of the given names.
 */
export function locateHelperAttributeKey(root: Node, names: string[]): HelperAttributeKey | null {
  const locator = new HelperAttributeKeyLocator(names)
  locator.visit(root)

  return locator.found
}

export function isInsideERBTag(root: Node, document: TextDocument, position: Position): boolean {
  const locator = new ERBTagLocator(document, position)
  locator.visit(root)

  return locator.found
}
