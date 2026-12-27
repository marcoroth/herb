import { ParserRule } from "../types.js"
import { BaseRuleVisitor, erbTagLocation } from "../utils/rule-utils.js"

import type { ParseResult, HTMLConditionalOpenTagNode } from "@herb-tools/core"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"

class ERBNoConditionalOpenTagRuleVisitor extends BaseRuleVisitor {
  visitHTMLConditionalOpenTagNode(node: HTMLConditionalOpenTagNode): void {
    const tagName = node.tag_name?.value || "element"

    this.addOffense(
      `Avoid using ERB conditionals to split the open and closing tag of \`<${tagName}>\` element.`,
      node.conditional ? erbTagLocation(node.conditional) : node.location,
    )

    this.visitChildNodes(node)
  }
}

export class ERBNoConditionalOpenTagRule extends ParserRule {
  static ruleName = "erb-no-conditional-open-tag"
  static introducedIn = this.version("0.9.0")
  static defaultEnabledIn = this.version("0.9.0")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error"
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new ERBNoConditionalOpenTagRuleVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
