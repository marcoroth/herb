import {
  HTML_ARIA_ATTRIBUTES,
  HTML_ELEMENTS,
  HTML_ELEMENT_ATTRIBUTES,
  HTML_GLOBAL_ATTRIBUTES,
  MATHML_ELEMENTS,
  MATHML_ELEMENT_ATTRIBUTES,
  MATHML_GLOBAL_ATTRIBUTES,
  MATHML_HTML_INTEGRATION_POINT_ENCODINGS,
  MATHML_IN_TEXT_ELEMENTS,
  MATHML_TEXT_INTEGRATION_POINTS,
  SVG_ELEMENTS,
  SVG_ELEMENT_ATTRIBUTES,
  SVG_GLOBAL_ATTRIBUTES,
  SVG_HTML_INTEGRATION_POINTS,
  Visitor,
  getHTMLAttribute,
  getHTMLElement,
  getMathMLAttribute,
  getMathMLElement,
  getSVGAttribute,
  getSVGElement,
  getStaticAttributeValue,
  getTagLocalName,
} from "@herb-tools/core"

import type { ERBOpenTagNode, ForeignElementInfo, HTMLAttributeInfo, HTMLConditionalElementNode, HTMLElementNode, HTMLOpenTagNode } from "@herb-tools/core"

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

/**
 * HTML directly inside of an element like `<mtext>`, where a few elements are still MathML.
 */
const MATHML_TEXT_VOCABULARY: MarkupVocabulary = { ...HTML_VOCABULARY }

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
 * The vocabulary of an element, based on the vocabulary of the content it's in.
 * https://html.spec.whatwg.org/multipage/parsing.html#creating-and-inserting-nodes
 */
export function vocabularyOf(tagName: string, surrounding: MarkupVocabulary): MarkupVocabulary {
  if (surrounding === SVG_VOCABULARY) return SVG_VOCABULARY
  if (tagName === "svg") return SVG_VOCABULARY
  if (tagName === "math") return MATHML_VOCABULARY
  if (surrounding !== MATHML_TEXT_VOCABULARY) return surrounding

  return MATHML_IN_TEXT_ELEMENTS.has(tagName) ? MATHML_VOCABULARY : HTML_VOCABULARY
}

function contentVocabulary(node: HTMLElementNode | OpenTagNode, tagName: string, own: MarkupVocabulary): MarkupVocabulary {
  if (own === SVG_VOCABULARY && SVG_HTML_INTEGRATION_POINTS.has(tagName)) return HTML_VOCABULARY
  if (own !== MATHML_VOCABULARY) return own
  if (MATHML_TEXT_INTEGRATION_POINTS.has(tagName)) return MATHML_TEXT_VOCABULARY

  const encodings = MATHML_HTML_INTEGRATION_POINT_ENCODINGS.get(tagName)
  if (!encodings) return own

  const encoding = getStaticAttributeValue(node, "encoding")?.toLowerCase()

  return encoding && encodings.includes(encoding) ? HTML_VOCABULARY : own
}

/**
 * Tracks if the visited nodes are HTML, SVG or MathML.
 *
 * An open tag without an element is still missing its close tag, so the nodes after it are its content.
 */
export class VocabularyVisitor extends Visitor {
  protected vocabulary: MarkupVocabulary = HTML_VOCABULARY

  protected visitOpenTag(node: OpenTagNode, _vocabulary: MarkupVocabulary): void {
    this.visitChildNodes(node)
  }

  visitHTMLElementNode(node: HTMLElementNode): void {
    this.visitNode(node)

    const surrounding = this.vocabulary
    const tagName = getTagLocalName(node) ?? ""

    this.visit(node.open_tag)

    this.vocabulary = contentVocabulary(node, tagName, vocabularyOf(tagName, surrounding))
    node.body.forEach(child => this.visit(child))

    this.vocabulary = surrounding
    this.visit(node.close_tag)
    this.vocabulary = surrounding
  }

  visitHTMLConditionalElementNode(node: HTMLConditionalElementNode): void {
    this.visitNode(node)

    const surrounding = this.vocabulary
    const tagName = node.tag_name?.value.toLowerCase() ?? ""

    this.visit(node.open_conditional)

    this.vocabulary = node.open_tag ? contentVocabulary(node.open_tag, tagName, vocabularyOf(tagName, surrounding)) : surrounding
    node.body.forEach(child => this.visit(child))

    this.vocabulary = surrounding
    this.visit(node.close_conditional)
    this.vocabulary = surrounding
  }

  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    this.enterOpenTag(node)
  }

  visitERBOpenTagNode(node: ERBOpenTagNode): void {
    this.enterOpenTag(node)
  }

  private enterOpenTag(node: OpenTagNode): void {
    this.visitNode(node)

    const tagName = node.tag_name?.value.toLowerCase() ?? ""
    const own = vocabularyOf(tagName, this.vocabulary)

    this.visitOpenTag(node, own)
    this.vocabulary = contentVocabulary(node, tagName, own)
  }
}
