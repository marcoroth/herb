import { ParserRule } from "../types.js"
import { BaseRuleVisitor, HEADING_TAGS, LABEL_ATTRIBUTES, getDecodedAttributeValue, getRoleToken, hasAccessibleContent, hasNonBlankValue, isHiddenFromAccessibilityTree } from "../utils/rule-utils.js"

import { getAttribute, getTagLocalName, getTokenList, hasStaticAttributeValue } from "@herb-tools/core"

import type { HTMLAttributeNode, HTMLElementNode, ParseResult, ParserOptions } from "@herb-tools/core"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"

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
    if (isHiddenFromAccessibilityTree(node) || !hasAccessibleContent(node.body)) return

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

    if (!hasNonBlankValue(attribute)) return false
    if (name === "aria-label") return true

    return !this.mayReferenceItself(node, attribute!)
  }

  private mayReferenceItself(node: HTMLElementNode, labelledBy: HTMLAttributeNode): boolean {
    const id = getAttribute(node, "id")

    if (!id || !hasNonBlankValue(id)) return false
    if (!hasStaticAttributeValue(id) || !hasStaticAttributeValue(labelledBy)) return true

    return getTokenList(getDecodedAttributeValue(labelledBy)).includes(getDecodedAttributeValue(id))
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
