import { Range } from "vscode-languageserver-types"
import { Visitor, getAttributeReplacement, isHTMLAttributeNode, isHTMLOpenTagNode, isLiteralNode, isPositionEqual } from "@herb-tools/core"

import { HTML_VOCABULARY, VocabularyVisitor, canonicalTagName, vocabularyOf } from "./markup_vocabulary"
import { documentPosition, documentRange, isPositionInRange } from "./range_utils"

import type { Position } from "vscode-languageserver-types"
import type { TextDocument } from "vscode-languageserver-textdocument"
import type { MarkupElement, MarkupVocabulary, OpenTagNode } from "./markup_vocabulary"
import type { ERBNode, HTMLAttributeInfo, HTMLAttributeNode, HTMLCloseTagNode, HTMLConditionalElementNode, HTMLElementNode, HTMLOpenTagNode, Node, Token, WhitespaceNode } from "@herb-tools/core"

export interface LocatedHTMLAttribute {
  tagName: string
  attribute: HTMLAttributeInfo
  replacement: string | null
  nameRange: Range
  valueRange: Range | null
}

export interface LocatedHTMLElement {
  element: MarkupElement
  nameRange: Range
}

export interface AttributeNamePosition {
  vocabulary: MarkupVocabulary
  tagName: string
  range: Range
  hasValue: boolean
  writtenNames: Set<string>
}

export interface HelperAttributeKey {
  vocabulary: MarkupVocabulary
  tagName: string
  name: string
  writtenNames: Set<string>
}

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

/**
 * Adjacent Ruby strings like `"sub" "mit"` have no quotes around the whole value, so the parser adds empty ones.
 */
function isSynthetic(openQuote: Token): boolean {
  return isPositionEqual(openQuote.location.start, openQuote.location.end)
}

function writtenAttributeNames(openTag: OpenTagNode, current?: HTMLAttributeNode): Set<string> {
  const names = openTag.children
    .filter(isHTMLAttributeNode)
    .filter(attribute => attribute !== current)
    .map(attribute => staticAttributeName(attribute)?.toLowerCase())
    .filter(name => name !== undefined)

  return new Set(names)
}

class HTMLAttributeLocator extends VocabularyVisitor {
  found: LocatedHTMLAttribute | null = null

  private readonly document: TextDocument
  private readonly position: Position
  private openTag: OpenTagNode | null = null
  private tagName: string | null = null
  private tagVocabulary: MarkupVocabulary = HTML_VOCABULARY
  private content: Node[] = []

  constructor(document: TextDocument, position: Position) {
    super()
    this.document = document
    this.position = position
  }

  visitHTMLElementNode(node: HTMLElementNode): void {
    this.content = node.body
    super.visitHTMLElementNode(node)
  }

  visitHTMLConditionalElementNode(node: HTMLConditionalElementNode): void {
    this.content = node.body
    super.visitHTMLConditionalElementNode(node)
  }

  protected visitOpenTag(node: OpenTagNode, vocabulary: MarkupVocabulary): void {
    if (!isPositionInRange(this.position, documentRange(this.document, node.location))) return

    this.openTag = node
    this.tagName = node.tag_name ? canonicalTagName(vocabulary, node.tag_name.value) : null
    this.tagVocabulary = vocabulary
    this.visitChildNodes(node)
  }

  visitHTMLAttributeNode(node: HTMLAttributeNode): void {
    if (!this.openTag || !this.tagName || !node.name) return
    if (!isPositionInRange(this.position, documentRange(this.document, node.location))) return
    if (!isWrittenAttribute(node)) return

    const name = staticAttributeName(node)
    if (!name) return

    const attribute = this.tagVocabulary.getAttribute(this.tagName, name)

    if (!attribute) return

    this.found = {
      tagName: this.tagName,
      attribute,
      replacement: getAttributeReplacement(this.openTag, attribute, node, this.content),
      nameRange: documentRange(this.document, node.name.location),
      valueRange: this.staticValueRange(node),
    }
  }

  private staticValueRange({ value }: HTMLAttributeNode): Range | null {
    if (!value?.open_quote || !value.close_quote) return null
    if (!value.children.every(isLiteralNode)) return null
    if (isSynthetic(value.open_quote)) return null

    return Range.create(
      documentPosition(this.document, value.open_quote.location.end),
      documentPosition(this.document, value.close_quote.location.start),
    )
  }
}

class AttributeNamePositionLocator extends VocabularyVisitor {
  found: AttributeNamePosition | null = null

