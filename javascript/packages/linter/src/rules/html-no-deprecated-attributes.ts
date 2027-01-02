import { ParserRule } from "../types.js"
import { ElementStackVisitor, attributeNameLocation, isDetachedBlock } from "../utils/rule-utils.js"

import {
  MATHML_HTML_INTEGRATION_POINT_ENCODINGS,
  MATHML_IN_TEXT_ELEMENTS,
  MATHML_TEXT_INTEGRATION_POINTS,
  SVG_HTML_INTEGRATION_POINTS,
  getAttributeName,
  getAttributeReplacement,
  getHTMLAttribute,
  getHTMLElement,
  getMathMLAttribute,
  getMathMLElement,
  getSVGAttribute,
  getSVGElement,
  getStaticAttributeValue,
  isHTMLOpenTagNode,
} from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type {
  ERBBlockNode,
  ERBOpenTagNode,
  HTMLAttributeNode,
  HTMLConditionalElementNode,
  HTMLConditionalOpenTagNode,
  HTMLElementNode,
  HTMLOpenTagNode,
  Node,
  ParseResult,
  ParserOptions,
} from "@herb-tools/core"

const VOCABULARIES = ["html", "svg", "mathml"] as const

type Vocabulary = typeof VOCABULARIES[number]

/**
 * The content of an element like `<mtext>` is HTML, except for a few elements that are still MathML.
 */
type ContentVocabulary = Vocabulary | "mathml_text"

type OpenTagNode = HTMLOpenTagNode | ERBOpenTagNode

/**
 * An element has several encodings if its open tag depends on a condition.
 */
interface EnclosingElement {
  tagName: string
  encodings: (string | null)[]
}

const ELEMENT_LOOKUPS = {
  html: getHTMLElement,
  svg: getSVGElement,
  mathml: getMathMLElement,
}

const ATTRIBUTE_LOOKUPS = {
  html: getHTMLAttribute,
  svg: getSVGAttribute,
  mathml: getMathMLAttribute,
}

function elementVocabulary(tagName: string, surrounding: ContentVocabulary): Vocabulary {
  if (surrounding === "svg" || tagName === "svg") return "svg"
  if (surrounding === "mathml" || tagName === "math") return "mathml"
  if (surrounding === "mathml_text" && MATHML_IN_TEXT_ELEMENTS.has(tagName)) return "mathml"

  return "html"
}

function contentVocabulary(tagName: string, encoding: string | null, own: Vocabulary): ContentVocabulary {
  if (own === "svg" && SVG_HTML_INTEGRATION_POINTS.has(tagName)) return "html"
  if (own !== "mathml") return own
  if (MATHML_TEXT_INTEGRATION_POINTS.has(tagName)) return "mathml_text"

  const encodings = MATHML_HTML_INTEGRATION_POINT_ENCODINGS.get(tagName)

  return encoding !== null && encodings?.includes(encoding.toLowerCase()) ? "html" : own
}

function vocabulariesInside(elements: EnclosingElement[]): ContentVocabulary[] {
  return elements.reduce<ContentVocabulary[]>((surroundings, { tagName, encodings }) =>
    surroundings.flatMap(surrounding =>
      encodings.map(encoding => contentVocabulary(tagName, encoding, elementVocabulary(tagName, surrounding)))), ["html"])
}

function enclosingElement(openTag: OpenTagNode): EnclosingElement {
  return {
    tagName: openTag.tag_name?.value.toLowerCase() ?? "",
    encodings: [getStaticAttributeValue(openTag, "encoding")],
  }
}

class NoDeprecatedAttributesVisitor extends ElementStackVisitor {
  private openTag: { node: OpenTagNode, tagName: string, vocabularies: Vocabulary[] } | null = null
  private enclosingElements: EnclosingElement[] = []
  private content: Node[] = []
  private conditionalEncodings: (string | null)[] | null = null

