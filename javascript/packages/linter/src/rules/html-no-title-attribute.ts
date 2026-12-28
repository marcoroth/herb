import { ParserRule } from "../types.js"
import { BaseRuleVisitor, attributeNameLocation } from "../utils/rule-utils.js"
import { getTagLocalName, getAttribute } from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { HTMLOpenTagNode, ParseResult } from "@herb-tools/core"

class NoTitleAttributeVisitor extends BaseRuleVisitor {
  ALLOWED_ELEMENTS_WITH_TITLE = new Set(["iframe", "link"])

  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    this.checkTitleAttribute(node)
    super.visitHTMLOpenTagNode(node)
  }

  private checkTitleAttribute(node: HTMLOpenTagNode): void {
    const tagName = getTagLocalName(node)

    if (!tagName || this.ALLOWED_ELEMENTS_WITH_TITLE.has(tagName)) {
      return
    }

    const attribute = getAttribute(node, "title")

    if (attribute) {
      this.addOffense(
        "The `title` attribute should never be used as it is inaccessible for several groups of users. Use `aria-label` or `aria-describedby` instead. Exceptions are provided for `<iframe>` and `<link>` elements.",
        attributeNameLocation(attribute),
      )
    }
  }
}

export class HTMLNoTitleAttributeRule extends ParserRule {
  static ruleName = "html-no-title-attribute"
  static introducedIn = this.version("0.6.0")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: false,
      severity: "warning"
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new NoTitleAttributeVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
