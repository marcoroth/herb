import { Visitor, isERBCommentNode, isERBEscapedNode, isERBOutputNode, isPrismNodeType, stringIndexFromByteOffset, substringFromByteOffset } from "@herb-tools/core"

import type { DocumentNode, ERBNode, PrismNode, PrismNodes } from "@herb-tools/core"

/**
 * How the Ruby around an expression uses its value:
 *
 * - `operand`: it is part of another expression, as the `if` in `title = if admin?`.
 * - `branch`: it is the value of a branch of such an expression.
 * - `unused`: it is a statement of its own, or the return value of a block.
 */
type ValueUsage = "operand" | "branch" | "unused"

export type ConditionalNode =
  | PrismNodes.IfNode
  | PrismNodes.UnlessNode
  | PrismNodes.CaseNode
  | PrismNodes.CaseMatchNode
  | PrismNodes.BeginNode

interface ERBTagRange {
  from: number
  to: number
}

/**
 * The conditionals and block calls in a template whose value is used by the Ruby around them.
 */
export class ValueExpressions {
  readonly conditionals: ConditionalNode[] = []
  readonly blockCalls: PrismNodes.CallNode[] = []

  static collect(program: PrismNode): ValueExpressions {
    const expressions = new ValueExpressions()

    expressions.visit(program, "unused")

    return expressions
  }

  private visit(node: PrismNode | null | undefined, usage: ValueUsage): void {
    if (!node) return

    this.record(node, usage)

    const branchUsage = usage === "unused" ? "unused" : "branch"

    if (isPrismNodeType(node, "ProgramNode")) {
      this.visit(node.statements, "unused")
    } else if (isPrismNodeType(node, "StatementsNode")) {
      node.body.forEach((statement, index) => this.visit(statement, index === node.body.length - 1 ? usage : "unused"))
    } else if (isPrismNodeType(node, "ParenthesesNode")) {
      this.visit(node.body, usage)
    } else if (isPrismNodeType(node, "IfNode")) {
      this.visit(node.predicate, "operand")
      this.visit(node.statements, branchUsage)
      this.visit(node.subsequent, branchUsage)
    } else if (isPrismNodeType(node, "UnlessNode")) {
      this.visit(node.predicate, "operand")
      this.visit(node.statements, branchUsage)
      this.visit(node.elseClause, branchUsage)
    } else if (isPrismNodeType(node, "CaseNode") || isPrismNodeType(node, "CaseMatchNode")) {
      this.visit(node.predicate, "operand")
      node.conditions.forEach(condition => this.visit(condition, branchUsage))
      this.visit(node.elseClause, branchUsage)
    } else if (isPrismNodeType(node, "WhenNode")) {
      node.conditions.forEach(condition => this.visit(condition, "operand"))
      this.visit(node.statements, branchUsage)
    } else if (isPrismNodeType(node, "InNode")) {
      this.visit(node.pattern, "operand")
      this.visit(node.statements, branchUsage)
    } else if (isPrismNodeType(node, "ElseNode")) {
      this.visit(node.statements, branchUsage)
    } else if (isPrismNodeType(node, "BeginNode")) {
      this.visit(node.statements, node.elseClause ? "unused" : branchUsage)
      this.visit(node.rescueClause, branchUsage)
      this.visit(node.elseClause, branchUsage)
      this.visit(node.ensureClause?.statements, "unused")
    } else if (isPrismNodeType(node, "RescueNode")) {
      node.exceptions.forEach(exception => this.visit(exception, "operand"))
      this.visit(node.statements, branchUsage)
      this.visit(node.subsequent, branchUsage)
    } else if (isPrismNodeType(node, "WhileNode") || isPrismNodeType(node, "UntilNode")) {
      this.visit(node.predicate, "operand")
      this.visit(node.statements, "unused")
    } else if (isPrismNodeType(node, "ForNode")) {
      this.visit(node.collection, "operand")
      this.visit(node.statements, "unused")
    } else if (isPrismNodeType(node, "AndNode") || isPrismNodeType(node, "OrNode")) {
      this.visit(node.left, "operand")
      this.visit(node.right, usage)
    } else if (isPrismNodeType(node, "RescueModifierNode")) {
      this.visit(node.expression, usage)
      this.visit(node.rescueExpression, usage)
    } else if (
      isPrismNodeType(node, "BlockNode") ||
      isPrismNodeType(node, "LambdaNode") ||
      isPrismNodeType(node, "DefNode") ||
      isPrismNodeType(node, "ClassNode") ||
      isPrismNodeType(node, "ModuleNode") ||
      isPrismNodeType(node, "SingletonClassNode")
    ) {
      node.compactChildNodes().forEach((child: PrismNode) => this.visit(child, child === node.body ? "unused" : "operand"))
    } else {
      node.compactChildNodes().forEach((child: PrismNode) => this.visit(child, "operand"))
    }
  }