  visitHTMLElementNode(node: HTMLElementNode): void {
    const surrounding = this.enclosingElements

    this.content = node.body
    super.visitHTMLElementNode(node)
    this.enclosingElements = surrounding
  }

  /**
   * The opening conditional can hold the open tags of several elements, which are nested in each other.
   */
  visitHTMLConditionalElementNode(node: HTMLConditionalElementNode): void {
    const surrounding = this.enclosingElements

    this.content = node.body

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

    const tagName = node.tag_name?.value.toLowerCase() ?? ""

    this.enclosingElements = [...this.enclosingElements, { tagName, encodings: [...new Set(encodings)] }]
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

  visitHTMLAttributeNode(node: HTMLAttributeNode): void {
    this.checkAttribute(node)
    super.visitHTMLAttributeNode(node)
  }

  private enterOpenTag(node: OpenTagNode, visitChildren: () => void): void {
    const tagName = node.tag_name?.value
    const vocabularies = tagName ? this.vocabulariesOf(tagName.toLowerCase()) : []

    this.openTag = tagName && !vocabularies.some(vocabulary => ELEMENT_LOOKUPS[vocabulary](tagName)?.isDeprecated) ? { node, tagName, vocabularies } : null
    visitChildren()
    this.openTag = null

    if (this.currentElement?.open_tag === node) this.enclosingElements = [...this.enclosingElements, enclosingElement(node)]
    this.conditionalEncodings?.push(...enclosingElement(node).encodings)
  }

  /**
   * The vocabularies an element can belong to. There are several if the places that render this file disagree.
   */
  private vocabulariesOf(tagName: string): Vocabulary[] {
    const resolve = (callers: EnclosingElement[]) => vocabulariesInside([...callers, ...this.enclosingElements]).map(surrounding => elementVocabulary(tagName, surrounding))
    const localDepth = this.ancestorTagNames.length

    const rendered = VOCABULARIES.filter(vocabulary => {
      const { verdict } = this.placementAcrossCallers((ancestors, attributes) => {
        const callers = ancestors
          .slice(0, ancestors.length - localDepth)
          .map((ancestor, index) => ({ tagName: ancestor, encodings: [attributes[index].encoding ?? null] }))

        return resolve(callers).includes(vocabulary)
      })

      return verdict === "always" || verdict === "mixed"
    })

    return rendered.length > 0 ? rendered : [...new Set(resolve([]))]
  }

  private checkAttribute(node: HTMLAttributeNode): void {
    if (!this.openTag) return

    const { node: openTag, tagName, vocabularies } = this.openTag
    const attributeName = getAttributeName(node, false)
    if (!attributeName) return

    const attributes = vocabularies.map(vocabulary => ATTRIBUTE_LOOKUPS[vocabulary](tagName, attributeName))
    if (!attributes.every(attribute => attribute?.isDeprecated)) return
    if (vocabularies.includes("html") && this.isScopedStyle(tagName, attributeName)) return

    const replacements = new Set(attributes.map(attribute => attribute && getAttributeReplacement(openTag, attribute, node, this.content)))
    const replacement = replacements.size === 1 ? [...replacements][0] : null

    this.addOffense(
      [`The \`${attributeName}\` attribute is deprecated on \`<${tagName}>\`.`, replacement].filter(Boolean).join(" "),
      attributeNameLocation(node),
      undefined,
      undefined,
      ["deprecated"],
    )
  }

  private isScopedStyle(tagName: string, attributeName: string): boolean {
    return tagName.toLowerCase() === "style" && attributeName.toLowerCase() === "scoped"
  }
}

export class HTMLNoDeprecatedAttributesRule extends ParserRule {
  static ruleName = "html-no-deprecated-attributes"
  static needsPartialCallerIndex = true
  static introducedIn = this.version("unreleased")
  static defaultEnabledIn = this.version("unreleased")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error",
      exclude: ["**/*mailer*/**/*", "**/layouts/*mail*"],
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      action_view_helpers: true,
      prism_nodes: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new NoDeprecatedAttributesVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
