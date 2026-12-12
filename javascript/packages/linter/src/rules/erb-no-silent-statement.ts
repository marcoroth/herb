import { BaseRuleVisitor } from "../utils/rule-utils.js"
import { isAssignmentNode, isControlFlowNode, isSideEffectCall, unwrapModifierStatement } from "../utils/prism-rule-utils.js"
import { ParserRule } from "../types.js"

import { isERBOutputNode, isPrismNodeType, isRubyParameterNode } from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { ParseResult, ERBBlockNode, ERBContentNode, ParserOptions, PrismNode } from "@herb-tools/core"

class ERBNoSilentStatementVisitor extends BaseRuleVisitor {
  private slotBuilderNames: Set<string> = new Set()

  visitERBBlockNode(node: ERBBlockNode): void {
    const previousNames = this.slotBuilderNames
    this.slotBuilderNames = new Set(previousNames)

    const call = node.prismNode
    const isRender = isPrismNodeType(call, "CallNode") && !call.receiver && call.name === "render"

    for (const argument of node.block_arguments) {
      if (!isRubyParameterNode(argument)) continue

      const name = argument.name?.value
      if (!name) continue

      this.slotBuilderNames.delete(name)
      if (isRender) this.slotBuilderNames.add(name)
    }

    super.visitERBBlockNode(node)

    this.slotBuilderNames = previousNames
  }

  private isSlotSetterCall(node: PrismNode): boolean {
    if (!isPrismNodeType(node, "CallNode") || !node.name.startsWith("with_")) return false

    const receiver = node.receiver

    if (isPrismNodeType(receiver, "LocalVariableReadNode")) return this.slotBuilderNames.has(receiver.name)
    if (!isPrismNodeType(receiver, "CallNode") || receiver.receiver || receiver.openingLoc || receiver.arguments_ || receiver.block) return false

    return this.slotBuilderNames.has(receiver.name)
  }

  visitERBContentNode(node: ERBContentNode): void {
    if (isERBOutputNode(node)) return

    const prismNode = node.prismNode
    if (!prismNode) return

    if (isAssignmentNode(prismNode)) return

    const statement = unwrapModifierStatement(prismNode)

    if (isControlFlowNode(statement)) return
    if (isSideEffectCall(statement)) return
    if (this.isSlotSetterCall(statement)) return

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
