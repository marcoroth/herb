import { ParserRule } from "../types.js"
import { BaseRuleVisitor, attributeNameLocation } from "../utils/rule-utils.js"
import { getAttributeValue, getTagLocalName, getAttribute } from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { HTMLAttributeNode, HTMLOpenTagNode, ParseResult } from "@herb-tools/core"

class NoAriaHiddenBodyVisitor extends BaseRuleVisitor {
  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    this.checkAriaHiddenOnBody(node)
    super.visitHTMLOpenTagNode(node)
  }

  private checkAriaHiddenOnBody(node: HTMLOpenTagNode): void {
    const tagName = getTagLocalName(node)

    if (tagName !== "body") return

    const attribute = getAttribute(node, "aria-hidden")

    if (attribute && this.hidesContent(attribute)) {
      this.addOffense(
        "The `aria-hidden` attribute should never be present on the `<body>` element, as it hides the entire document from assistive technology users.",
        attributeNameLocation(attribute),
      )
    }
  }

  private hidesContent(attribute: HTMLAttributeNode): boolean {
    const value = getAttributeValue(attribute)

    return value === null || value === "" || value === "true"
  }
}

export class HTMLNoAriaHiddenOnBodyRule extends ParserRule {
  static ruleName = "html-no-aria-hidden-on-body"
  static introducedIn = this.version("0.9.0")
  static defaultEnabledIn = this.version("0.9.0")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "warning"
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new NoAriaHiddenBodyVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
