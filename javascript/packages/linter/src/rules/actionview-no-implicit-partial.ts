import { BaseRuleVisitor } from "../utils/rule-utils.js"
import { ParserRule } from "../types.js"
import { constructsObject, isStaticPartialPath, rootReceiver } from "../utils/prism-rule-utils.js"
import { isComponentTemplate } from "../utils/file-utils.js"
import { renderPartialExpression } from "@herb-tools/analysis"

import { isERBOutputNode, isPrismNodeType, locationFromByteOffset, SourcePath } from "@herb-tools/core"

import type { ERBRenderNode, ParseResult, ParserOptions, PrismNode } from "@herb-tools/core"
import type { FullRuleConfig, LintContext, UnboundLintOffense } from "../types.js"

class ActionViewNoImplicitPartialVisitor extends BaseRuleVisitor {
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

    const visitor = new ActionViewNoImplicitPartialVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
