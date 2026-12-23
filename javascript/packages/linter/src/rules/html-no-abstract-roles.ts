import { ParserRule } from "../types.js"
import { AttributeVisitorMixin, ABSTRACT_ARIA_ROLES, StaticAttributeStaticValueParams, decodeAttributeValue, getRoleTokens, asciiLowercase, attributeValueTokenLocation } from "../utils/rule-utils.js"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { ParseResult, ParserOptions } from "@herb-tools/core"

class NoAbstractRolesVisitor extends AttributeVisitorMixin {
  protected checkStaticAttributeStaticValue({ attributeName, attributeValue, attributeNode }: StaticAttributeStaticValueParams): void {
    if (attributeName !== "role") return
    if (!attributeValue) return

    for (const [index, role] of getRoleTokens(decodeAttributeValue(attributeValue, attributeNode)).entries()) {
      if (!ABSTRACT_ARIA_ROLES.has(asciiLowercase(role))) continue

      this.addOffense(
        `The \`role\` attribute must not use abstract ARIA role \`${role}\`. Abstract roles are not meant to be used directly.`,
        attributeValueTokenLocation(attributeNode, role, index),
      )
    }
  }
}

export class HTMLNoAbstractRolesRule extends ParserRule {
  static ruleName = "html-no-abstract-roles"
  static introducedIn = this.version("0.9.0")
  static defaultEnabledIn = this.version("0.9.0")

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
    const visitor = new NoAbstractRolesVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
