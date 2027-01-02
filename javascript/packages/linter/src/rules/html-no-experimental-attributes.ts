import { ParserRule } from "../types.js"
import { BaseRuleVisitor, attributeNameLocation } from "../utils/rule-utils.js"

import {
  elementNamespace,
  getAttributeName,
  getHTMLAttribute,
  getHTMLElement,
  getMathMLAttribute,
  getMathMLElement,
  getSVGAttribute,
  getSVGElement,
  getStaticAttributeValue,
  isHTMLOpenTagNode,
  markupContent,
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
  MarkupContent,
  ParseResult,
  ParserOptions,
} from "@herb-tools/core"

const LOOKUPS = {
  html: { label: "", getElement: getHTMLElement, getAttribute: getHTMLAttribute },
  svg: { label: "SVG ", getElement: getSVGElement, getAttribute: getSVGAttribute },
  mathml: { label: "MathML ", getElement: getMathMLElement, getAttribute: getMathMLAttribute },
}

class NoExperimentalAttributesVisitor extends BaseRuleVisitor {
  private content: MarkupContent = "html"
  private openTag: HTMLOpenTagNode | ERBOpenTagNode | null = null

  visitHTMLElementNode(node: HTMLElementNode): void {
    const surrounding = this.content

    this.visit(node.open_tag)

    this.content = this.contentOf(node, surrounding)
    this.visitAll(node.body)

    this.content = surrounding
  }

  visitHTMLConditionalElementNode(node: HTMLConditionalElementNode): void {
    const surrounding = this.content

    this.visitOpenConditional(node.open_conditional)

    this.content = node.open_tag ? this.contentOf(node.open_tag, surrounding) : surrounding
    this.visitAll(node.body)

    this.content = surrounding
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
        this.content = this.contentOf(statement, this.content)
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

    const { label, getElement, getAttribute } = LOOKUPS[elementNamespace(tagName, this.content)]
    const element = getElement(tagName)

    if (!element) return

    const attribute = getAttribute(tagName, attributeName)

    if (!attribute?.isExperimental) return

    this.addOffense(
      `The \`${attribute.name}\` attribute on ${label}\`<${element.name}>\` is experimental. It may not work in every browser and can still change or be removed. Remove it, or make sure the page also works without it.`,
      attributeNameLocation(node),
    )
  }

  private contentOf(node: HTMLElementNode | HTMLOpenTagNode, surrounding: MarkupContent): MarkupContent {
    const tagName = node.tag_name?.value ?? null

    return markupContent(tagName, elementNamespace(tagName, surrounding), getStaticAttributeValue(node, "encoding"))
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
