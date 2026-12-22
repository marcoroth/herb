import { BaseRuleVisitor } from "../utils/rule-utils.js"
import { ParserRule } from "../types.js"
import { constructsObject, isStaticPartialPath, rootReceiver } from "../utils/prism-rule-utils.js"
import { isComponentTemplate } from "../utils/file-utils.js"
import { renderPartialExpression } from "@herb-tools/analysis"

import { isERBOutputNode, isPrismNodeType, locationFromByteOffset, PrismVisitor, SourcePath } from "@herb-tools/core"

import type { ERBRenderNode, ParseResult, ParserOptions, PrismNode, PrismNodes } from "@herb-tools/core"
import type { FullRuleConfig, LintContext, UnboundLintOffense } from "../types.js"

const SEQUENTIAL_NODES = [
  "ProgramNode",
  "StatementsNode",
  "ParenthesesNode",
  "ArgumentsNode",
  "ElseNode",
] as const

const JUMP_NODES = [
  "BreakNode",
  "NextNode",
  "RedoNode",
  "RetryNode",
  "ReturnNode",
] as const

const OTHER_BINDING_NODES = [
  "LocalVariableTargetNode",
  "LocalVariableOperatorWriteNode",
  "LocalVariableOrWriteNode",
  "LocalVariableAndWriteNode",
  "RequiredParameterNode",
  "OptionalParameterNode",
  "RestParameterNode",
  "RequiredKeywordParameterNode",
  "OptionalKeywordParameterNode",
  "KeywordRestParameterNode",
  "BlockParameterNode",
  "BlockLocalVariableNode",
] as const

function containsBreak(node: PrismNode | null): boolean {
  if (!node) return false
  if (isPrismNodeType(node, "BreakNode")) return true

  return node.childNodes().some((child: PrismNode | null) => containsBreak(child))
}

function constructsComponent(node: PrismNode): boolean {
  if (!isPrismNodeType(node, "CallNode") || node.name !== "new") return false

  const receiver = node.receiver

  if (!isPrismNodeType(receiver, "ConstantReadNode") && !isPrismNodeType(receiver, "ConstantPathNode")) return false

  return receiver.name?.endsWith("Component") ?? false
}

class ComponentLocalCollector extends PrismVisitor {
  private readonly otherLocals = new Set<string>()
  private readonly componentReads = new Map<number, string>()
  private assigned: Set<string> | null = new Set()

  get componentReadOffsets(): Set<number> {
    const reads = [...this.componentReads].filter(([_offset, name]) => !this.otherLocals.has(name))

    return new Set(reads.map(([offset]) => offset))
  }

  override visitChildNodes(node: PrismNode): void {
    if (OTHER_BINDING_NODES.some(type => isPrismNodeType(node, type)) && node.name) {
      this.otherLocals.add(node.name)
    }

    if (SEQUENTIAL_NODES.some(type => isPrismNodeType(node, type))) {
      super.visitChildNodes(node)
    } else {
      node.childNodes().forEach((child: PrismNode | null) => this.visitOptional(child))
    }

    if (JUMP_NODES.some(type => isPrismNodeType(node, type))) this.assigned = null
  }

  override visitLocalVariableReadNode(node: PrismNodes.LocalVariableReadNode): void {
    if (this.assigned?.has(node.name)) this.componentReads.set(node.location.startOffset, node.name)
  }

  override visitLocalVariableWriteNode(node: PrismNodes.LocalVariableWriteNode): void {
    this.visit(node.value)

    if (!constructsComponent(node.value)) {
      this.otherLocals.add(node.name)
    } else if (this.assigned) {
      this.assigned = new Set([...this.assigned, node.name])
    }
  }

  override visitCallNode(node: PrismNodes.CallNode): void {
    if (node.receiver) this.visit(node.receiver)

    if (node.isSafeNavigation()) {
      this.visitOptional(node.arguments_)
    } else if (node.arguments_) {
      this.visit(node.arguments_)
    }

    this.visitOptional(node.block)

    if (!node.receiver && node.name === "raise") this.assigned = null
  }

  override visitAndNode(node: PrismNodes.AndNode): void {
    this.visit(node.left)
    this.visitOptional(node.right)
  }

  override visitOrNode(node: PrismNodes.OrNode): void {
    this.visit(node.left)
    this.visitOptional(node.right)
  }

  override visitIfNode(node: PrismNodes.IfNode): void {
    this.visit(node.predicate)
    this.visitBranches([node.statements, node.subsequent])
  }

  override visitUnlessNode(node: PrismNodes.UnlessNode): void {
    this.visit(node.predicate)
    this.visitBranches([node.statements, node.elseClause])
  }

  override visitCaseNode(node: PrismNodes.CaseNode): void {
    if (node.predicate) this.visit(node.predicate)

    this.visitBranches([...node.conditions, node.elseClause])
  }

  override visitCaseMatchNode(node: PrismNodes.CaseMatchNode): void {
    if (node.predicate) this.visit(node.predicate)

    this.visitBranches([...node.conditions, node.elseClause])
  }

