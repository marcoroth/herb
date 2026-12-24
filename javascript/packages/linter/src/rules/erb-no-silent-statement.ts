import { BaseRuleVisitor, locationFromContentRange } from "../utils/rule-utils.js"
import {
  blockArgumentNames,
  blockLocalVariableNames,
  collectAssignedLocalNames,
  headerAssignedLocalNames,
  isAssignmentNode,
  isControlFlowNode,
  isDirectCallOnLocal,
  isSideEffectCall,
  isSlotBuilderRenderCall,
  isSlotSetterCall,
  unwrapBlockAssignment,
  unwrapModifierStatement,
} from "../utils/prism-rule-utils.js"
import { ParserRule } from "../types.js"

import { isERBBlockNode, isERBContentNode, isERBOutputNode } from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { ParseResult, ERBBlockNode, ERBContentNode, ERBNode, ParserOptions, PrismNode } from "@herb-tools/core"

interface SlotScope {
  boundNames: Set<string>
  builderNames: Set<string>
}

class ERBNoSilentStatementVisitor extends BaseRuleVisitor {
  private scopes: SlotScope[] = [{ boundNames: new Set(), builderNames: new Set() }]

  visitERBBlockNode(node: ERBBlockNode): void {
    const { call, targetNames } = unwrapBlockAssignment(node.prismNode)
    const argumentNames = blockArgumentNames(node)
    const yieldsSlotBuilder = Boolean(call) && (isSlotBuilderRenderCall(call) || this.isSlotSetterOnBuilder(call))

    this.reassign(headerAssignedLocalNames(call))

    this.scopes.push({
      boundNames: new Set([...argumentNames, ...blockLocalVariableNames(call)]),
      builderNames: new Set(yieldsSlotBuilder ? argumentNames : []),
    })

    super.visitERBBlockNode(node)

    this.scopes.pop()

    this.reassign(targetNames)
  }

  visitERBNode(node: ERBNode): void {
    if (isERBBlockNode(node) || !("prismNode" in node)) return

    if (isERBContentNode(node)) {
      this.reassign(collectAssignedLocalNames(node.prismNode))
    } else {
      this.reassign(headerAssignedLocalNames(node.prismNode))
    }
  }

  private reassign(names: string[]): void {
    for (const name of names) {
      for (let index = this.scopes.length - 1; index >= 0; index--) {
        const scope = this.scopes[index]

        scope.builderNames.delete(name)

        if (scope.boundNames.has(name)) break
      }
    }
  }

  private isSlotBuilder(name: string): boolean {
    for (let index = this.scopes.length - 1; index >= 0; index--) {
      const scope = this.scopes[index]

      if (scope.builderNames.has(name)) return true
      if (scope.boundNames.has(name)) return false
    }

    return false
  }

  private isSlotSetterOnBuilder(node: PrismNode): boolean {
    if (!isSlotSetterCall(node)) return false

    const candidates = new Set(this.scopes.flatMap(scope => [...scope.builderNames]).filter(name => this.isSlotBuilder(name)))

    return isDirectCallOnLocal(node, candidates)
  }

  visitERBContentNode(node: ERBContentNode): void {
    super.visitERBContentNode(node)

    const prismNode = node.prismNode

    if (isERBOutputNode(node)) return
    if (!prismNode) return
    if (isAssignmentNode(prismNode)) return

    const statement = unwrapModifierStatement(prismNode)

    if (isControlFlowNode(statement)) return
    if (isSideEffectCall(statement)) return
    if (this.isSlotSetterOnBuilder(statement)) return

    if (!node.content) return

    const { value, location } = node.content
    const content = value.trim()
    if (!content) return

    const opening = node.tag_opening?.location
    const statementLocation = locationFromContentRange(location.start, value, value.indexOf(content), content.length)

    this.addOffense(
      `Avoid using silent ERB tags for statements. Move \`${content}\` to a controller, helper, or presenter.`,
      opening && opening.start.line < statementLocation.start.line ? opening : statementLocation,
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
