import { ParserRule } from "../types.js"
import { AttributeVisitorMixin, StaticAttributeStaticValueParams, attributeValueLocation } from "../utils/rule-utils.js"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { ParseResult, ParserOptions } from "@herb-tools/core"

class NoPositiveTabIndexVisitor extends AttributeVisitorMixin {
  protected checkStaticAttributeStaticValue({ attributeName, attributeValue, attributeNode }: StaticAttributeStaticValueParams): void {
    if (attributeName !== "tabindex") return

    const tabIndexValue = parseInt(attributeValue, 10)

    if (!isNaN(tabIndexValue) && tabIndexValue > 0) {
      this.addOffense(
        `Do not use positive \`tabindex\` values as they are error prone and can severely disrupt navigation experience for keyboard users. Use \`tabindex="0"\` to make an element focusable or \`tabindex="-1"\` to remove it from the tab sequence.`,
        attributeValueLocation(attributeNode),
      )
    }
  }
}

export class HTMLNoPositiveTabIndexRule extends ParserRule {
  static ruleName = "html-no-positive-tab-index"
  static introducedIn = this.version("0.6.0")
  static defaultEnabledIn = this.version("0.6.0")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "warning",
      environments: ["cli", "browser"],
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      action_view_helpers: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new NoPositiveTabIndexVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
