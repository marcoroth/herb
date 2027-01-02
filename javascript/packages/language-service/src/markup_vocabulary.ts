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
  filterHTMLOpenTagNodes,
  getHTMLAttribute,
  getHTMLElement,
  getMathMLAttribute,
  getMathMLElement,
  getSVGAttribute,
  getSVGElement,
  getStaticAttributeValue,
  getTagLocalName,
  isHTMLConditionalOpenTagNode,
  markupContent,
} from "@herb-tools/core"

import type { ERBIfNode, ERBOpenTagNode, ERBUnlessNode, ForeignElementInfo, HTMLAttributeInfo, HTMLConditionalElementNode, HTMLElementNode, HTMLOpenTagNode, MarkupContent, Node } from "@herb-tools/core"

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
 * The open tag of an element. If it's conditional, this is the one in the first branch.
 */
function firstOpenTag({ open_tag }: HTMLElementNode, tagName: string | null): OpenTagNode | null {
  if (!isHTMLConditionalOpenTagNode(open_tag)) return open_tag

  const openTags = filterHTMLOpenTagNodes(open_tag.conditional?.statements ?? [])

  return openTags.filter(openTag => getTagLocalName(openTag) === tagName).at(-1) ?? null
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

    this.surroundingContent = contentOf(firstOpenTag(node, tagName) ?? node, tagName, surrounding)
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

  visitERBIfNode(node: ERBIfNode): void {
    this.visitBranches(node, node.subsequent)
  }

  visitERBUnlessNode(node: ERBUnlessNode): void {
    this.visitBranches(node, node.else_clause)
  }

  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    this.enterOpenTag(node)
  }

  visitERBOpenTagNode(node: ERBOpenTagNode): void {
    this.enterOpenTag(node)
  }

  /**
   * Every branch starts in the same content. An open tag that is still missing its close tag stays
   * open after the condition.
   */
  private visitBranches(node: ERBIfNode | ERBUnlessNode, nextBranch: Node | null): void {
    this.visitNode(node)
    this.visitERBNode(node)

    const surrounding = this.surroundingContent

    node.statements.forEach(statement => this.visit(statement))

    const content = this.surroundingContent

    this.surroundingContent = surrounding
    this.visit(nextBranch)

    if (content !== surrounding) this.surroundingContent = content
    this.visit(node.end_node)
  }

  private enterOpenTag(node: OpenTagNode): void {
    this.visitNode(node)

    const tagName = node.tag_name?.value ?? null
    const surrounding = this.surroundingContent

    this.visitOpenTag(node, vocabularyOf(tagName, surrounding))
    this.surroundingContent = contentOf(node, tagName, surrounding)
  }
}
