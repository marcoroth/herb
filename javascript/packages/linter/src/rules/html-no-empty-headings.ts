import { ParserRule } from "../types.js"
import { BaseRuleVisitor, HEADING_TAGS, LABEL_ATTRIBUTES, hasAccessibleContent, hasNonBlankValue } from "../utils/rule-utils.js"
import { getAttribute, getStaticAttributeValue, getTagLocalName } from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { HTMLElementNode, ParseResult } from "@herb-tools/core"

class NoEmptyHeadingsVisitor extends BaseRuleVisitor {
  visitHTMLElementNode(node: HTMLElementNode): void {
    const tagName = getTagLocalName(node)
    if (tagName === "template") return

    this.checkHeadingElement(node)
    super.visitHTMLElementNode(node)
  }

  private checkHeadingElement(node: HTMLElementNode): void {
    const tagName = getTagLocalName(node)
    if (!tagName) return

    const isStandardHeading = HEADING_TAGS.has(tagName)
    const isAriaHeading = this.hasHeadingRole(node)

    if (!isStandardHeading && !isAriaHeading) {
      return
    }

    if (this.isEmptyHeading(node)) {
      const elementDescription = isStandardHeading
        ? `\`<${tagName}>\``
        : `\`<${tagName} role="heading">\``

      this.addOffense(
        `Heading element ${elementDescription} must not be empty. Provide accessible text content for screen readers and SEO.`,
        node.location,
      )
    }
  }

  private isEmptyHeading(node: HTMLElementNode): boolean {
    if (LABEL_ATTRIBUTES.some(name => hasNonBlankValue(getAttribute(node, name)))) return false

    return !hasAccessibleContent(node.body)
  }

  private hasHeadingRole(node: HTMLElementNode): boolean {
    return getStaticAttributeValue(node, "role") === "heading"
  }
}

export class HTMLNoEmptyHeadingsRule extends ParserRule {
  static ruleName = "html-no-empty-headings"
  static introducedIn = this.version("0.4.0")
  static defaultEnabledIn = this.version("0.4.0")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "warning",
      environments: ["cli", "browser"],
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new NoEmptyHeadingsVisitor(this.ruleName, context)
    visitor.visit(result.value)
    return visitor.offenses
  }
}
