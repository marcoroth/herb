import { ParserRule } from "../types.js"
import { PrismVisitor, substringFromByteOffset , locationFromByteOffset } from "@herb-tools/core"
import { BaseRuleVisitor } from "../utils/rule-utils.js"

import { isERBOutputNode, isPrismNodeType } from "@herb-tools/core"
import { isAssignmentNode, isAttributeWriteCall, isDebugOutputCall, isSleepCall, isStringEvalCall, isCallOnLocal, isSlotSetterCall, blockArgumentNames, SIDE_EFFECT_METHODS } from "../utils/prism-rule-utils.js"
import { BlockValues, tagsEndingBlock, usesBlockCallResult } from "../utils/block-value-utils.js"
import { StateScopeMap } from "../utils/state-directives-utils.js"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { ParseResult, ERBContentNode, ERBRenderNode, ERBBlockNode, ParserOptions, PrismNode } from "@herb-tools/core"

const MUTATION_METHODS = new Set([
  "<<",
  "[]=",
  "push",
  "append",
  "prepend",
  "pop",
  "shift",
  "unshift",
  "delete",
  "clear",
  "replace",
  "insert",
  "concat",
  "assert_valid_keys",
])

class UnusedExpressionCollector extends PrismVisitor {
  public readonly expressions: PrismNode[] = []
  private readonly blockLocalNames: Set<string>
  private readonly slotBuilderNames: Set<string>
  private readonly stateNames: Set<string>
  private readonly blockValues: BlockValues | null

  constructor(blockLocalNames: Set<string> = new Set(), slotBuilderNames: Set<string> = new Set(), stateNames: Set<string> = new Set(), blockValues: BlockValues | null = null) {
    super()

    this.blockValues = blockValues
    this.blockLocalNames = blockLocalNames
    this.slotBuilderNames = slotBuilderNames
    this.stateNames = stateNames
  }

  override visit(node: PrismNode): void {
    if (!node) return
    if (this.blockValues?.has(node)) return

    if (isPrismNodeType(node, "ProgramNode") || isPrismNodeType(node, "StatementsNode")) {
      super.visit(node)
      return
    }

    if (isAssignmentNode(node)) return
    if (isAttributeWriteCall(node)) return

    if (this.isUnusedExpression(node)) {
      this.expressions.push(node)
    }
  }

  private isMutationCall(node: PrismNode): boolean {
    if (node.name.endsWith("!")) return true

    return MUTATION_METHODS.has(node.name)
  }

  private isSideEffectCall(node: PrismNode): boolean {
    if (node.receiver) return false

    return SIDE_EFFECT_METHODS.has(node.name)
  }

  private isSlotSetterOnBlockLocal(node: PrismNode): boolean {
    if (this.slotBuilderNames.size === 0) return false
    if (!node.receiver) return false
    if (!node.name.startsWith("with_")) return false

    return isCallOnLocal(node, this.slotBuilderNames)
  }

  private isStateRead(node: PrismNode): boolean {
    if (this.stateNames.size === 0) return false
    if (node.receiver || node.block) return false
    if (node.arguments_?.arguments_?.length) return false

    const spelled = String(node.name)
    const name = spelled.endsWith("?") ? spelled.slice(0, -1) : spelled

    return this.stateNames.has(name)
  }

  private isUnusedExpression(node: PrismNode): boolean {
    if (isPrismNodeType(node, "CallNode")) {
      if (node.block) return false
      if (this.isMutationCall(node)) return false
      if (this.isSideEffectCall(node)) return false
      if (isDebugOutputCall(node)) return false
      if (isSleepCall(node)) return false
      if (isStringEvalCall(node)) return false
      if (this.isStateRead(node)) return false
      if (this.blockLocalNames.size > 0 && isCallOnLocal(node, this.blockLocalNames)) return false
      if (this.isSlotSetterOnBlockLocal(node)) return false

      return true
    }

    return (
      isPrismNodeType(node, "InstanceVariableReadNode") ||
      isPrismNodeType(node, "ClassVariableReadNode") ||
      isPrismNodeType(node, "GlobalVariableReadNode") ||
      isPrismNodeType(node, "LocalVariableReadNode") ||
      isPrismNodeType(node, "ConstantReadNode") ||
      isPrismNodeType(node, "ConstantPathNode")
    )
  }
}

