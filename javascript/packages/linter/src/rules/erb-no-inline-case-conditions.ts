import { ParserRule } from "../types.js"
import { BaseRuleVisitor, erbTagLocation } from "../utils/rule-utils.js"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { ERBCaseNode, ERBCaseMatchNode, ERBWhenNode, ERBInNode, ParseResult, ParserOptions } from "@herb-tools/core"

class ERBNoInlineCaseConditionsVisitor extends BaseRuleVisitor {
  visitERBCaseNode(node: ERBCaseNode): void {
    this.checkConditions(node, "when")
    this.visitChildNodes(node)
  }

  visitERBCaseMatchNode(node: ERBCaseMatchNode): void {
    this.checkConditions(node, "in")
    this.visitChildNodes(node)
  }

  private checkConditions(node: ERBCaseNode | ERBCaseMatchNode, type: string): void {
    if (!node.conditions || node.conditions.length === 0) return

    const conditions = node.conditions as (ERBWhenNode | ERBInNode)[]
    const tagClosing = [node, ...conditions].find(({ tag_closing }) => tag_closing !== null)?.tag_closing ?? null

    for (const condition of conditions) {
      if (condition.tag_opening === null) {
        this.addOffense(
          `A \`case\` statement and its first \`${type}\` condition share an ERB tag. Use separate ERB tags for \`case\` and its conditions (e.g., \`<% case x %>\` followed by \`<% ${type} y %>\`).`,
          erbTagLocation({ tag_opening: node.tag_opening, tag_closing: tagClosing, location: node.location }),
        )
        break
      }
    }
  }
}

export class ERBNoInlineCaseConditionsRule extends ParserRule {
  static ruleName = "erb-no-inline-case-conditions"
  static introducedIn = this.version("0.9.0")
  static defaultEnabledIn = this.version("0.9.0")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "warning",
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return { strict: false }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new ERBNoInlineCaseConditionsVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
