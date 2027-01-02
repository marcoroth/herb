import { getAttributeName, isEventHandlerAttribute } from "@herb-tools/core"
import type { ParseResult, ParserOptions, HTMLAttributeNode } from "@herb-tools/core"

import { BaseRuleVisitor, attributeNameLocation } from "../utils/rule-utils.js"
import { ParserRule } from "../types.js"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"

class HTMLNoEventHandlerAttributesVisitor extends BaseRuleVisitor {
  visitHTMLAttributeNode(node: HTMLAttributeNode): void {
    const attributeName = getAttributeName(node)

    if (attributeName && isEventHandlerAttribute(attributeName)) {
      this.addOffense(
        `Avoid inline event handler \`${attributeName}\`. Use external JavaScript with \`addEventListener\` instead or an external library like Stimulus.`,
        attributeNameLocation(node),
      )
    }

    super.visitHTMLAttributeNode(node)
  }
}

export class HTMLNoEventHandlerAttributesRule extends ParserRule {
  static ruleName = "html-no-event-handler-attributes"
  static introducedIn = this.version("0.11.0")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: false,
      severity: "error"
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      action_view_helpers: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new HTMLNoEventHandlerAttributesVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