class ERBNoUnusedExpressionsVisitor extends BaseRuleVisitor {
  private exemptLocalNames: Set<string> = new Set()
  private blockLocalNames: Set<string> = new Set()
  private readonly tagsEndingBlocks = new Set<ERBContentNode>()
  private readonly blockValues: BlockValues
  private states: StateScopeMap
  private scopeStack: (ERBBlockNode | null)[] = [null]

  constructor(ruleName: string, states: StateScopeMap, blockValues: BlockValues, context?: Partial<LintContext>) {
    super(ruleName, context)

    this.states = states
    this.blockValues = blockValues
  }

  visitERBRenderNode(node: ERBRenderNode): void {
    this.visitExemptingBlockArguments(node)
  }

  visitERBBlockNode(node: ERBBlockNode): void {
    if (usesBlockCallResult(node)) {
      tagsEndingBlock(node).forEach((tag) => this.tagsEndingBlocks.add(tag))
    }

    this.scopeStack.push(node)

    const prismNode = node.prismNode

    if (prismNode && isSlotSetterCall(prismNode)) {
      this.visitExemptingBlockArguments(node)
    } else {
      this.visitTrackingBlockArguments(node)
    }

    this.scopeStack.pop()
  }

  private visitExemptingBlockArguments(node: ERBRenderNode | ERBBlockNode): void {
    const previousExemptNames = this.exemptLocalNames
    const previousBlockNames = this.blockLocalNames
    const names = blockArgumentNames(node)

    this.exemptLocalNames = new Set([...previousExemptNames, ...names])
    this.blockLocalNames = new Set([...previousBlockNames, ...names])

    this.visitChildNodes(node)

    this.exemptLocalNames = previousExemptNames
    this.blockLocalNames = previousBlockNames
  }

  private visitTrackingBlockArguments(node: ERBBlockNode): void {
    const previousBlockNames = this.blockLocalNames

    this.blockLocalNames = new Set([...previousBlockNames, ...blockArgumentNames(node)])

    this.visitChildNodes(node)

    this.blockLocalNames = previousBlockNames
  }

  visitERBContentNode(node: ERBContentNode): void {
    if (isERBOutputNode(node)) return

    const prismNode = node.prismNode
    if (!prismNode) return

    const source = node.source
    if (!source) return

    const blockValues = this.tagsEndingBlocks.has(node) ? this.blockValues : null
    const collector = new UnusedExpressionCollector(this.exemptLocalNames, this.blockLocalNames, new Set(this.states.namesIn(this.scopeStack)), blockValues)
    collector.visit(prismNode)

    const tagOpening = node.tag_opening?.value ?? "<%"
    const tagClosing = node.tag_closing?.value ?? "%>"

    for (const expression of collector.expressions) {
      const { startOffset, length } = expression.location
      const expressionSource = substringFromByteOffset(source, startOffset, length)
      const location = locationFromByteOffset(source, startOffset, length)

      const collapsedExpression = expressionSource.replace(/\s*\n\s*/g, " ")
      const tag = `${tagOpening} ${collapsedExpression} ${tagClosing}`
      const suggestion = `<%= ${collapsedExpression} ${tagClosing}`

      this.addOffense(
        `Avoid unused expressions in silent ERB tags. \`${tag}\` is evaluated but its return value is discarded. Use \`${suggestion}\` to output the value or remove the expression.`,
        location,
        undefined,
        undefined,
        ["unnecessary"],
      )
    }
  }
}

export class ERBNoUnusedExpressionsRule extends ParserRule {
  static ruleName = "erb-no-unused-expressions"
  static introducedIn = this.version("0.9.3")
  static defaultEnabledIn = this.version("0.9.3")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: {
        cli: "error",
        editor: "info",
      }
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
    const visitor = new ERBNoUnusedExpressionsVisitor(this.ruleName, StateScopeMap.collect(result.value), BlockValues.collect(result.value), context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
