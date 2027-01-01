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

const MATHML_TEXT_ELEMENTS = new Set(["mglyph", "malignmark"])
const SVG_HTML_INTEGRATION_POINTS = new Set(["foreignobject", "desc", "title"])
const MATHML_TEXT_INTEGRATION_POINTS = new Set(["mi", "mo", "mn", "ms", "mtext"])
const HTML_ANNOTATION_ENCODINGS = new Set(["text/html", "application/xhtml+xml"])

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

  return MATHML_TEXT_ELEMENTS.has(tagName) ? MATHML_VOCABULARY : HTML_VOCABULARY
}

function contentVocabulary(node: HTMLElementNode | OpenTagNode, tagName: string, own: MarkupVocabulary): MarkupVocabulary {
  if (own === SVG_VOCABULARY && SVG_HTML_INTEGRATION_POINTS.has(tagName)) return HTML_VOCABULARY
  if (own !== MATHML_VOCABULARY) return own
  if (MATHML_TEXT_INTEGRATION_POINTS.has(tagName)) return MATHML_TEXT_VOCABULARY
  if (tagName !== "annotation-xml") return own

  const encoding = getStaticAttributeValue(node, "encoding")?.toLowerCase()

  return encoding && HTML_ANNOTATION_ENCODINGS.has(encoding) ? HTML_VOCABULARY : own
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

    this.visit(node.open_conditional)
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
