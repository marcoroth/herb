import { ParserRule } from "../types.js"
import { BaseRuleVisitor, HEADING_TAGS, LABEL_ATTRIBUTES, attributeNameLocation, getDecodedAttributeValue, getElementBranches, getElementsInConditionalOpenTag, getIdReferences, getRoleToken, hasAccessibleContent, hasNonBlankValue, isHiddenFromAccessibilityTree } from "../utils/rule-utils.js"

import { getAttribute, getTagLocalName, hasStaticAttributeValue } from "@herb-tools/core"

import type { HTMLAttributeNode, HTMLConditionalOpenTagNode, HTMLElementNode, HTMLOpenTagNode, Node, ParseResult, ParserOptions } from "@herb-tools/core"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"

class NoHeadingLabelOverrideVisitor extends BaseRuleVisitor {
  visitHTMLElementNode(node: HTMLElementNode): void {
    const branches = getElementBranches(node).filter(({ container }) => !isHiddenFromAccessibilityTree(container))

    for (const { container, body } of [...branches, ...getElementsInConditionalOpenTag(node)]) {
      this.checkHeading(container, body)
    }

    if (branches.length === 0) return

    super.visitHTMLElementNode(node)
  }

  visitHTMLConditionalOpenTagNode(_node: HTMLConditionalOpenTagNode): void {}

  private checkHeading(node: HTMLElementNode | HTMLOpenTagNode, body: Node[]): void {
    const tagName = getTagLocalName(node)
    if (!tagName) return

    const isHeadingElement = HEADING_TAGS.has(tagName)
    const role = getRoleToken(getAttribute(node, "role"))

    if (role !== "heading" && !(isHeadingElement && role === undefined)) return

    const labels = LABEL_ATTRIBUTES.filter(name => this.overridesContent(node, name))

    if (labels.length === 0) return
    if (!hasAccessibleContent(body)) return

    const element = isHeadingElement ? `<${tagName}>` : `<${tagName} role="heading">`

    for (const name of labels) {
      this.addOffense(
        `The \`${name}\` attribute on \`${element}\` replaces the heading's content for assistive technologies. Use visible text content instead.`,
        attributeNameLocation(getAttribute(node, name)!),
      )
    }
  }

  private overridesContent(node: HTMLElementNode | HTMLOpenTagNode, name: typeof LABEL_ATTRIBUTES[number]): boolean {
    const attribute = getAttribute(node, name)

    if (!hasNonBlankValue(attribute)) return false
    if (name === "aria-label") return true

    return !this.mayReferenceItself(node, attribute!)
  }

  private mayReferenceItself(node: HTMLElementNode | HTMLOpenTagNode, labelledBy: HTMLAttributeNode): boolean {
    const id = getAttribute(node, "id")

    if (!id || !hasNonBlankValue(id)) return false
    if (!hasStaticAttributeValue(id) || !hasStaticAttributeValue(labelledBy)) return true

    return getIdReferences(labelledBy).includes(getDecodedAttributeValue(id))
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
      prism_nodes: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new NoHeadingLabelOverrideVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
