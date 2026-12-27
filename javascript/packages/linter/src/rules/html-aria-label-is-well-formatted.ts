import { ParserRule } from "../types.js"
import { AttributeVisitorMixin, StaticAttributeStaticValueParams, attributeValueLocation } from "../utils/rule-utils.js"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { ParseResult, ParserOptions } from "@herb-tools/core"

class AriaLabelIsWellFormattedVisitor extends AttributeVisitorMixin {
  protected checkStaticAttributeStaticValue({ attributeName, attributeValue, attributeNode }: StaticAttributeStaticValueParams): void {
    if (attributeName !== "aria-label") return

    if (attributeValue.match(/[\r\n]+/) || attributeValue.match(/&#10;|&#13;|&#x0A;|&#x0D;/i)) {
      this.addOffense(
        "The `aria-label` attribute value text should not contain line breaks. Use concise, single-line descriptions.",
        attributeValueLocation(attributeNode),
      )

      return
    }

    // TODO: make the allowed labels (e.g. `iPhone`) configurable once https://github.com/marcoroth/herb/issues/1204 lands
    if (/^\p{Ll}+$/u.test(attributeValue)) return

    if (this.looksLikeId(attributeValue)) {
      this.addOffense(
        "The `aria-label` attribute value should not be formatted like an ID. Use natural, sentence-case text instead.",
        attributeValueLocation(attributeNode),
      )

      return
    }

    if (attributeValue.match(/^[a-z]/)) {
      this.addOffense(
        "The `aria-label` attribute value text should be formatted like visual text. Use sentence case (capitalize the first letter).",
        attributeValueLocation(attributeNode),
      )
    }
  }

  private looksLikeId(text: string): boolean {
    return (
      text.includes('_') ||
      text.includes('-') ||
      /^[a-z]+([A-Z][a-z]*)*$/.test(text)
    ) && !text.includes(' ')
  }
}

export class HTMLAriaLabelIsWellFormattedRule extends ParserRule {
  static ruleName = "html-aria-label-is-well-formatted"
  static introducedIn = this.version("0.6.0")
  static defaultEnabledIn = this.version("0.6.0")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "warning"
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      action_view_helpers: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new AriaLabelIsWellFormattedVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
