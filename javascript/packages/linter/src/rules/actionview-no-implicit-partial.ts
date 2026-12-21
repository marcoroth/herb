import { BaseRuleVisitor } from "../utils/rule-utils.js"
import { ParserRule } from "../types.js"
import { constructsObject, isStaticPartialPath, rootReceiver } from "../utils/prism-rule-utils.js"
import { isComponentTemplate } from "../utils/file-utils.js"
import { renderPartialExpression } from "@herb-tools/analysis"

import { isERBOutputNode, isPrismNodeType, locationFromByteOffset, PrismVisitor, SourcePath, Visitor } from "@herb-tools/core"

import type { ERBNode, ERBRenderNode, ParseResult, ParserOptions, PrismNode, PrismNodes } from "@herb-tools/core"
import type { FullRuleConfig, LintContext, UnboundLintOffense } from "../types.js"

function constructsComponent(node: PrismNode): boolean {
  if (!isPrismNodeType(node, "CallNode") || node.name !== "new") return false

  const receiver = node.receiver

  if (!isPrismNodeType(receiver, "ConstantReadNode") && !isPrismNodeType(receiver, "ConstantPathNode")) return false

  return receiver.name?.endsWith("Component") ?? false
}

class LocalBindingCollector extends PrismVisitor {
  readonly components = new Set<string>()
  readonly others = new Set<string>()

  override visitLocalVariableWriteNode(node: PrismNodes.LocalVariableWriteNode): void {
    this.bind(node.name, constructsComponent(node.value))
    this.visitChildNodes(node)
  }

  override visitLocalVariableOperatorWriteNode(node: PrismNodes.LocalVariableOperatorWriteNode): void {
    this.bind(node.name, false)
    this.visitChildNodes(node)
  }

  override visitLocalVariableOrWriteNode(node: PrismNodes.LocalVariableOrWriteNode): void {
    this.bind(node.name, false)
    this.visitChildNodes(node)
  }

  override visitLocalVariableAndWriteNode(node: PrismNodes.LocalVariableAndWriteNode): void {
    this.bind(node.name, false)
    this.visitChildNodes(node)
  }

  override visitLocalVariableTargetNode(node: PrismNodes.LocalVariableTargetNode): void {
    this.bind(node.name, false)
  }

  override visitRequiredParameterNode(node: PrismNodes.RequiredParameterNode): void {
    this.bind(node.name, false)
  }

  override visitOptionalParameterNode(node: PrismNodes.OptionalParameterNode): void {
    this.bind(node.name, false)
    this.visitChildNodes(node)
  }

  override visitRequiredKeywordParameterNode(node: PrismNodes.RequiredKeywordParameterNode): void {
    this.bind(node.name, false)
  }

  override visitOptionalKeywordParameterNode(node: PrismNodes.OptionalKeywordParameterNode): void {
    this.bind(node.name, false)
    this.visitChildNodes(node)
  }

  override visitRestParameterNode(node: PrismNodes.RestParameterNode): void {
    if (node.name) this.bind(node.name, false)
  }

  override visitKeywordRestParameterNode(node: PrismNodes.KeywordRestParameterNode): void {
    if (node.name) this.bind(node.name, false)
  }

  override visitBlockParameterNode(node: PrismNodes.BlockParameterNode): void {
    if (node.name) this.bind(node.name, false)
  }

  override visitBlockLocalVariableNode(node: PrismNodes.BlockLocalVariableNode): void {
    this.bind(node.name, false)
  }

  get componentLocals(): Set<string> {
    return new Set([...this.components].filter(name => !this.others.has(name)))
  }

  private bind(name: string, component: boolean): void {
    if (component) this.components.add(name)
    else this.others.add(name)
  }
}

class ERBPrismCollector extends Visitor {
  readonly bindings = new LocalBindingCollector()

  visitERBNode(node: ERBNode): void {
    const prismNode = (node as ERBNode & { prismNode?: PrismNode | null }).prismNode

    if (prismNode) this.bindings.visit(prismNode)
  }
}

class ActionViewNoImplicitPartialVisitor extends BaseRuleVisitor {
  constructor(ruleName: string, context: Partial<LintContext> | undefined, private readonly componentLocals: Set<string>) {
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
    if (isPrismNodeType(expression.node, "LocalVariableReadNode") && this.componentLocals.has(expression.node.name)) return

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
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const fileName = context?.fileName
    if (fileName && isComponentTemplate(new SourcePath(fileName, { projectPath: context?.projectPath }).absolutePath)) return []

    const collector = new ERBPrismCollector()

    collector.visit(result.value)

    const visitor = new ActionViewNoImplicitPartialVisitor(this.ruleName, context, collector.bindings.componentLocals)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
