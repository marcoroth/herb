import { BaseRuleVisitor, isInlineElement, isBlockElement, isKnownHTMLElement } from "../utils/rule-utils.js"
import { ParserRule } from "../types.js"
import { elementNamespace, getStaticAttributeValue, isHTMLOpenTagNode, markupContent } from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { HTMLOpenTagNode, HTMLElementNode, MarkupContent, ParseResult } from "@herb-tools/core"

// TODO: refactor using ElementStackVisitor
class BlockInsideInlineVisitor extends BaseRuleVisitor {
  private inlineStack: string[] = []
  private content: MarkupContent = "html"

  private getElementType(tagName: string): { isInline: boolean; isBlock: boolean; isUnknown: boolean } {
    const isInline = isInlineElement(tagName)
    const isBlock = isBlockElement(tagName)
    const isUnknown = !isKnownHTMLElement(tagName)

    return { isInline, isBlock, isUnknown }
  }

  private addOffenseMessage(tagName: string, isBlock: boolean, openTag: HTMLOpenTagNode): void {
    const parentInline = this.inlineStack[this.inlineStack.length - 1]
    const elementType = isBlock ? "Block-level" : "Unknown"

    this.addOffense(
      `${elementType} element \`<${tagName}>\` cannot be placed inside inline element \`<${parentInline}>\`.`,
      openTag.tag_name!.location,
    )
  }

  private visitInlineElement(node: HTMLElementNode, tagName: string): void {
    this.inlineStack.push(tagName)
    super.visitHTMLElementNode(node)
    this.inlineStack.pop()
  }

  private visitWithEmptyInlineStack(node: HTMLElementNode): void {
    const savedStack = [...this.inlineStack]
    this.inlineStack = []
    super.visitHTMLElementNode(node)
    this.inlineStack = savedStack
  }

  visitHTMLElementNode(node: HTMLElementNode): void {
    if (!isHTMLOpenTagNode(node.open_tag)) {
      super.visitHTMLElementNode(node)
      return
    }

    const tagName = node.open_tag.tag_name?.value.toLowerCase()

    if (!tagName) {
      super.visitHTMLElementNode(node)
      return
    }

    const surrounding = this.content
    const namespace = elementNamespace(tagName, surrounding)

    this.content = markupContent(tagName, namespace, getStaticAttributeValue(node, "encoding"))

    if (namespace === "html") {
      this.visitHTMLNamespaceElement(node, node.open_tag, tagName)
    } else {
      this.visitWithEmptyInlineStack(node)
    }

    this.content = surrounding
  }

  private visitHTMLNamespaceElement(node: HTMLElementNode, openTag: HTMLOpenTagNode, tagName: string): void {
    const { isInline, isBlock, isUnknown } = this.getElementType(tagName)

    if ((isBlock || isUnknown) && this.inlineStack.length > 0) {
      this.addOffenseMessage(tagName, isBlock, openTag)
    }

    if (isInline) {
      this.visitInlineElement(node, tagName)
      return
    }

    this.visitWithEmptyInlineStack(node)
  }
}

export class HTMLNoBlockInsideInlineRule extends ParserRule {
  static ruleName = "html-no-block-inside-inline"
  static introducedIn = this.version("0.4.0")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: false,
      severity: "error"
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new BlockInsideInlineVisitor(this.ruleName, context)
    visitor.visit(result.value)
    return visitor.offenses
  }
}
