import { ParserRule } from "../types.js"
import { BaseRuleVisitor, attributeNameLocation } from "../utils/rule-utils.js"

import {
  MATHML_HTML_INTEGRATION_POINT_ENCODINGS,
  MATHML_TEXT_INTEGRATION_POINTS,
  SVG_HTML_INTEGRATION_POINTS,
  getAttributeName,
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
  ERBIfNode,
  ERBOpenTagNode,
  ERBUnlessNode,
  HTMLAttributeNode,
  HTMLConditionalElementNode,
  HTMLElementNode,
  HTMLOpenTagNode,
  ParseResult,
  ParserOptions,
} from "@herb-tools/core"

type Vocabulary = "html" | "svg" | "mathml"

const LOOKUPS = {
  html: { label: "", getElement: getHTMLElement, getAttribute: getHTMLAttribute },
  svg: { label: "SVG ", getElement: getSVGElement, getAttribute: getSVGAttribute },
  mathml: { label: "MathML ", getElement: getMathMLElement, getAttribute: getMathMLAttribute },
}

class NoExperimentalAttributesVisitor extends BaseRuleVisitor {
  private vocabulary: Vocabulary = "html"
  private openTag: HTMLOpenTagNode | ERBOpenTagNode | null = null

  visitHTMLElementNode(node: HTMLElementNode): void {
    const surrounding = this.vocabulary

    this.visit(node.open_tag)

    this.vocabulary = this.contentVocabulary(node, surrounding)
    this.visitAll(node.body)

    this.vocabulary = surrounding
  }

  visitHTMLConditionalElementNode(node: HTMLConditionalElementNode): void {
    const surrounding = this.vocabulary

    this.visitOpenConditional(node.open_conditional)

    this.vocabulary = node.open_tag ? this.contentVocabulary(node.open_tag, surrounding) : surrounding
    this.visitAll(node.body)

    this.vocabulary = surrounding
  }

  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    this.visitOpenTag(node)
  }

  visitERBOpenTagNode(node: ERBOpenTagNode): void {
    this.visitOpenTag(node)
  }

  visitHTMLAttributeNode(node: HTMLAttributeNode): void {
    this.checkAttribute(node)
    super.visitHTMLAttributeNode(node)
  }

  private visitOpenConditional(node: ERBIfNode | ERBUnlessNode | null): void {
    for (const statement of node?.statements ?? []) {
      this.visit(statement)

      if (isHTMLOpenTagNode(statement)) {
        this.vocabulary = this.contentVocabulary(statement, this.vocabulary)
      }
    }
  }

  private visitOpenTag(node: HTMLOpenTagNode | ERBOpenTagNode): void {
    this.openTag = node
    this.visitChildNodes(node)
    this.openTag = null
  }

  private checkAttribute(node: HTMLAttributeNode): void {
    const tagName = this.openTag?.tag_name?.value
    const attributeName = getAttributeName(node)

    if (!tagName || !attributeName) return

    const { label, getElement, getAttribute } = LOOKUPS[this.elementVocabulary(tagName.toLowerCase(), this.vocabulary)]
    const element = getElement(tagName)

    if (!element) return

    const attribute = getAttribute(tagName, attributeName)

    if (!attribute?.isExperimental) return

    this.addOffense(
      `The \`${attribute.name}\` attribute on ${label}\`<${element.name}>\` is experimental. It may not work in every browser and can still change or be removed. Remove it, or make sure the page also works without it.`,
      attributeNameLocation(node),
    )
  }

  private elementVocabulary(tagName: string, surrounding: Vocabulary): Vocabulary {
    if (surrounding === "svg" || tagName === "svg") return "svg"
    if (tagName === "math") return "mathml"

    return surrounding
  }

  private contentVocabulary(node: HTMLElementNode | HTMLOpenTagNode, surrounding: Vocabulary): Vocabulary {
    const tagName = node.tag_name?.value.toLowerCase() ?? ""
    const vocabulary = this.elementVocabulary(tagName, surrounding)

    if (vocabulary === "svg" && SVG_HTML_INTEGRATION_POINTS.has(tagName)) return "html"
    if (vocabulary === "mathml" && this.isMathMLIntegrationPoint(node, tagName)) return "html"

    return vocabulary
  }

  private isMathMLIntegrationPoint(node: HTMLElementNode | HTMLOpenTagNode, tagName: string): boolean {
    if (MATHML_TEXT_INTEGRATION_POINTS.has(tagName)) return true

    const encodings = MATHML_HTML_INTEGRATION_POINT_ENCODINGS.get(tagName)

    if (!encodings) return false

    const encoding = getStaticAttributeValue(node, "encoding")?.toLowerCase()

    return encoding !== undefined && encodings.includes(encoding)
  }
}

export class HTMLNoExperimentalAttributesRule extends ParserRule {
  static ruleName = "html-no-experimental-attributes"
  static introducedIn = this.version("unreleased")
  static defaultEnabledIn = this.version("unreleased")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "info",
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      action_view_helpers: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new NoExperimentalAttributesVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