  private record(node: PrismNode, usage: ValueUsage): void {
    if (usage === "operand" && isConditionalNode(node)) this.conditionals.push(node)
    if (usage !== "unused" && isPrismNodeType(node, "CallNode") && isPrismNodeType(node.block, "BlockNode")) this.blockCalls.push(node)
  }
}

/**
 * Where the ERB tags of a template are, and where it renders something other than whitespace.
 */
export class TemplateLayout {
  static collect(document: DocumentNode, source: string): TemplateLayout {
    const collector = new ERBTagCollector()
    collector.visit(document)

    const tags = collector.tags.sort((a, b) => a.from - b.from)
    const renderedOffsets = [...collector.renderedOffsets]

    tags.slice(1).forEach((tag, index) => {
      const previousTag = tags[index]
      const between = source.slice(stringIndexFromByteOffset(source, previousTag.to), stringIndexFromByteOffset(source, tag.from))

      if (between.trim() !== "") renderedOffsets.push(previousTag.to)
    })

    return new TemplateLayout(tags, renderedOffsets, source)
  }

  private constructor(private readonly tags: ERBTagRange[], private readonly renderedOffsets: number[], private readonly source: string) {}

  /**
   * Whether a node starts in one ERB tag and ends in another.
   */
  isSplit(node: PrismNode): boolean {
    const start = node.location.startOffset
    const end = start + node.location.length

    return this.tags.some(tag => tag.from > start && tag.from < end)
  }

  /**
   * The source from the ERB tag a node starts in to the one it ends in, with the node replaced.
   */
  replaceInTags(node: PrismNode, replacement: string): string | null {
    const start = node.location.startOffset
    const end = start + node.location.length

    const firstTag = this.tags.find(tag => tag.from <= start && tag.to > start)
    const lastTag = this.tags.find(tag => tag.from < end && tag.to >= end)
    if (!firstTag || !lastTag) return null

    const before = substringFromByteOffset(this.source, firstTag.from, start - firstTag.from)
    const after = substringFromByteOffset(this.source, end, lastTag.to - end)

    return `${before}${replacement}${after}`
  }

  /**
   * Whether a node renders markup itself. Markup in a nested block doesn't count, because a method like
   * `capture` can collect it.
   */
  rendersMarkup(node: PrismNode): boolean {
    const start = node.location.startOffset
    const end = start + node.location.length
    const nestedBlocks = collectBlocks(node)

    return this.renderedOffsets.some(offset => {
      if (offset <= start || offset >= end) return false

      return !nestedBlocks.some(block => offset > block.location.startOffset && offset < block.location.startOffset + block.location.length)
    })
  }
}

class ERBTagCollector extends Visitor {
  readonly tags: ERBTagRange[] = []
  readonly renderedOffsets: number[] = []

  visitERBNode(node: ERBNode): void {
    if (!node.tag_opening || !node.tag_closing) return

    const from = node.tag_opening.range.from

    this.tags.push({ from, to: node.tag_closing.range.to })

    if (isERBCommentNode(node)) return
    if (isERBOutputNode(node) || isERBEscapedNode(node)) this.renderedOffsets.push(from)
  }
}

function isConditionalNode(node: PrismNode): node is ConditionalNode {
  if (isPrismNodeType(node, "IfNode")) return Boolean(node.ifKeywordLoc && node.endKeywordLoc)
  if (isPrismNodeType(node, "UnlessNode")) return Boolean(node.endKeywordLoc)
  if (isPrismNodeType(node, "BeginNode")) return Boolean(node.beginKeywordLoc)

  return isPrismNodeType(node, "CaseNode") || isPrismNodeType(node, "CaseMatchNode")
}

function collectBlocks(node: PrismNode): PrismNode[] {
  return node.compactChildNodes().flatMap((child: PrismNode) => {
    if (isPrismNodeType(child, "BlockNode") || isPrismNodeType(child, "LambdaNode")) return [child]

    return collectBlocks(child)
  })
}
