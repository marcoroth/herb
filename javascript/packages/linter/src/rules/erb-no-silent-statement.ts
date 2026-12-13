import { BaseRuleVisitor } from "../utils/rule-utils.js"
import {
  assignedLocalNames,
  blockArgumentNames,
  blockLocalVariableNames,
  forLoopIndexNames,
  isAssignmentNode,
  isControlFlowNode,
  isDirectCallOnLocal,
  isSideEffectCall,
  isSlotBuilderRenderCall,
  isSlotSetterCall,
  unwrapModifierStatement,
} from "../utils/prism-rule-utils.js"
import { ParserRule } from "../types.js"

import { isERBOutputNode } from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { ParseResult, ERBBlockNode, ERBContentNode, ERBForNode, ParserOptions, PrismNode } from "@herb-tools/core"

class ERBNoSilentStatementVisitor extends BaseRuleVisitor {
  private slotBuilderNames: Set<string> = new Set()

  visitERBBlockNode(node: ERBBlockNode): void {
    const call = node.prismNode
    const yieldsSlotBuilder = Boolean(call) && (isSlotBuilderRenderCall(call) || isSlotSetterCall(call))

    this.withScope(
      yieldsSlotBuilder ? blockArgumentNames(node) : [],
      [...blockArgumentNames(node), ...blockLocalVariableNames(call)],
      () => super.visitERBBlockNode(node),
    )
  }

  visitERBForNode(node: ERBForNode): void {
    this.withScope([], forLoopIndexNames(node.prismNode), () => super.visitERBForNode(node))
  }

  private withScope(builderNames: string[], shadowedNames: string[], visitChildren: () => void): void {
    const previousNames = this.slotBuilderNames
    this.slotBuilderNames = new Set(previousNames)

    for (const name of shadowedNames) this.slotBuilderNames.delete(name)
    for (const name of builderNames) this.slotBuilderNames.add(name)

    visitChildren()

    this.slotBuilderNames = previousNames
  }

  private isSlotSetterOnBuilder(node: PrismNode): boolean {
    return isSlotSetterCall(node) && isDirectCallOnLocal(node, this.slotBuilderNames)
  }

  visitERBContentNode(node: ERBContentNode): void {
    if (isERBOutputNode(node)) return

    const prismNode = node.prismNode
    if (!prismNode) return

    if (isAssignmentNode(prismNode)) {
      for (const name of assignedLocalNames(prismNode)) this.slotBuilderNames.delete(name)

      return
    }

    const statement = unwrapModifierStatement(prismNode)

    if (isControlFlowNode(statement)) return
    if (isSideEffectCall(statement)) return
    if (this.isSlotSetterOnBuilder(statement)) return

    const content = node.content?.value?.trim()
    if (!content) return

    this.addOffense(
      `Avoid using silent ERB tags for statements. Move \`${content}\` to a controller, helper, or presenter.`,
      node.location,
    )
  }
}

export class ERBNoSilentStatementRule extends ParserRule {
  static ruleName = "erb-no-silent-statement"
  static introducedIn = this.version("0.9.1")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: false,
      severity: "warning"
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      prism_nodes: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new ERBNoSilentStatementVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
