import { BaseRuleVisitor } from "../utils/rule-utils.js"
import { CHARACTER_REFERENCE_PATTERN, getAttribute, getNamedCharacterReference, getStaticAttributeValue, getTagLocalName, hasDynamicOutput, isERBOpenTagNode, isHTMLElementNode, isHTMLTextNode, isLiteralNode } from "@herb-tools/core"

import { ParserRule } from "../types.js"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { HTMLElementNode, Node, ParseResult, ParserOptions } from "@herb-tools/core"

const BANNED_GENERIC_TEXT = [
  "read more",
  "learn more",
  "click here",
  "more",
  "link",
  "here",
]

function stripText(text: string): string {
  return text.toLowerCase().replace(/\W+/g, " ").trim()
}

function isBannedText(text: string): boolean {
  return BANNED_GENERIC_TEXT.includes(stripText(text))
}

function containsText(label: string, text: string): boolean {
  return ` ${stripText(label)} `.includes(` ${stripText(text)} `)
}

function decodeCodePoint(codePoint: number): string {
  if (codePoint === 0 || codePoint > 0x10ffff || (codePoint >= 0xd800 && codePoint <= 0xdfff)) {
    return "�"
  }

  return String.fromCodePoint(codePoint)
}

function decodeCharacterReferences(text: string): string {
  return text.replace(CHARACTER_REFERENCE_PATTERN, (reference: string, hex?: string, decimal?: string, name?: string) => {
    if (hex) return decodeCodePoint(parseInt(hex, 16))
    if (decimal) return decodeCodePoint(parseInt(decimal, 10))

    return (name && getNamedCharacterReference(name)?.characters) ?? reference
  })
}

function getStaticTextContent(nodes: Node[]): string | null {
  if (hasDynamicOutput(nodes)) return null

  let text = ""

  for (const node of nodes) {
    if (isHTMLTextNode(node) || isLiteralNode(node)) {
      text += node.content
    } else if (isHTMLElementNode(node)) {
      const elementText = getStaticTextContent(node.body)

      if (elementText === null) return null

      text += elementText
    }
  }

  return text
}

function getAriaAttributeValue(node: HTMLElementNode, attributeName: string): string | null | undefined {
  const attribute = getAttribute(node, attributeName)

  if (!attribute) return undefined
  if (!attribute.value) return ""

  return getStaticAttributeValue(attribute)
}

class AvoidGenericLinkTextVisitor extends BaseRuleVisitor {
  visitHTMLElementNode(node: HTMLElementNode): void {
    this.checkLinkElement(node)
    super.visitHTMLElementNode(node)
  }

  private checkLinkElement(node: HTMLElementNode): void {
    if (getTagLocalName(node) !== "a") return

    const sourceText = getStaticTextContent(node.body)

    if (sourceText === null) return

    const isMarkup = !isERBOpenTagNode(node.open_tag)
    const decode = (value: string) => isMarkup ? decodeCharacterReferences(value) : value
    const text = decode(sourceText)

    if (!isBannedText(text)) return

    const labelledBy = getAriaAttributeValue(node, "aria-labelledby")

    if (labelledBy === null || labelledBy?.trim()) return

    const sourceLabel = getAriaAttributeValue(node, "aria-label")

    if (sourceLabel === null) return

    const label = sourceLabel === undefined ? "" : decode(sourceLabel)

    if (label.trim()) {
      if (!containsText(label, text)) {
        this.addOffense(this.labelMismatchMessage(sourceText.trim()), node.location)
        return
      }

      if (!isBannedText(label)) return
    }

    this.addOffense(this.genericTextMessage(sourceText.trim()), node.location)
  }

  private genericTextMessage(text: string): string {
    return `Avoid using generic link text such as "${text}". Screen reader users often navigate by links, and generic text like "Read more", "Learn more", "Click here", "More", "Link", or "Here" is not meaningful out of context.`
  }

  private labelMismatchMessage(text: string): string {
    return `The \`aria-label\` of a link with generic text such as "${text}" should contain that text. Speech input users activate links by saying the visible text, so WCAG 2.5.3 (Label in Name) requires the accessible name to include it.`
  }
}

export class A11yAvoidGenericLinkTextRule extends ParserRule {
  static ruleName = "a11y-avoid-generic-link-text"
  static introducedIn = this.version("0.10.2")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: false,
      severity: "warning"
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      action_view_helpers: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new AvoidGenericLinkTextVisitor(this.ruleName, context)
    visitor.visit(result.value)
    return visitor.offenses
  }
}
