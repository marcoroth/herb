import { elementNamespace, getStaticAttributeValue, isHTMLOpenTagNode, markupContent } from "@herb-tools/core"
import { ElementStackVisitor, isDetachedBlock } from "./rule-utils.js"

import type {
  ERBBlockNode,
  ERBOpenTagNode,
  HTMLConditionalElementNode,
  HTMLConditionalOpenTagNode,
  HTMLElementNode,
  HTMLOpenTagNode,
  MarkupContent,
  MarkupNamespace,
} from "@herb-tools/core"
import type { BaseAutofixContext } from "../types.js"

const MARKUP_NAMESPACES: MarkupNamespace[] = ["html", "svg", "mathml"]

type OpenTagNode = HTMLOpenTagNode | ERBOpenTagNode

interface OpenTag {
  node: OpenTagNode
  tagName: string
  namespaces: MarkupNamespace[]
}

/**
 * An element has several encodings if its open tag depends on a condition.
 */
interface EnclosingElement {
  tagName: string
  encodings: (string | null)[]
}

function enclosingElement(openTag: OpenTagNode): EnclosingElement {
  return {
    tagName: openTag.tag_name?.value ?? "",
    encodings: [getStaticAttributeValue(openTag, "encoding")],
  }
}

function contentsInside(elements: EnclosingElement[]): MarkupContent[] {
  return elements.reduce<MarkupContent[]>((surroundings, { tagName, encodings }) =>
    surroundings.flatMap(surrounding =>
      encodings.map(encoding => markupContent(tagName, elementNamespace(tagName, surrounding), encoding))), ["html"])
}

/**
 * A visitor that knows whether the open tag it is in belongs to HTML, SVG or MathML.
 *
 * Rules that use it should set `needsPartialCallerIndex`, so that the elements of a partial are
 * judged by the places that render it.
 *
 * @template TAutofixContext - Type for autofix context (node + custom data)
 */
export abstract class MarkupNamespaceVisitor<TAutofixContext extends BaseAutofixContext = BaseAutofixContext> extends ElementStackVisitor<TAutofixContext> {
  /**
   * The open tag being visited. It has several namespaces if its surroundings depend on a condition,
   * or if the places that render this file disagree.
   */
  protected openTag: OpenTag | null = null

  private enclosingElements: EnclosingElement[] = []
  private conditionalEncodings: (string | null)[] | null = null

  visitHTMLElementNode(node: HTMLElementNode): void {
    const surrounding = this.enclosingElements

    super.visitHTMLElementNode(node)
    this.enclosingElements = surrounding
  }

  /**
   * The opening conditional can hold the open tags of several elements, which are nested in each other.
   */
  visitHTMLConditionalElementNode(node: HTMLConditionalElementNode): void {
    const surrounding = this.enclosingElements

    for (const statement of node.open_conditional?.statements ?? []) {
      this.visit(statement)

      if (isHTMLOpenTagNode(statement)) this.enclosingElements = [...this.enclosingElements, enclosingElement(statement)]
    }

    this.enclosingElements = node.open_tag ? [...surrounding, enclosingElement(node.open_tag)] : surrounding
    this.visitAll(node.body)

    this.enclosingElements = surrounding
  }

  visitHTMLConditionalOpenTagNode(node: HTMLConditionalOpenTagNode): void {
    const encodings: (string | null)[] = []

    this.conditionalEncodings = encodings
    super.visitHTMLConditionalOpenTagNode(node)
    this.conditionalEncodings = null

    this.enclosingElements = [...this.enclosingElements, { tagName: node.tag_name?.value ?? "", encodings: [...new Set(encodings)] }]
  }

  /**
   * The elements around a block like `content_for` aren't the ones its contents render in.
   */
  visitERBBlockNode(node: ERBBlockNode): void {
    const surrounding = this.enclosingElements

    if (isDetachedBlock(node)) this.enclosingElements = []
    super.visitERBBlockNode(node)
    this.enclosingElements = surrounding
  }

  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    this.enterOpenTag(node, () => super.visitHTMLOpenTagNode(node))
  }

  visitERBOpenTagNode(node: ERBOpenTagNode): void {
    this.enterOpenTag(node, () => super.visitERBOpenTagNode(node))
  }

  private enterOpenTag(node: OpenTagNode, visitChildren: () => void): void {
    const tagName = node.tag_name?.value
    const element = enclosingElement(node)

    this.openTag = tagName ? { node, tagName, namespaces: this.namespacesOf(tagName) } : null
    visitChildren()
    this.openTag = null

    if (this.currentElement?.open_tag === node) this.enclosingElements = [...this.enclosingElements, element]
    this.conditionalEncodings?.push(...element.encodings)
  }

  private namespacesOf(tagName: string): MarkupNamespace[] {
    const resolve = (callers: EnclosingElement[]) => contentsInside([...callers, ...this.enclosingElements]).map(surrounding => elementNamespace(tagName, surrounding))
    const localDepth = this.ancestorTagNames.length

    const rendered = MARKUP_NAMESPACES.filter(namespace => {
      const { verdict } = this.placementAcrossCallers((ancestors, attributes) => {
        const callers = ancestors
          .slice(0, ancestors.length - localDepth)
          .map((ancestor, index) => ({ tagName: ancestor, encodings: [attributes[index].encoding ?? null] }))

        return resolve(callers).includes(namespace)
      })

      return verdict === "always" || verdict === "mixed"
    })

    if (rendered.length > 0 && !this.hasOmittedCallers) return rendered

    return [...new Set([...rendered, ...resolve([])])]
  }
}
