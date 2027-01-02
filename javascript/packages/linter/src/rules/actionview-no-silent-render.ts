import { ParserRule } from "../types.js"
import { BaseRuleVisitor } from "../utils/rule-utils.js"
import { UsedValues } from "../utils/used-values-utils.js"
import { unwrapModifierStatement } from "../utils/prism-rule-utils.js"
import { isERBOutputNode } from "@herb-tools/core"

import type { ERBRenderNode, ParseResult, ParserOptions } from "@herb-tools/core"
import type { FullRuleConfig, LintContext, UnboundLintOffense } from "../types.js"

class ActionViewNoSilentRenderVisitor extends BaseRuleVisitor {
  constructor(ruleName: string, private readonly usedValues: UsedValues, context?: Partial<LintContext>) {
    super(ruleName, context)
  }

  visitERBRenderNode(node: ERBRenderNode): void {
    if (!isERBOutputNode(node) && !this.isRenderUsed(node)) {
      this.addOffense(
        `Avoid using \`${node.tag_opening?.value} %>\` with \`render\`. Use \`<%= %>\` to ensure the rendered content is output.`,
        node.tag_opening?.location ?? node.location,
      )
    }

    this.visitChildNodes(node)
  }

  private isRenderUsed(node: ERBRenderNode): boolean {
    return !!node.prismNode && this.usedValues.isUsed(unwrapModifierStatement(node.prismNode))
  }
}

export class ActionViewNoSilentRenderRule extends ParserRule {
  static ruleName = "actionview-no-silent-render"
  static introducedIn = this.version("0.9.1")
  static defaultEnabledIn = this.version("0.9.1")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error",
      frameworks: ["actionview"],
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      prism_nodes: true,
      prism_program: true,
      render_nodes: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new ActionViewNoSilentRenderVisitor(this.ruleName, UsedValues.collect(result.value), context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
