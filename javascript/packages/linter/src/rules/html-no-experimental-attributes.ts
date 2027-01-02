import { ParserRule } from "../types.js"
import { BaseRuleVisitor, attributeNameLocation, getConditionalStatements, getMarkupContent } from "../utils/rule-utils.js"

import {
  elementNamespace,
  getAttributeName,
  getHTMLAttribute,
  getHTMLElement,
  getMathMLAttribute,
  getMathMLElement,
  getSVGAttribute,
  getSVGElement,
  getTagLocalName,
} from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type {
  ERBOpenTagNode,
  HTMLAttributeNode,
  HTMLCloseTagNode,
  HTMLConditionalElementNode,
  HTMLConditionalOpenTagNode,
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

interface UnpairedTag {
  tagName: string
  surrounding: MarkupContent
}

class NoExperimentalAttributesVisitor extends BaseRuleVisitor {
  private content: MarkupContent = "html"
  private openTag: HTMLOpenTagNode | ERBOpenTagNode | null = null
  private unpairedTags: UnpairedTag[] = []

  visitHTMLElementNode(node: HTMLElementNode): void {
    const surrounding = this.content

    this.restoringContent(() => {
      this.visit(node.open_tag)

      this.content = getMarkupContent(node, surrounding)
      this.visitAll(node.body)
    })
  }

  visitHTMLConditionalElementNode(node: HTMLConditionalElementNode): void {
    const surrounding = this.content

    this.restoringContent(() => {
      this.visitAll(node.open_conditional?.statements ?? [])

      this.content = node.open_tag ? getMarkupContent(node.open_tag, surrounding) : surrounding
      this.visitAll(node.body)
    })
  }

  /**
   * The tags inside a conditional open tag aren't paired to elements.
   */
  visitHTMLConditionalOpenTagNode(node: HTMLConditionalOpenTagNode): void {
    for (const statements of getConditionalStatements(node)) {
      this.restoringContent(() => this.visitAll(statements))
    }
  }

  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    this.visitOpenTag(node)

    this.unpairedTags = [...this.unpairedTags, { tagName: getTagLocalName(node), surrounding: this.content }]
    this.content = getMarkupContent(node, this.content)
  }

  visitHTMLCloseTagNode(node: HTMLCloseTagNode): void {
    const index = this.unpairedTags.map(({ tagName }) => tagName).lastIndexOf(getTagLocalName(node))

    if (index === -1) return

    this.content = this.unpairedTags[index].surrounding
    this.unpairedTags = this.unpairedTags.slice(0, index)
  }

  visitERBOpenTagNode(node: ERBOpenTagNode): void {
    this.visitOpenTag(node)
  }

  visitHTMLAttributeNode(node: HTMLAttributeNode): void {
    this.checkAttribute(node)
    super.visitHTMLAttributeNode(node)
  }

  private restoringContent(visitNodes: () => void): void {
    const { content, unpairedTags } = this

    visitNodes()
    this.content = content
    this.unpairedTags = unpairedTags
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
