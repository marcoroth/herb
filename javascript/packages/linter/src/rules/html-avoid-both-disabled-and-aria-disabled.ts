import { ParserRule } from "../types.js"
import { BaseRuleVisitor, attributeNameLocation } from "../utils/rule-utils.js"
import { isHTMLAttributeValueNode, isERBContentNode, getAttributes, findAttributeByName, hasAttribute, getTagLocalName, getAttribute } from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { HTMLOpenTagNode, ParseResult } from "@herb-tools/core"

const ELEMENTS_WITH_NATIVE_DISABLED_ATTRIBUTE_SUPPORT = new Set([
  "button", "fieldset", "input", "optgroup", "option", "select", "textarea"
])

class AvoidBothDisabledAndAriaDisabledVisitor extends BaseRuleVisitor {
  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    this.checkElement(node)
    super.visitHTMLOpenTagNode(node)
  }

  private checkElement(node: HTMLOpenTagNode): void {
    const tagName = getTagLocalName(node)

    if (!tagName || !ELEMENTS_WITH_NATIVE_DISABLED_ATTRIBUTE_SUPPORT.has(tagName)) {
      return
    }

    const hasDisabled = hasAttribute(node, "disabled")
    const ariaDisabled = getAttribute(node, "aria-disabled")

    if ((hasDisabled && this.hasERBContent(node, "disabled")) || (ariaDisabled && this.hasERBContent(node, "aria-disabled"))) {
      return
    }

    if (hasDisabled && ariaDisabled) {
      this.addOffense(
        "aria-disabled may be used in place of native HTML disabled to allow tab-focus on an otherwise ignored element. Setting both attributes is contradictory and confusing. Choose either disabled or aria-disabled, not both.",
        attributeNameLocation(ariaDisabled),
      )
    }
  }

  private hasERBContent(node: HTMLOpenTagNode, attributeName: string): boolean {
    const attributes = getAttributes(node)

    const attribute = findAttributeByName(attributes, attributeName)
    if (!attribute) return false

    const valueNode = attribute.value
    if (!isHTMLAttributeValueNode(valueNode)) return false
    if (!valueNode.children) return false

    return valueNode.children.some(isERBContentNode)
  }
}

export class HTMLAvoidBothDisabledAndAriaDisabledRule extends ParserRule {
  static ruleName = "html-avoid-both-disabled-and-aria-disabled"
  static introducedIn = this.version("0.6.0")
  static defaultEnabledIn = this.version("0.6.0")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "warning"
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new AvoidBothDisabledAndAriaDisabledVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
