import { BaseRuleVisitor, getMarkupContent, isInlineElement, isBlockElement, isKnownHTMLElement } from "../utils/rule-utils.js"
import { ParserRule } from "../types.js"
import { elementNamespace, isHTMLOpenTagNode } from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { HTMLConditionalElementNode, HTMLOpenTagNode, HTMLElementNode, MarkupContent, ParseResult } from "@herb-tools/core"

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

  private visitWithEmptyInlineStack(visitContent: () => void): void {
    const savedStack = this.inlineStack

    this.inlineStack = []
    visitContent()
    this.inlineStack = savedStack
  }

  private visitWithinContent(content: MarkupContent, visitContent: () => void): void {
    const surrounding = this.content

    this.content = content
    visitContent()
    this.content = surrounding
  }

  visitHTMLElementNode(node: HTMLElementNode): void {
    const { open_tag: openTag } = node
    const tagName = node.tag_name?.value.toLowerCase() ?? null
    const namespace = elementNamespace(tagName, this.content)

    this.visitWithinContent(getMarkupContent(node, this.content), () => {
      if (namespace !== "html") {
        this.visitWithEmptyInlineStack(() => super.visitHTMLElementNode(node))
      } else if (tagName && isHTMLOpenTagNode(openTag)) {
        this.visitHTMLNamespaceElement(node, openTag, tagName)
      } else {
        super.visitHTMLElementNode(node)
      }
    })
  }

  visitHTMLConditionalElementNode(node: HTMLConditionalElementNode): void {
    const { open_tag: openTag } = node

    if (!openTag) {
      super.visitHTMLConditionalElementNode(node)
      return
    }

    const namespace = elementNamespace(openTag.tag_name?.value ?? null, this.content)

    this.visitWithinContent(getMarkupContent(openTag, this.content), () => {
      if (namespace === "html") {
        super.visitHTMLConditionalElementNode(node)
      } else {
        this.visitWithEmptyInlineStack(() => super.visitHTMLConditionalElementNode(node))
      }
    })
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

    this.visitWithEmptyInlineStack(() => super.visitHTMLElementNode(node))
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
