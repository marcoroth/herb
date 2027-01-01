import { ParserRule } from "../types.js"
import { ElementStackVisitor, attributeNameLocation } from "../utils/rule-utils.js"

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
  ERBOpenTagNode,
  HTMLAttributeInfo,
  HTMLAttributeNode,
  HTMLConditionalElementNode,
  HTMLElementNode,
  HTMLOpenTagNode,
  ParseResult,
  ParserOptions,
} from "@herb-tools/core"

type Vocabulary = "html" | "svg" | "mathml"

/**
 * The content of an element like `<mtext>` is HTML, except for a few elements that are still MathML.
 */
type ContentVocabulary = Vocabulary | "mathml_text"

type OpenTagNode = HTMLOpenTagNode | ERBOpenTagNode

interface EnclosingElement {
  tagName: string
  encoding: string | null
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

function contentVocabulary({ tagName, encoding }: EnclosingElement, own: Vocabulary): ContentVocabulary {
  if (own === "svg" && SVG_HTML_INTEGRATION_POINTS.has(tagName)) return "html"
  if (own !== "mathml") return own
  if (MATHML_TEXT_INTEGRATION_POINTS.has(tagName)) return "mathml_text"

  const encodings = MATHML_HTML_INTEGRATION_POINT_ENCODINGS.get(tagName)

  return encoding !== null && encodings?.includes(encoding.toLowerCase()) ? "html" : own
}

function vocabularyInside(elements: EnclosingElement[]): ContentVocabulary {
  return elements.reduce<ContentVocabulary>((surrounding, element) => contentVocabulary(element, elementVocabulary(element.tagName, surrounding)), "html")
}

function enclosingElement(openTag: OpenTagNode): EnclosingElement {
  return {
    tagName: openTag.tag_name?.value.toLowerCase() ?? "",
    encoding: getStaticAttributeValue(openTag, "encoding"),
  }
}

class NoDeprecatedAttributesVisitor extends ElementStackVisitor {
  private openTag: { node: OpenTagNode, tagName: string, vocabulary: Vocabulary } | null = null
  private enclosingElements: EnclosingElement[] = []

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
    const vocabulary = tagName ? this.vocabularyOf(tagName.toLowerCase()) : null

    this.openTag = tagName && vocabulary && !ELEMENT_LOOKUPS[vocabulary](tagName)?.isDeprecated ? { node, tagName, vocabulary } : null
    visitChildren()
    this.openTag = null

    if (this.currentElement?.open_tag === node) this.enclosingElements = [...this.enclosingElements, enclosingElement(node)]
  }

  /**
   * The vocabulary an element belongs to, or null when the places that render this file disagree.
   */
  private vocabularyOf(tagName: string): Vocabulary | null {
    const resolve = (callers: EnclosingElement[]) => elementVocabulary(tagName, vocabularyInside([...callers, ...this.enclosingElements]))
    const localDepth = this.ancestorTagNames.length

    for (const vocabulary of ["html", "svg", "mathml"] as const) {
      const { verdict } = this.placementAcrossCallers((ancestors, attributes) => {
        const callers = ancestors
          .slice(0, ancestors.length - localDepth)
          .map((ancestor, index) => ({ tagName: ancestor, encoding: attributes[index].encoding ?? null }))

        return resolve(callers) === vocabulary
      })

      if (verdict === "always") return vocabulary
      if (verdict === "mixed") return null
    }

    return resolve([])
  }

  private checkAttribute(node: HTMLAttributeNode): void {
    if (!this.openTag) return

    const { node: openTag, tagName, vocabulary } = this.openTag
    const attributeName = getAttributeName(node, false)
    if (!attributeName) return

    const attribute = ATTRIBUTE_LOOKUPS[vocabulary](tagName, attributeName)
    if (!attribute?.isDeprecated || this.isScopedStyle(tagName, vocabulary, attribute)) return

    const replacement = getAttributeReplacement(openTag, attribute, node)

    this.addOffense(
      [`The \`${attributeName}\` attribute is deprecated on \`<${tagName}>\`.`, replacement].filter(Boolean).join(" "),
      attributeNameLocation(node),
      undefined,
      undefined,
      ["deprecated"],
    )
  }

  private isScopedStyle(tagName: string, vocabulary: Vocabulary, attribute: HTMLAttributeInfo): boolean {
    return vocabulary === "html" && tagName.toLowerCase() === "style" && attribute.name === "scoped"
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
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new NoDeprecatedAttributesVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
