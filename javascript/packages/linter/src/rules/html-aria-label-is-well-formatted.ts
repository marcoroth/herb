import { ParserRule } from "../types.js"
import { AttributeVisitorMixin, StaticAttributeStaticValueParams, attributeValueLocation } from "../utils/rule-utils.js"
import { decodeAttributeValue } from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { ParseResult, ParserOptions } from "@herb-tools/core"

class AriaLabelIsWellFormattedVisitor extends AttributeVisitorMixin {
  protected checkStaticAttributeStaticValue({ attributeName, attributeValue, attributeNode }: StaticAttributeStaticValueParams): void {
    if (attributeName !== "aria-label") return

    const decodedValue = decodeAttributeValue(attributeValue, attributeNode)

    if (/[\r\n]/.test(decodedValue)) {
      this.addOffense(
        "The `aria-label` attribute value text should not contain line breaks. Use concise, single-line descriptions.",
        attributeValueLocation(attributeNode),
      )

      return
    }

    const label = decodedValue.trim()

    // TODO: make the allowed labels (e.g. `iPhone`) configurable once https://github.com/marcoroth/herb/issues/1204 lands
    if (/^\p{Ll}+$/u.test(label)) return

    if (this.looksLikeId(label)) {
      this.addOffense(
        "The `aria-label` attribute value should not be formatted like an ID. Use natural, sentence-case text instead.",
        attributeValueLocation(attributeNode),
      )

      return
    }

    if (/^[a-z]/.test(label)) {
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
