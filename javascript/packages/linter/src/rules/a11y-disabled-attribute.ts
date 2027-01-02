import { getTagLocalName, getAttribute } from "@herb-tools/core"

import { BaseRuleVisitor, attributeNameLocation, elementsWithAttribute } from "../utils/rule-utils.js"
import { ParserRule } from "../types.js"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { HTMLOpenTagNode, ParseResult } from "@herb-tools/core"

// TODO: remove `task-lists` (https://github.com/github/task-lists-element) and make the allowed elements configurable once https://github.com/marcoroth/herb/issues/1204 lands
const VALID_DISABLED_TAGS = new Set([...elementsWithAttribute("disabled"), "task-lists"])

class DisabledAttributeVisitor extends BaseRuleVisitor {
  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    this.checkDisabledAttribute(node)
    super.visitHTMLOpenTagNode(node)
  }

  private checkDisabledAttribute(node: HTMLOpenTagNode): void {
    const attribute = getAttribute(node, "disabled")
    if (!attribute) return

    const tagName = getTagLocalName(node)
    if (!tagName) return
    if (VALID_DISABLED_TAGS.has(tagName)) return

    this.addOffense(
      `The \`disabled\` attribute is only valid on ${[...VALID_DISABLED_TAGS].join(", ")}.`,
      attributeNameLocation(attribute),
    )
  }
}

export class A11yDisabledAttributeRule extends ParserRule {
  static ruleName = "a11y-disabled-attribute"
  static introducedIn = this.version("0.10.2")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: false,
      severity: "warning"
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new DisabledAttributeVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
