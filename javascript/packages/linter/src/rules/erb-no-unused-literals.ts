import { ParserRule } from "../types.js"
import { BaseRuleVisitor } from "../utils/rule-utils.js"
import { ignoresBlockValue, openedBlockCall } from "../utils/prism-rule-utils.js"
import { PrismVisitor, PrismNodes, stringIndexFromByteOffset, substringFromByteOffset, locationFromByteOffset } from "@herb-tools/core"

import { isERBContentNode, isERBOutputNode } from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { ParseResult, ERBBlockNode, ERBContentNode, ParserOptions, PrismNode, Token } from "@herb-tools/core"

const BLANK_BEFORE_TAG = /(^|\n)[ \t]*$/
const BLANK_LINE_AFTER_TAG = /^[ \t]*\r?\n/

class LiteralCollector extends PrismVisitor {
  public readonly literals: PrismNode[] = []

  override visit(node: PrismNode): void {
    if (!node) return

    super.visit(node)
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
  private readonly blockValueTags = new Set<ERBContentNode>()

  visitERBBlockNode(node: ERBBlockNode): void {
    const tag = this.blockValueTag(node)
    if (tag) this.blockValueTags.add(tag)

    super.visitERBBlockNode(node)
  }

  visitERBContentNode(node: ERBContentNode): void {
    if (isERBOutputNode(node)) return
    if (this.blockValueTags.has(node)) return

    const prismNode = node.prismNode
    if (!prismNode) return

    const source = node.source
    if (!source) return

    const collector = new LiteralCollector()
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

  /**
   * The ERB tag holding the last expression of a block, when the called method can use that value.
   */
  private blockValueTag(node: ERBBlockNode): ERBContentNode | null {
    if (node.else_clause) return null
    if (ignoresBlockValue(openedBlockCall(node))) return null

    const tag = node.body.filter(isERBContentNode).at(-1)
    const nextTag = node.rescue_clause ?? node.ensure_clause ?? node.end_node

    if (!tag?.source || !tag.tag_opening || !tag.tag_closing || !nextTag?.tag_opening || !nextTag.tag_closing) return null
    if (rendersTextBetween(tag.source, tag.tag_opening, tag.tag_closing, nextTag.tag_opening, nextTag.tag_closing)) return null

    return hasSingleStatement(tag) ? tag : null
  }
}

/**
 * Whether the Ruby in an ERB tag is one statement. `prismNode` only holds the first statement of a tag,
 * so a literal in `<% "unused"; value %>` isn't the last expression.
 */
function hasSingleStatement(node: ERBContentNode): boolean {
  if (!node.prismNode || !node.source || !node.tag_closing) return false

  const { startOffset, length } = node.prismNode.location
  const end = startOffset + length
  const rest = substringFromByteOffset(node.source, end, node.tag_closing.range.from - end)

  return /^[\s;]*$/.test(rest.replace(/#.*/g, ""))
}

/**
 * Whether anything between two silent ERB tags ends up in the output buffer. The whitespace around a
 * silent tag is only trimmed when the tag is alone on its line.
 */
function rendersTextBetween(source: string, opening: Token, closing: Token, nextOpening: Token, nextClosing: Token): boolean {
  const before = source.slice(0, stringIndexFromByteOffset(source, opening.range.from))
  const between = source.slice(stringIndexFromByteOffset(source, closing.range.to), stringIndexFromByteOffset(source, nextOpening.range.from))
  const after = source.slice(stringIndexFromByteOffset(source, nextClosing.range.to))

  if (between === "") return false
  if (!BLANK_LINE_AFTER_TAG.test(between)) return true
  if (!BLANK_BEFORE_TAG.test(before)) return true

  const indentation = between.replace(BLANK_LINE_AFTER_TAG, "")

  if (indentation === "") return false
  if (!/^[ \t]+$/.test(indentation)) return true

  return !BLANK_LINE_AFTER_TAG.test(after)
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
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new ERBNoUnusedLiteralsVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
