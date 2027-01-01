import { Range } from "vscode-languageserver-types"
import { PrismVisitor, SourceOffsets, Visitor, isLiteralNode, isPrismNodeType } from "@herb-tools/core"

import { hashKeyName, writtenKeyLocation } from "./ruby_hash_keys"
import { documentPosition, documentRange, isPositionInRange } from "./range_utils"

import type { HTMLAttributeNode, Node, PrismLocation, PrismNode, PrismNodes } from "@herb-tools/core"
import type { Position } from "vscode-languageserver-types"
import type { TextDocument } from "vscode-languageserver-textdocument"

export interface HerbAttributeValue {
  name: string
  start: Position
}

export interface HerbHashKey {
  range: Range
  hasValue: boolean
}

const DATA_KEY = "data"

class HTMLValueLocator extends Visitor {
  found: HerbAttributeValue | null = null

  private readonly document: TextDocument
  private readonly position: Position

  constructor(document: TextDocument, position: Position) {
    super()
    this.document = document
    this.position = position
  }

  visitHTMLAttributeNode(node: HTMLAttributeNode): void {
    if (!isPositionInRange(this.position, documentRange(this.document, node.location))) return

    const { name, value } = node
    if (!name?.children.every(isLiteralNode)) return
    if (value?.open_quote?.value !== `"`) return

    const start = documentPosition(this.document, value.open_quote.location.end)
    const end = documentPosition(this.document, value.close_quote?.location.start ?? value.location.end)
    if (!isPositionInRange(this.position, Range.create(start, end))) return

    this.found = { name: name.children.map(child => child.content).join(""), start }
  }
}

class RubyHashLocator extends PrismVisitor {
  value: HerbAttributeValue | null = null
  key: HerbHashKey | null = null

  private readonly document: TextDocument
  private readonly offsets: SourceOffsets
  private readonly offset: number
  private readonly tagStart: number

  constructor(document: TextDocument, position: Position, tag: Range) {
    super()

    this.document = document
    this.offsets = SourceOffsets.for(document.getText())
    this.offset = this.offsets.byteOffsetFromStringIndex(document.offsetAt(position))
    this.tagStart = this.offsets.byteOffsetFromStringIndex(document.offsetAt(tag.start))
  }

  override visitAssocNode(node: PrismNodes.AssocNode): void {
    const name = hashKeyName(node)

    if (name) {
      this.locateValue(name, node.value)

      if (name === DATA_KEY && isPrismNodeType(node.value, "HashNode")) this.locateKey(node.value)
    }

    this.visitChildNodes(node)
  }

  private locateValue(name: string, value: PrismNode): void {
    if (!isPrismNodeType(value, "StringNode") && !isPrismNodeType(value, "InterpolatedStringNode")) return
    if (!value.openingLoc) return

    const start = endOf(value.openingLoc)
    const end = value.closingLoc?.startOffset ?? endOf(value.location)

    if (start < this.tagStart || this.offset < start || this.offset > end) return
    if (isPrismNodeType(value, "InterpolatedStringNode") && value.parts.some(part => this.isInsideEmbeddedCode(part))) return

    this.value = { name, start: this.positionAt(start) }
  }

  private locateKey(hash: PrismNodes.HashNode): void {
    const start = endOf(hash.openingLoc)
    const isClosed = hash.closingLoc.length > 0

    if (start < this.tagStart || this.offset < start) return
    if (isClosed && this.offset > hash.closingLoc.startOffset) return

    const element = hash.elements.find(({ location }) => location.startOffset < this.offset && this.offset <= endOf(location))

    if (!element) {
      const position = this.positionAt(this.offset)
      this.key = { range: Range.create(position, position), hasValue: false }
      return
    }

    if (!isPrismNodeType(element, "AssocNode")) return

    const written = writtenKeyLocation(element)
    if (!written && (element.operatorLoc || isPrismNodeType(element.key, "StringNode"))) return

    const name = written ?? element.key.location
    if (this.offset < name.startOffset || this.offset > endOf(name)) return

    this.key = {
      range: Range.create(this.positionAt(name.startOffset), this.positionAt(endOf(name))),
      hasValue: written !== null,
    }
  }

  private isInsideEmbeddedCode(part: PrismNode): boolean {
    if (isPrismNodeType(part, "StringNode")) return false

    return part.location.startOffset < this.offset && this.offset < endOf(part.location)
  }

  private positionAt(byteOffset: number): Position {
    return this.document.positionAt(this.offsets.stringIndexFromByteOffset(byteOffset))
  }
}

function endOf({ startOffset, length }: PrismLocation): number {
  return startOffset + length
}

/**
 * The quoted HTML attribute value at the position.
 */
export function locateQuotedValue(root: Node, document: TextDocument, position: Position): HerbAttributeValue | null {
  const locator = new HTMLValueLocator(document, position)
  locator.visit(root)

  return locator.found
}

/**
 * The string value or the key of a `data` hash at a position inside of the given ERB tag.
 */
export function locateRubyHash(program: PrismNode | null, document: TextDocument, position: Position, tag: Range): Pick<RubyHashLocator, "value" | "key"> {
  const locator = new RubyHashLocator(document, position, tag)
  if (program) locator.visit(program)

  return locator
}
