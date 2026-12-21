import { BaseRuleVisitor } from "../utils/rule-utils.js"
import { ParserRule } from "../types.js"
import { constructsObject, isStaticPartialPath, rootReceiver } from "../utils/prism-rule-utils.js"
import { isComponentTemplate } from "../utils/file-utils.js"
import { renderPartialExpression } from "@herb-tools/analysis"

import { isERBOutputNode, isPrismNodeType, locationFromByteOffset, PrismVisitor, SourcePath } from "@herb-tools/core"

import type { ERBRenderNode, ParseResult, ParserOptions, PrismNode, PrismNodes } from "@herb-tools/core"
import type { FullRuleConfig, LintContext, UnboundLintOffense } from "../types.js"

function constructsComponent(node: PrismNode): boolean {
  if (!isPrismNodeType(node, "CallNode") || node.name !== "new") return false

  const receiver = node.receiver

  if (!isPrismNodeType(receiver, "ConstantReadNode") && !isPrismNodeType(receiver, "ConstantPathNode")) return false

  return receiver.name?.endsWith("Component") ?? false
}

class ComponentLocalCollector extends PrismVisitor {
  private readonly otherLocals = new Set<string>()
  private readonly componentReads = new Map<number, string>()
  private assigned = new Set<string>()

  get componentReadOffsets(): Set<number> {
    const reads = [...this.componentReads].filter(([_offset, name]) => !this.otherLocals.has(name))

    return new Set(reads.map(([offset]) => offset))
  }

  override visitLocalVariableReadNode(node: PrismNodes.LocalVariableReadNode): void {
    if (this.assigned.has(node.name)) this.componentReads.set(node.location.startOffset, node.name)
  }

  override visitLocalVariableWriteNode(node: PrismNodes.LocalVariableWriteNode): void {
    this.visitChildNodes(node)

    if (constructsComponent(node.value)) {
      this.assigned.add(node.name)
    } else {
      this.otherLocals.add(node.name)
    }
  }

  override visitLocalVariableOperatorWriteNode(node: PrismNodes.LocalVariableOperatorWriteNode): void {
    this.otherLocals.add(node.name)
    this.visitChildNodes(node)
  }

  override visitLocalVariableOrWriteNode(node: PrismNodes.LocalVariableOrWriteNode): void {
    this.otherLocals.add(node.name)
    this.visitChildNodes(node)
  }

  override visitLocalVariableAndWriteNode(node: PrismNodes.LocalVariableAndWriteNode): void {
    this.otherLocals.add(node.name)
    this.visitChildNodes(node)
  }

  override visitLocalVariableTargetNode(node: PrismNodes.LocalVariableTargetNode): void {
    this.otherLocals.add(node.name)
  }

  override visitRequiredParameterNode(node: PrismNodes.RequiredParameterNode): void {
    this.otherLocals.add(node.name)
  }

  override visitOptionalParameterNode(node: PrismNodes.OptionalParameterNode): void {
    this.otherLocals.add(node.name)
    this.visitChildNodes(node)
  }

  override visitRequiredKeywordParameterNode(node: PrismNodes.RequiredKeywordParameterNode): void {
    this.otherLocals.add(node.name)
  }

  override visitOptionalKeywordParameterNode(node: PrismNodes.OptionalKeywordParameterNode): void {
    this.otherLocals.add(node.name)
    this.visitChildNodes(node)
  }

  override visitRestParameterNode(node: PrismNodes.RestParameterNode): void {
    if (node.name) this.otherLocals.add(node.name)
  }

  override visitKeywordRestParameterNode(node: PrismNodes.KeywordRestParameterNode): void {
    if (node.name) this.otherLocals.add(node.name)
  }

  override visitBlockParameterNode(node: PrismNodes.BlockParameterNode): void {
    if (node.name) this.otherLocals.add(node.name)
  }

  override visitBlockLocalVariableNode(node: PrismNodes.BlockLocalVariableNode): void {
    this.otherLocals.add(node.name)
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

  override visitAndNode(node: PrismNodes.AndNode): void {
    this.visit(node.left)
    this.visitBranches([node.right, null])
  }

  override visitOrNode(node: PrismNodes.OrNode): void {
    this.visit(node.left)
    this.visitBranches([node.right, null])
  }

  override visitBeginNode(node: PrismNodes.BeginNode): void {
    if (node.rescueClause) {
      this.visitOptionalChildNodes(node)
    } else {
      this.visitChildNodes(node)
    }
  }

  override visitRescueNode(node: PrismNodes.RescueNode): void {
    this.visitOptionalChildNodes(node)
  }

  override visitRescueModifierNode(node: PrismNodes.RescueModifierNode): void {
    this.visitOptionalChildNodes(node)
  }

  override visitWhileNode(node: PrismNodes.WhileNode): void {
    this.visitOptionalChildNodes(node)
  }

  override visitUntilNode(node: PrismNodes.UntilNode): void {
    this.visitOptionalChildNodes(node)
  }

  override visitForNode(node: PrismNodes.ForNode): void {
    this.visitOptionalChildNodes(node)
  }

  override visitBlockNode(node: PrismNodes.BlockNode): void {
    this.visitOptionalChildNodes(node)
  }

  override visitLambdaNode(node: PrismNodes.LambdaNode): void {
    this.visitOptionalChildNodes(node)
  }

  private visitOptionalChildNodes(node: PrismNode): void {
    const before = new Set(this.assigned)

    this.visitChildNodes(node)
    this.assigned = before
  }

  private visitBranches(branches: (PrismNode | null)[]): void {
    const before = this.assigned

    const outcomes = branches.map(branch => {
      this.assigned = new Set(before)

      if (branch) this.visit(branch)

      return this.assigned
    })

    this.assigned = new Set([...outcomes[0]].filter(name => outcomes.every(outcome => outcome.has(name))))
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
    if (this.componentReadOffsets.has(expression.node.location.startOffset)) return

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
