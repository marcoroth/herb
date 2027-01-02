import {
  HTML_ARIA_ATTRIBUTES,
  HTML_ELEMENTS,
  HTML_ELEMENT_ATTRIBUTES,
  HTML_GLOBAL_ATTRIBUTES,
  MATHML_ELEMENTS,
  MATHML_ELEMENT_ATTRIBUTES,
  MATHML_GLOBAL_ATTRIBUTES,
  SVG_ELEMENTS,
  SVG_ELEMENT_ATTRIBUTES,
  SVG_GLOBAL_ATTRIBUTES,
  Visitor,
  elementNamespace,
  getHTMLAttribute,
  getHTMLElement,
  getMathMLAttribute,
  getMathMLElement,
  getSVGAttribute,
  getSVGElement,
  getStaticAttributeValue,
  getTagLocalName,
  markupContent,
} from "@herb-tools/core"

import type { ERBOpenTagNode, ForeignElementInfo, HTMLAttributeInfo, HTMLConditionalElementNode, HTMLElementNode, HTMLOpenTagNode, MarkupContent } from "@herb-tools/core"

export interface MarkupElement extends ForeignElementInfo {
  isVoid?: boolean
}

export interface MarkupVocabulary {
  elements: readonly MarkupElement[]
  elementAttributes: ReadonlyMap<string, readonly HTMLAttributeInfo[]>
  globalAttributes: readonly HTMLAttributeInfo[]
  getElement(tagName: string): MarkupElement | null
  getAttribute(tagName: string, attributeName: string): HTMLAttributeInfo | null
}

export const HTML_VOCABULARY: MarkupVocabulary = {
  elements: HTML_ELEMENTS,
  elementAttributes: HTML_ELEMENT_ATTRIBUTES,
  globalAttributes: HTML_GLOBAL_ATTRIBUTES,
  getElement: getHTMLElement,
  getAttribute: getHTMLAttribute,
}

export const SVG_VOCABULARY: MarkupVocabulary = {
  elements: SVG_ELEMENTS,
  elementAttributes: SVG_ELEMENT_ATTRIBUTES,
  globalAttributes: SVG_GLOBAL_ATTRIBUTES,
  getElement: getSVGElement,
  getAttribute: getSVGAttribute,
}

export const MATHML_VOCABULARY: MarkupVocabulary = {
  elements: MATHML_ELEMENTS,
  elementAttributes: MATHML_ELEMENT_ATTRIBUTES,
  globalAttributes: MATHML_GLOBAL_ATTRIBUTES,
  getElement: getMathMLElement,
  getAttribute: getMathMLAttribute,
}

const VOCABULARIES: Record<MarkupContent, MarkupVocabulary> = {
  html: HTML_VOCABULARY,
  svg: SVG_VOCABULARY,
  mathml: MATHML_VOCABULARY,
  mathml_text: HTML_VOCABULARY,
}

export type OpenTagNode = HTMLOpenTagNode | ERBOpenTagNode

/**
 * The name the way it is written in the DOM, like `foreignObject`.
 */
export function canonicalTagName(vocabulary: MarkupVocabulary, tagName: string): string {
  return vocabulary.getElement(tagName)?.name ?? tagName.toLowerCase()
}

export function attributesOf(vocabulary: MarkupVocabulary, tagName: string): HTMLAttributeInfo[] {
  const attributes = new Map<string, HTMLAttributeInfo>()
  const specific = vocabulary.elementAttributes.get(tagName) ?? []

  for (const attribute of [...specific, ...vocabulary.globalAttributes, ...HTML_ARIA_ATTRIBUTES]) {
    if (!attributes.has(attribute.name)) attributes.set(attribute.name, attribute)
  }

  return [...attributes.values()]
}

/**
 * The vocabulary of an element, based on the content it's in.
 */
export function vocabularyOf(tagName: string | null, surrounding: MarkupContent): MarkupVocabulary {
  return VOCABULARIES[elementNamespace(tagName, surrounding)]
}

function contentOf(node: HTMLElementNode | OpenTagNode, tagName: string | null, surrounding: MarkupContent): MarkupContent {
  return markupContent(tagName, elementNamespace(tagName, surrounding), getStaticAttributeValue(node, "encoding"))
}

/**
 * Tracks if the visited nodes are HTML, SVG or MathML.
 *
 * An open tag without an element is still missing its close tag, so the nodes after it are its content.
 */
export class VocabularyVisitor extends Visitor {
  protected surroundingContent: MarkupContent = "html"

  protected get vocabulary(): MarkupVocabulary {
    return VOCABULARIES[this.surroundingContent]
  }

  protected visitOpenTag(node: OpenTagNode, _vocabulary: MarkupVocabulary): void {
    this.visitChildNodes(node)
  }

  visitHTMLElementNode(node: HTMLElementNode): void {
    this.visitNode(node)

    const surrounding = this.surroundingContent
    const tagName = getTagLocalName(node)

    this.visit(node.open_tag)

    this.surroundingContent = contentOf(node, tagName, surrounding)
    node.body.forEach(child => this.visit(child))

    this.surroundingContent = surrounding
    this.visit(node.close_tag)
    this.surroundingContent = surrounding
  }

  visitHTMLConditionalElementNode(node: HTMLConditionalElementNode): void {
    this.visitNode(node)

    const surrounding = this.surroundingContent
    const tagName = node.tag_name?.value ?? null

    this.visit(node.open_conditional)

    this.surroundingContent = node.open_tag ? contentOf(node.open_tag, tagName, surrounding) : surrounding
    node.body.forEach(child => this.visit(child))

    this.surroundingContent = surrounding
    this.visit(node.close_conditional)
    this.surroundingContent = surrounding
  }

  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    this.enterOpenTag(node)
  }

  visitERBOpenTagNode(node: ERBOpenTagNode): void {
    this.enterOpenTag(node)
  }

  private enterOpenTag(node: OpenTagNode): void {
    this.visitNode(node)

    const tagName = node.tag_name?.value ?? null
    const surrounding = this.surroundingContent

    this.visitOpenTag(node, vocabularyOf(tagName, surrounding))
    this.surroundingContent = contentOf(node, tagName, surrounding)
  }
}
