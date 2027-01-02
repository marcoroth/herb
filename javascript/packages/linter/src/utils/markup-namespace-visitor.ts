import { elementNamespace, getStaticAttributeValue, getTagLocalName, markupContent } from "@herb-tools/core"
import { ElementStackVisitor, getConditionalOpenTagBranches, getConditionalStatements, isDetachedBlock } from "./rule-utils.js"

import type {
  ERBBlockNode,
  ERBOpenTagNode,
  HTMLCloseTagNode,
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

  visitHTMLElementNode(node: HTMLElementNode): void {
    this.restoringEnclosingElements(() => super.visitHTMLElementNode(node))
  }

  /**
   * The opening conditional can hold the open tags of several elements, which are nested in each other.
   */
  visitHTMLConditionalElementNode(node: HTMLConditionalElementNode): void {
    const surrounding = this.enclosingElements

    this.restoringEnclosingElements(() => {
      this.visitAll(node.open_conditional?.statements ?? [])

      this.enclosingElements = node.open_tag ? [...surrounding, enclosingElement(node.open_tag)] : surrounding
      this.visitAll(node.body)
    })
  }

  /**
   * The tags inside a conditional open tag aren't paired to elements.
   */
  visitHTMLConditionalOpenTagNode(node: HTMLConditionalOpenTagNode): void {
    for (const statements of getConditionalStatements(node)) {
      this.restoringEnclosingElements(() => this.visitAll(statements))
    }

    const encodings = new Set(getConditionalOpenTagBranches(node).map(({ openTag }) => getStaticAttributeValue(openTag, "encoding")))

    this.enclosingElements = [...this.enclosingElements, {
      tagName: node.tag_name?.value ?? "",
      encodings: encodings.size > 0 ? [...encodings] : [null],
    }]
  }

  /**
   * The elements around a block like `content_for` aren't the ones its contents render in.
   */
  visitERBBlockNode(node: ERBBlockNode): void {
    this.restoringEnclosingElements(() => {
      if (isDetachedBlock(node)) this.enclosingElements = []

      super.visitERBBlockNode(node)
    })
  }

  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    this.enterOpenTag(node, () => super.visitHTMLOpenTagNode(node))

    this.enclosingElements = [...this.enclosingElements, enclosingElement(node)]
  }

  visitHTMLCloseTagNode(node: HTMLCloseTagNode): void {
    const closing = getTagLocalName(node)
    const index = this.enclosingElements.map(({ tagName }) => tagName.toLowerCase()).lastIndexOf(closing)

    if (index !== -1) this.enclosingElements = this.enclosingElements.slice(0, index)
  }

  visitERBOpenTagNode(node: ERBOpenTagNode): void {
    this.enterOpenTag(node, () => super.visitERBOpenTagNode(node))

    if (this.currentElement?.open_tag === node) this.enclosingElements = [...this.enclosingElements, enclosingElement(node)]
  }

  private restoringEnclosingElements(visitNodes: () => void): void {
    const surrounding = this.enclosingElements

    visitNodes()
    this.enclosingElements = surrounding
  }

  private enterOpenTag(node: OpenTagNode, visitChildren: () => void): void {
    const tagName = node.tag_name?.value

    this.openTag = tagName ? { node, tagName, namespaces: this.namespacesOf(tagName) } : null
    visitChildren()
    this.openTag = null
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
