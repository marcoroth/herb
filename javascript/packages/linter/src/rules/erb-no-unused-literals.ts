import { ParserRule } from "../types.js"
import { BaseRuleVisitor } from "../utils/rule-utils.js"
import { BlockValues, tagsEndingBlock } from "../utils/block-value-utils.js"
import { PrismVisitor, PrismNodes, substringFromByteOffset, locationFromByteOffset } from "@herb-tools/core"

import { isERBOutputNode } from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { ParseResult, ERBBlockNode, ERBContentNode, ParserOptions, PrismNode } from "@herb-tools/core"

class LiteralCollector extends PrismVisitor {
  public readonly literals: PrismNode[] = []

  constructor(private readonly blockValues: BlockValues | null) {
    super()
  }

  override visit(node: PrismNode): void {
    if (!node) return
    if (this.blockValues?.has(node)) return

    super.visit(node)
  }

  override visitChildNodes(node: PrismNode): void {
    node.compactChildNodes().forEach((child: PrismNode) => this.visit(child))
  }

  visitCallNode(node: PrismNode): void {
    this.visit(node.receiver) // Only visit the receiver of a call, not its arguments.
  }

  // Stop traversal into all assignment node types.
  visitLocalVariableWriteNode(): void {}
  visitLocalVariableAndWriteNode(): void {}
  visitLocalVariableOperatorWriteNode(): void {}
  visitLocalVariableOrWriteNode(): void {}
  visitInstanceVariableWriteNode(): void {}
  visitInstanceVariableAndWriteNode(): void {}
  visitInstanceVariableOperatorWriteNode(): void {}
  visitInstanceVariableOrWriteNode(): void {}
  visitClassVariableWriteNode(): void {}
  visitClassVariableAndWriteNode(): void {}
  visitClassVariableOperatorWriteNode(): void {}
  visitClassVariableOrWriteNode(): void {}
  visitGlobalVariableWriteNode(): void {}
  visitGlobalVariableAndWriteNode(): void {}
  visitGlobalVariableOperatorWriteNode(): void {}
  visitGlobalVariableOrWriteNode(): void {}
  visitConstantWriteNode(): void {}
  visitConstantAndWriteNode(): void {}
  visitConstantOperatorWriteNode(): void {}
  visitConstantOrWriteNode(): void {}
  visitConstantPathWriteNode(): void {}
  visitConstantPathAndWriteNode(): void {}
  visitConstantPathOperatorWriteNode(): void {}
  visitConstantPathOrWriteNode(): void {}
  visitIndexAndWriteNode(): void {}
  visitIndexOperatorWriteNode(): void {}
  visitIndexOrWriteNode(): void {}
  visitCallAndWriteNode(): void {}
  visitCallOperatorWriteNode(): void {}
  visitCallOrWriteNode(): void {}
  visitMultiWriteNode(): void {}
  visitMatchWriteNode(): void {}

  visitMatchRequiredNode(node: PrismNodes.MatchRequiredNode): void {
    this.visit(node.value)
  }

  visitMatchPredicateNode(node: PrismNodes.MatchPredicateNode): void {
    this.visit(node.value)
  }

  // Stop traversal into control flow nodes where literals are used as return/flow values.
  visitReturnNode(): void {}
  visitBreakNode(): void {}
  visitNextNode(): void {}

  visitIfNode(node: PrismNodes.IfNode): void {
    this.visit(node.statements)
    this.visit(node.subsequent)
  }

  visitUnlessNode(node: PrismNodes.UnlessNode): void {
    this.visit(node.statements)
    this.visit(node.elseClause)
  }

  visitWhileNode(node: PrismNodes.WhileNode): void {
    this.visit(node.statements)
  }

  visitUntilNode(node: PrismNodes.UntilNode): void {
    this.visit(node.statements)
  }

  visitCaseNode(node: PrismNodes.CaseNode): void {
    node.conditions.forEach((condition) => this.visit(condition))

    this.visit(node.elseClause)
  }

  visitCaseMatchNode(node: PrismNodes.CaseMatchNode): void {
    node.conditions.forEach((condition) => this.visit(condition))

    this.visit(node.elseClause)
  }

  visitWhenNode(node: PrismNodes.WhenNode): void {
    this.visit(node.statements)
  }

  visitInNode(node: PrismNodes.InNode): void {
    this.visit(node.statements)
  }

  visitArrayNode(node: PrismNodes.ArrayNode): void {
    this.literals.push(node)
  }

  visitFalseNode(node: PrismNodes.FalseNode): void {
    this.literals.push(node)
  }

  visitFloatNode(node: PrismNodes.FloatNode): void {
    this.literals.push(node)
  }

  visitHashNode(node: PrismNodes.HashNode): void {
    this.literals.push(node)
  }

  visitImaginaryNode(node: PrismNodes.ImaginaryNode): void {
    this.literals.push(node)
  }

  visitIntegerNode(node: PrismNodes.IntegerNode): void {
    this.literals.push(node)
  }

  visitNilNode(node: PrismNodes.NilNode): void {
    this.literals.push(node)
  }

  visitRangeNode(node: PrismNodes.RangeNode): void {
    this.literals.push(node)
  }

  visitRationalNode(node: PrismNodes.RationalNode): void {
    this.literals.push(node)
  }

  visitRegularExpressionNode(node: PrismNodes.RegularExpressionNode): void {
    this.literals.push(node)
  }

  visitStringNode(node: PrismNodes.StringNode): void {
    this.literals.push(node)
  }

  visitInterpolatedStringNode(node: PrismNodes.InterpolatedStringNode): void {
    this.literals.push(node)
  }

  visitSymbolNode(node: PrismNodes.SymbolNode): void {
    this.literals.push(node)
  }

  visitTrueNode(node: PrismNodes.TrueNode): void {
    this.literals.push(node)
  }
}

class ERBNoUnusedLiteralsVisitor extends BaseRuleVisitor {
  private readonly tagsEndingBlocks = new Set<ERBContentNode>()

  constructor(ruleName: string, private readonly blockValues: BlockValues, context?: Partial<LintContext>) {
    super(ruleName, context)
  }

  visitERBBlockNode(node: ERBBlockNode): void {
    tagsEndingBlock(node).forEach((tag) => this.tagsEndingBlocks.add(tag))

    super.visitERBBlockNode(node)
  }

  visitERBContentNode(node: ERBContentNode): void {
    if (isERBOutputNode(node)) return

    const prismNode = node.prismNode
    if (!prismNode) return

    const source = node.source
    if (!source) return

    const collector = new LiteralCollector(this.tagsEndingBlocks.has(node) ? this.blockValues : null)
    collector.visit(prismNode)

    for (const literal of collector.literals) {
      const { startOffset, length } = literal.location
      const literalSource = substringFromByteOffset(source, startOffset, length)
      const location = locationFromByteOffset(source, startOffset, length)

      this.addOffense(
        `Avoid using silent ERB tags for literals. \`${literalSource}\` is evaluated but never used or output.`,
        location,
        undefined,
        undefined,
        ["unnecessary"],
      )
    }
  }
}

export class ERBNoUnusedLiteralsRule extends ParserRule {
  static ruleName = "erb-no-unused-literals"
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
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new ERBNoUnusedLiteralsVisitor(this.ruleName, BlockValues.collect(result.value), context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
