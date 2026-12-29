import { ParserRule } from "../types.js"
import { BaseRuleVisitor } from "../utils/rule-utils.js"

import { hasAttribute, hasDynamicAttributeName, getAttributes, getAttributeName, getStaticAttributeValue, getTagLocalName, isERBNode, isHTMLElementNode, isHTMLOpenTagNode } from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { HTMLElementNode, ParseResult, ParserOptions } from "@herb-tools/core"

class SvgHasAccessibleTextVisitor extends BaseRuleVisitor {
  visitHTMLElementNode(node: HTMLElementNode): void {
    this.checkSVGElement(node)
    super.visitHTMLElementNode(node)
  }

  private checkSVGElement(node: HTMLElementNode): void {
    const tagName = getTagLocalName(node)

    if (tagName !== "svg") return
    if (this.hasAriaHidden(node)) return
    if (this.hasPresentationalRole(node)) return

    if (hasAttribute(node, "aria-label")) return
    if (hasAttribute(node, "aria-labelledby")) return
    if (this.hasDirectTitleChild(node)) return

    this.addOffense(
      "`<svg>` must have accessible text. Set `aria-label`, or `aria-labelledby`, or nest a `<title>` element. If the `<svg>` is decorative, hide it with `aria-hidden=\"true\"`.",
      node.tag_name!.location,
    )
  }

  private hasAriaHidden(node: HTMLElementNode): boolean {
    if (!hasAttribute(node, "aria-hidden")) return false

    const value = getStaticAttributeValue(node, "aria-hidden")
    if (value === null) return true

    return value === "true"
  }

  private hasPresentationalRole(node: HTMLElementNode): boolean {
    if (this.hasERBInOpenTag(node)) return false
    if (hasAttribute(node, "tabindex")) return false
    if (this.hasFocusableTrue(node)) return false
    if (this.hasAriaAttribute(node)) return false

    const role = getStaticAttributeValue(node, "role")
    if (!role) return false

    const firstRole = role.split(/[\t\n\f\r ]+/).find(token => token !== "")?.toLowerCase()

    return firstRole === "presentation" || firstRole === "none"
  }

  private hasERBInOpenTag(node: HTMLElementNode): boolean {
    if (!isHTMLOpenTagNode(node.open_tag)) return false

    return node.open_tag.children.some(child => isERBNode(child))
  }

  private hasFocusableTrue(node: HTMLElementNode): boolean {
    if (!hasAttribute(node, "focusable")) return false

    const value = getStaticAttributeValue(node, "focusable")
    if (value === null) return true

    return value.toLowerCase() === "true"
  }

  private hasAriaAttribute(node: HTMLElementNode): boolean {
    return getAttributes(node).some(attribute => {
      if (hasDynamicAttributeName(attribute)) return true

      return getAttributeName(attribute)?.toLowerCase().startsWith("aria-")
    })
  }

  private hasDirectTitleChild(node: HTMLElementNode): boolean {
    const children = node.body ?? []

    return children.some(child => isHTMLElementNode(child) && getTagLocalName(child) === "title")
  }
}

export class A11ySVGHasAccessibleTextRule extends ParserRule {
  static ruleName = "a11y-svg-has-accessible-text"
  static introducedIn = this.version("0.10.2")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: false,
      severity: "warning"
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      action_view_helpers: true
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new SvgHasAccessibleTextVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
