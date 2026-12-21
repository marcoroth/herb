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

class ConstructedRenderCollector extends PrismVisitor {
  readonly offsets = new Set<number>()

  override visitStatementsNode(node: PrismNodes.StatementsNode): void {
    let binding: string | null = null

    for (const statement of node.body) {
      if (isPrismNodeType(statement, "LocalVariableWriteNode")) {
        binding = constructsComponent(statement.value) ? statement.name : null

        continue
      }

      if (binding && isPrismNodeType(statement, "CallNode") && !statement.receiver && statement.name === "render") {
        const arguments_ = statement.arguments_?.arguments_ ?? []
        const object = arguments_[0]

        if (isPrismNodeType(object, "LocalVariableReadNode") && object.name === binding) {
          this.offsets.add(object.location.startOffset)

          if (!statement.block && arguments_.length === 1) continue
        }
      }

      // Other Ruby statements (including render blocks) can change the binding.
      binding = null
    }

    this.visitChildNodes(node)
  }
}

class ActionViewNoImplicitPartialVisitor extends BaseRuleVisitor {
  constructor(ruleName: string, context: Partial<LintContext> | undefined, private readonly constructedRenderOffsets: Set<number>) {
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
    if (this.constructedRenderOffsets.has(expression.node.location.startOffset)) return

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

    const constructed = new ConstructedRenderCollector()

    if (result.value.prismNode) constructed.visit(result.value.prismNode)

    const visitor = new ActionViewNoImplicitPartialVisitor(this.ruleName, context, constructed.offsets)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