  override visitWhenNode(node: PrismNodes.WhenNode): void {
    node.conditions.forEach((condition: PrismNode) => this.visitOptional(condition))

    if (node.statements) this.visit(node.statements)
  }

  override visitInNode(node: PrismNodes.InNode): void {
    this.visitOptional(node.pattern)

    if (node.statements) this.visit(node.statements)
  }

  override visitWhileNode(node: PrismNodes.WhileNode): void {
    this.visitLoop(node)
  }

  override visitUntilNode(node: PrismNodes.UntilNode): void {
    this.visitLoop(node)
  }

  override visitForNode(node: PrismNodes.ForNode): void {
    this.visit(node.collection)
    this.visitOptional(node.index)
    this.visitOptional(node.statements)
  }

  override visitBeginNode(node: PrismNodes.BeginNode): void {
    const before = this.assigned

    if (node.statements) this.visit(node.statements)
    if (node.elseClause) this.visit(node.elseClause)

    const completed = this.assigned

    this.assigned = before
    this.visitOptional(node.rescueClause)
    this.visitOptional(node.ensureClause)

    if (!node.rescueClause) this.assigned = completed
  }

  private visitLoop(node: PrismNodes.WhileNode | PrismNodes.UntilNode): void {
    if (node.isBeginModifier()) {
      this.visitOptional(node.statements)
      this.visitOptional(node.predicate)
    } else {
      const before = this.assigned

      this.visit(node.predicate)
      this.visitOptional(node.statements)

      if (containsBreak(node.predicate)) this.assigned = before
    }
  }

  private visitOptional(node: PrismNode | null): void {
    if (!node) return

    const before = this.assigned

    this.visit(node)
    this.assigned = before
  }

  private visitBranches(branches: (PrismNode | null)[]): void {
    const before = this.assigned

    const outcomes = branches.map(branch => {
      this.assigned = before

      if (branch) this.visit(branch)

      return this.assigned
    }).filter(outcome => outcome !== null)

    this.assigned = outcomes.length === 0
      ? null
      : new Set([...outcomes[0]].filter(name => outcomes.every(outcome => outcome.has(name))))
  }
}

class ActionViewNoImplicitPartialVisitor extends BaseRuleVisitor {
  constructor(ruleName: string, context: Partial<LintContext> | undefined, private readonly componentReadOffsets: Set<number>) {
    super(ruleName, context)
  }

  visitERBRenderNode(node: ERBRenderNode): void {
    this.checkRender(node)

    this.visitChildNodes(node)
  }

  private checkRender(node: ERBRenderNode): void {
    const call = node.prismNode
    const source = node.source

    if (!call || !source) return
    if (!isERBOutputNode(node)) return
    if (this.passesBlock(node, call)) return

    const expression = renderPartialExpression(call)

    if (!expression) return
    if (expression.explicit) return
    if (isStaticPartialPath(expression.node)) return
    if (isPrismNodeType(expression.node, "InterpolatedStringNode")) return
    if (this.isRenderableObject(expression.node)) return
    if (isPrismNodeType(expression.node, "LocalVariableReadNode") && this.componentReadOffsets.has(expression.node.location.startOffset)) return

    const object = node.keywords?.object?.value

    this.addOffense(
      `Rails derives the partial from \`to_partial_path\`${object ? ` on \`${object}\`` : ""} when the template renders, so the template this renders is not named in this \`<%= render %>\` call. Name it explicitly with \`<%= render partial: "...", object: @post %>\` for a single record or \`<%= render partial: "...", collection: @posts %>\` for many, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.`,
      locationFromByteOffset(source, expression.node.location.startOffset, expression.node.location.length),
    )
  }

  private rendersComponentCollection(node: PrismNode): boolean {
    let current: PrismNode | undefined = node

    while (current) {
      if (isPrismNodeType(current, "CallNode") && current.name === "with_collection") return true

      current = current.receiver ?? undefined
    }

    return false
  }

  private passesBlock(node: ERBRenderNode, call: PrismNode): boolean {
    return node.end_node !== null || isPrismNodeType(call.block, "BlockNode") || isPrismNodeType(call.block, "BlockArgumentNode")
  }

  private isRenderableObject(node: PrismNode): boolean {
    if (constructsObject(node)) return true
    if (this.rendersComponentCollection(node)) return true

    const root = rootReceiver(node)

    return isPrismNodeType(root, "ConstantReadNode") || isPrismNodeType(root, "ConstantPathNode")
  }
}

export class ActionViewNoImplicitPartialRule extends ParserRule {
  static ruleName = "actionview-no-implicit-partial"
  static introducedIn = this.version("0.11.0")
  static defaultEnabledIn = this.version("0.11.0")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "info",
      frameworks: ["actionview"],
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      render_nodes: true,
      prism_nodes: true,
      prism_program: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const fileName = context?.fileName
    if (fileName && isComponentTemplate(new SourcePath(fileName, { projectPath: context?.projectPath }).absolutePath)) return []

    const collector = new ComponentLocalCollector()

    if (result.value.prismNode) collector.visit(result.value.prismNode)

    const visitor = new ActionViewNoImplicitPartialVisitor(this.ruleName, context, collector.componentReadOffsets)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
