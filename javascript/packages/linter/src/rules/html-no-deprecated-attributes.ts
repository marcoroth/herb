import { ParserRule } from "../types.js"
import { ElementStackVisitor, attributeNameLocation } from "../utils/rule-utils.js"

import {
  MATHML_HTML_INTEGRATION_POINT_ENCODINGS,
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
} from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { ERBOpenTagNode, HTMLAttributeInfo, HTMLAttributeNode, HTMLOpenTagNode, ParseResult, ParserOptions } from "@herb-tools/core"

type Vocabulary = "html" | "svg" | "mathml"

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

function elementVocabulary(tagName: string, surrounding: Vocabulary): Vocabulary {
  if (tagName === "svg") return "svg"
  if (tagName === "math" && surrounding === "html") return "mathml"

  return surrounding
}

function contentVocabulary(tagName: string, own: Vocabulary): Vocabulary {
  if (own === "svg" && SVG_HTML_INTEGRATION_POINTS.has(tagName)) return "html"
  if (own === "mathml" && MATHML_TEXT_INTEGRATION_POINTS.has(tagName)) return "html"
  if (own === "mathml" && MATHML_HTML_INTEGRATION_POINT_ENCODINGS.has(tagName)) return "html"

  return own
}

function vocabularyInside(ancestors: string[]): Vocabulary {
  return ancestors.reduce<Vocabulary>((surrounding, tagName) => contentVocabulary(tagName, elementVocabulary(tagName, surrounding)), "html")
}

class NoDeprecatedAttributesVisitor extends ElementStackVisitor {
  private openTag: { node: HTMLOpenTagNode | ERBOpenTagNode, tagName: string, vocabulary: Vocabulary } | null = null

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

  private enterOpenTag(node: HTMLOpenTagNode | ERBOpenTagNode, visitChildren: () => void): void {
    const surroundingTag = this.openTag
    const tagName = node.tag_name?.value
    const vocabulary = tagName ? this.vocabularyOf(tagName.toLowerCase()) : null

    this.openTag = tagName && vocabulary && !ELEMENT_LOOKUPS[vocabulary](tagName)?.isDeprecated ? { node, tagName, vocabulary } : null
    visitChildren()
    this.openTag = surroundingTag
  }

  /**
   * The vocabulary an element belongs to, or null when the places that render this file disagree.
   */
  private vocabularyOf(tagName: string): Vocabulary | null {
    const isOnStack = this.currentTagName === tagName
    const resolve = (ancestors: string[]) => elementVocabulary(tagName, vocabularyInside(isOnStack ? ancestors.slice(0, -1) : ancestors))

    const local = resolve(this.ancestorTagNames)

    for (const vocabulary of ["html", "svg", "mathml"] as const) {
      const { verdict } = this.placementAcrossCallers(ancestors => resolve(ancestors) === vocabulary)

      if (verdict === "always") return vocabulary
      if (verdict === "mixed") return null
    }

    return local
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
