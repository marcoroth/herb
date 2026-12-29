import { BaseRuleVisitor, decodeAttributeValue, decodeCharacterReferences, attributeValueLocation, tagNameLocation, locationFromContentRange, locationSpansContent } from "../utils/rule-utils.js"
import { getAttribute, getStaticAttributeValue, getTagLocalName, hasDynamicOutput, isERBCommentNode, isERBContentNode, isERBEndNode, isERBNode, isERBOpenTagNode, isHTMLElementNode, isHTMLTextNode, isLiteralNode, Location } from "@herb-tools/core"

import { ParserRule } from "../types.js"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { HTMLElementNode, HTMLTextNode, LiteralNode, Node, ParseResult, ParserOptions } from "@herb-tools/core"

const BANNED_GENERIC_TEXT = [
  "read more",
  "learn more",
  "click here",
  "more",
  "link",
  "here",
]

const NON_RENDERED_ELEMENTS = new Set(["script", "style", "template"])

function stripText(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}_]+/gu, " ").trim()
}

function isBannedText(text: string): boolean {
  return BANNED_GENERIC_TEXT.includes(stripText(text))
}

function containsText(label: string, text: string): boolean {
  return ` ${stripText(label)} `.includes(` ${stripText(text)} `)
}

interface LinkText {
  source: string
  text: string
}

function hasDynamicText(nodes: Node[]): boolean {
  return hasDynamicOutput(nodes) || nodes.some(node => isERBNode(node) && !isERBContentNode(node) && !isERBCommentNode(node))
}

function isHiddenElement(node: HTMLElementNode): boolean {
  if (NON_RENDERED_ELEMENTS.has(getTagLocalName(node))) return true
  if (getAttribute(node, "hidden")) return true

  return getStaticAttributeValue(node, "aria-hidden")?.trim().toLowerCase() === "true"
}

function decodesTextContent(node: HTMLElementNode): boolean {
  return !isERBOpenTagNode(node.open_tag) || isERBEndNode(node.close_tag)
}

function getStaticLinkText(element: HTMLElementNode, isRenderedPage: boolean): LinkText | null {
  if (hasDynamicText(element.body)) return null

  const decode = !isRenderedPage && decodesTextContent(element)
  const linkText: LinkText = { source: "", text: "" }

  for (const node of element.body) {
    if (isHTMLTextNode(node) || isLiteralNode(node)) {
      linkText.source += node.content
      linkText.text += decode ? decodeCharacterReferences(node.content) : node.content
    } else if (isHTMLElementNode(node) && !isHiddenElement(node)) {
      const elementText = getStaticLinkText(node, isRenderedPage)

      if (elementText === null) return null

      linkText.source += elementText.source
      linkText.text += elementText.text
    }
  }

  return linkText
}

function visibleTextNodes(element: HTMLElementNode): (HTMLTextNode | LiteralNode)[] {
  return element.body.flatMap(node => {
    if (isHTMLElementNode(node)) return isHiddenElement(node) ? [] : visibleTextNodes(node)
    if (isHTMLTextNode(node) || isLiteralNode(node)) return node.content.trim() ? [node] : []

    return []
  })
}

function linkTextLocation(element: HTMLElementNode): Location {
  const nodes = visibleTextNodes(element)
  const [first] = nodes
  const last = nodes[nodes.length - 1]

  if (!first || !nodes.every(node => locationSpansContent(node.location, node.content))) return tagNameLocation(element)

  const leading = first.content.length - first.content.trimStart().length

  return new Location(
    locationFromContentRange(first.location.start, first.content, leading, 0).start,
    locationFromContentRange(last.location.start, last.content, last.content.trimEnd().length, 0).end,
  )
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

    const linkText = getStaticLinkText(node, this.context.environment === "browser")

    if (!linkText || !isBannedText(linkText.text)) return

    const labelledBy = getAriaAttributeValue(node, "aria-labelledby")

    if (labelledBy === null || labelledBy?.trim()) return

    const sourceLabel = getAriaAttributeValue(node, "aria-label")

    if (sourceLabel === null) return

    const labelAttribute = getAttribute(node, "aria-label")
    const label = labelAttribute && sourceLabel ? decodeAttributeValue(sourceLabel, labelAttribute) : ""

    if (label.trim()) {
      if (!containsText(label, linkText.text)) {
        this.addOffense(this.labelMismatchMessage(linkText.source.trim()), attributeValueLocation(labelAttribute!))
        return
      }

      if (!isBannedText(label)) return
    }

    this.addOffense(this.genericTextMessage(linkText.source.trim()), linkTextLocation(node))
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
