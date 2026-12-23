import { ParserRule } from "../types.js"
import { BaseRuleVisitor, HEADING_TAGS, decodeAttributeValue, decodeCharacterReferences, getRoleToken } from "../utils/rule-utils.js"

import { Visitor, getAttribute, getStaticAttributeValue, getTagLocalName, getTokenList, hasStaticAttributeValue, isERBOutputNode } from "@herb-tools/core"

import type { ERBNode, HTMLAttributeNode, HTMLCommentNode, HTMLElementNode, HTMLTextNode, LiteralNode, ParseResult, ParserOptions, RubyLiteralNode } from "@herb-tools/core"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"

const LABEL_ATTRIBUTES = ["aria-label", "aria-labelledby"] as const
const NON_RENDERED_ELEMENTS = new Set(["script", "style", "template"])

function getDecodedValue(attribute: HTMLAttributeNode): string {
  return decodeAttributeValue(getStaticAttributeValue(attribute) ?? "", attribute)
}

function hasValue(attribute: HTMLAttributeNode | null): boolean {
  if (!attribute?.value) return false
  if (!hasStaticAttributeValue(attribute)) return true

  return getDecodedValue(attribute).trim() !== ""
}

function isHiddenElement(node: HTMLElementNode): boolean {
  if (NON_RENDERED_ELEMENTS.has(getTagLocalName(node))) return true
  if (getAttribute(node, "hidden")) return true

  return getStaticAttributeValue(node, "aria-hidden")?.trim().toLowerCase() === "true"
}

class AccessibleContentVisitor extends Visitor {
  hasAccessibleContent = false

  visitHTMLElementNode(node: HTMLElementNode): void {
    if (isHiddenElement(node)) return

    const isNamedImage = getTagLocalName(node) === "img" && hasValue(getAttribute(node, "alt"))

    if (isNamedImage || LABEL_ATTRIBUTES.some(name => hasValue(getAttribute(node, name)))) {
      this.hasAccessibleContent = true
      return
    }

    this.visitAll(node.body)
  }

  visitHTMLTextNode(node: HTMLTextNode): void {
    this.checkText(decodeCharacterReferences(node.content))
  }

  visitLiteralNode(node: LiteralNode): void {
    this.checkText(node.content)
  }

  visitRubyLiteralNode(_node: RubyLiteralNode): void {
    this.hasAccessibleContent = true
  }

  visitERBNode(node: ERBNode): void {
    if (isERBOutputNode(node)) {
      this.hasAccessibleContent = true
    }
  }

  visitHTMLCommentNode(_node: HTMLCommentNode): void {}

  private checkText(content: string): void {
    if (content.trim() !== "") {
      this.hasAccessibleContent = true
    }
  }
}

class NoHeadingLabelOverrideVisitor extends BaseRuleVisitor {
  visitHTMLElementNode(node: HTMLElementNode): void {
    this.checkElement(node)
    super.visitHTMLElementNode(node)
  }

  private checkElement(node: HTMLElementNode): void {
    const tagName = getTagLocalName(node)
    if (!tagName) return

    const isHeadingElement = HEADING_TAGS.has(tagName)
    const role = getRoleToken(getAttribute(node, "role"))

    if (role !== "heading" && !(isHeadingElement && role === undefined)) return

    const labels = LABEL_ATTRIBUTES.filter(name => this.overridesContent(node, name))

    if (labels.length === 0) return
    if (!this.hasAccessibleContent(node)) return

    const element = isHeadingElement ? `<${tagName}>` : `<${tagName} role="heading">`

    for (const name of labels) {
      this.addOffense(
        `The \`${name}\` attribute on \`${element}\` replaces the heading's content for assistive technologies. Use visible text content instead.`,
        getAttribute(node, name)!.location,
      )
    }
  }

  private overridesContent(node: HTMLElementNode, name: typeof LABEL_ATTRIBUTES[number]): boolean {
    const attribute = getAttribute(node, name)

    if (!hasValue(attribute)) return false
    if (name === "aria-label") return true

    return !this.mayReferenceItself(node, attribute!)
  }

  private mayReferenceItself(node: HTMLElementNode, labelledBy: HTMLAttributeNode): boolean {
    const id = getAttribute(node, "id")

    if (!id || !hasValue(id)) return false
    if (!hasStaticAttributeValue(id) || !hasStaticAttributeValue(labelledBy)) return true

    return getTokenList(getDecodedValue(labelledBy)).includes(getDecodedValue(id))
  }

  private hasAccessibleContent(node: HTMLElementNode): boolean {
    if (isHiddenElement(node)) return false

    const visitor = new AccessibleContentVisitor()

    visitor.visitAll(node.body)

    return visitor.hasAccessibleContent
  }
}

export class A11yNoHeadingLabelOverrideRule extends ParserRule {
  static ruleName = "a11y-no-heading-label-override"
  static introducedIn = this.version("unreleased")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: false,
      severity: "warning",
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      action_view_helpers: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new NoHeadingLabelOverrideVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