  private readonly document: TextDocument
  private readonly position: Position
  private openTag: OpenTagNode | null = null
  private tagVocabulary: MarkupVocabulary = HTML_VOCABULARY

  constructor(document: TextDocument, position: Position) {
    super()
    this.document = document
    this.position = position
  }

  protected visitOpenTag(node: OpenTagNode, vocabulary: MarkupVocabulary): void {
    if (!isHTMLOpenTagNode(node)) return
    if (!isPositionInRange(this.position, documentRange(this.document, node.location))) return

    this.openTag = node
    this.tagVocabulary = vocabulary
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
    if (!this.openTag?.tag_name) return

    const vocabulary = this.tagVocabulary
    const tagName = canonicalTagName(vocabulary, this.openTag.tag_name.value)

    this.found = { vocabulary, tagName, range, hasValue, writtenNames: writtenAttributeNames(this.openTag, current) }
  }
}

class HelperAttributeKeyLocator extends VocabularyVisitor {
  found: HelperAttributeKey | null = null

  private readonly names: Set<string>
  private openTag: OpenTagNode | null = null
  private tagVocabulary: MarkupVocabulary = HTML_VOCABULARY

  constructor(names: string[]) {
    super()
    this.names = new Set(names)
  }

  protected visitOpenTag(node: OpenTagNode, vocabulary: MarkupVocabulary): void {
    this.openTag = node
    this.tagVocabulary = vocabulary
    this.visitChildNodes(node)
    this.openTag = null
  }

  visitHTMLAttributeNode(node: HTMLAttributeNode): void {
    if (!this.openTag?.tag_name || !isWrittenAttribute(node)) return

    const name = staticAttributeName(node)
    if (!name || !this.names.has(name)) return

    const vocabulary = this.tagVocabulary
    const tagName = canonicalTagName(vocabulary, this.openTag.tag_name.value)

    this.found = { vocabulary, tagName, name, writtenNames: writtenAttributeNames(this.openTag, node) }
  }
}

class ContentVocabularyLocator extends VocabularyVisitor {
  found = HTML_VOCABULARY

  private readonly document: TextDocument
  private readonly position: Position

  constructor(document: TextDocument, position: Position) {
    super()
    this.document = document
    this.position = position
  }

  visitNode(node: Node): void {
    const range = documentRange(this.document, node.location)
    const isAtStart = this.position.line === range.start.line && this.position.character === range.start.character

    if (!isAtStart && isPositionInRange(this.position, range)) this.found = this.vocabulary
  }
}

class ERBTagLocator extends Visitor {
  found: Range | null = null

  private readonly document: TextDocument
  private readonly position: Position

  constructor(document: TextDocument, position: Position) {
    super()
    this.document = document
    this.position = position
  }

  visitERBNode({ content }: ERBNode): void {
    if (!content) return

    const range = documentRange(this.document, content.location)

    if (isPositionInRange(this.position, range)) this.found = range
  }
}

class HTMLTagNameLocator extends VocabularyVisitor {
  found: LocatedHTMLElement | null = null

  private readonly document: TextDocument
  private readonly position: Position

  constructor(document: TextDocument, position: Position) {
    super()
    this.document = document
    this.position = position
  }

  protected visitOpenTag(node: OpenTagNode, vocabulary: MarkupVocabulary): void {
    if (isHTMLOpenTagNode(node)) this.locate(node, vocabulary)
  }

  visitHTMLCloseTagNode(node: HTMLCloseTagNode): void {
    this.locate(node, vocabularyOf(node.tag_name?.value.toLowerCase() ?? "", this.vocabulary))
  }

  private locate({ tag_name }: HTMLOpenTagNode | HTMLCloseTagNode, vocabulary: MarkupVocabulary): void {
    if (!tag_name) return

    const nameRange = documentRange(this.document, tag_name.location)
    if (!isPositionInRange(this.position, nameRange)) return

    const element = vocabulary.getElement(tag_name.value)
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

/**
 * The range of the code in the ERB tag at the position.
 */
export function locateERBContent(root: Node, document: TextDocument, position: Position): Range | null {
  const locator = new ERBTagLocator(document, position)
  locator.visit(root)

  return locator.found
}

export function locateContentVocabulary(root: Node, document: TextDocument, position: Position): MarkupVocabulary {
  const locator = new ContentVocabularyLocator(document, position)
  locator.visit(root)

  return locator.found
}
