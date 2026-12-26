import { ParserRule } from "../types.js"
import { BaseRuleVisitor } from "../utils/rule-utils.js"
import { isStaticPartialPath } from "../utils/prism-rule-utils.js"
import { renderPartialExpression } from "@herb-tools/analysis"
import { isERBCommentNode, isERBOutputNode, isNode, isPrismNodeType, HTMLTextNode } from "@herb-tools/core"

import type { ERBIterationBlockNode, ERBRenderNode, Node, ParseResult, ParserOptions } from "@herb-tools/core"
import type { FullRuleConfig, LintContext, UnboundLintOffense } from "../types.js"

class PreferCollectionRenderVisitor extends BaseRuleVisitor {
  visitERBIterationBlockNode(node: ERBIterationBlockNode): void {
    this.checkIterationBlock(node)

    this.visitChildNodes(node)
  }

  private checkIterationBlock(node: ERBIterationBlockNode): void {
    if (node.message?.value !== "each") return

    const receiver = node.receiver?.value
    if (!receiver) return

    const blockArgument = this.singleBlockArgumentName(node)
    if (!blockArgument) return

    const render = this.singleRenderNodeInBody(node)
    if (!render) return

    const suggestion = this.collectionRenderFor(render, receiver, blockArgument)
    if (!suggestion) return

    this.addOffense(
      `Prefer \`${suggestion}\` over rendering a partial once per iteration. Collection rendering builds the partial once instead of for every item.`,
      node.message!.location,
    )
  }

  private singleBlockArgumentName(node: ERBIterationBlockNode): string | null {
    if (node.block_arguments.length !== 1) return null

    const argument = node.block_arguments[0] as { kind?: string; name?: { value?: string } }

    if (argument.kind !== "positional") return null

    return argument.name?.value ?? null
  }

  private singleRenderNodeInBody(node: ERBIterationBlockNode): ERBRenderNode | null {
    const body = node.body.filter(child => !this.isWhitespaceOnlyText(child) && !isERBCommentNode(child))

    if (body.length !== 1) return null

    const [child] = body

    if (child.type !== "AST_ERB_RENDER_NODE") return null

    const render = child as ERBRenderNode

    return isERBOutputNode(render) ? render : null
  }

  private isWhitespaceOnlyText(node: Node): boolean {
    return isNode(node, HTMLTextNode) && node.content.trim() === ""
  }

  private collectionRenderFor(render: ERBRenderNode, receiver: string, blockArgument: string): string | null {
    const keywords = render.keywords

    if (!keywords) return null

    const partial = keywords.partial?.value
    if (!partial) return null
    if (!isPrismNodeType(render.prismNode, "CallNode")) return null

    const expression = renderPartialExpression(render.prismNode)
    if (!expression || !isStaticPartialPath(expression.node)) return null
    if (isPrismNodeType(expression.node, "IfNode")) return null
    if (this.hasKeywordSplat(render)) return null

    const localName = this.blockArgumentLocalName(render, keywords, partial, blockArgument)
    if (!localName) return null

    if (/^(["'%]|<<)/.test(partial)) return null

    const as = localName === this.collectionLocalNameFor(partial) ? "" : `, as: :${localName}`

    const quoted = partial.replace(/\\|"|#(?=[{@$])/g, "\\$&")

    return `<%= render partial: "${quoted}", collection: ${receiver}${as} %>`
  }

  private blockArgumentLocalName(render: ERBRenderNode, keywords: NonNullable<ERBRenderNode["keywords"]>, partial: string, blockArgument: string): string | null {
    const locals = keywords.locals ?? []

    if (keywords.object?.value === blockArgument) {
      if (locals.length !== 0) return null
      if (!keywords.as_name) return this.collectionLocalNameFor(partial)

      return this.literalAsName(render, keywords.as_name.value)
    }

    if (locals.length !== 1) return null

    const [local] = locals as Array<{ name?: { value?: string }, value?: { content?: string } }>
    if (local.value?.content !== blockArgument) return null

    return local.name?.value ?? null
  }

  private hasKeywordSplat(render: ERBRenderNode): boolean {
    const call = render.prismNode
    if (!isPrismNodeType(call, "CallNode")) return false

    return (call.arguments_?.arguments_ ?? []).some(argument =>
      isPrismNodeType(argument, "KeywordHashNode") && argument.elements.some(element => isPrismNodeType(element, "AssocSplatNode")),
    )
  }

  private literalAsName(render: ERBRenderNode, name: string): string | null {
    if (!/^[a-z_]\w*$/.test(name)) return null

    const call = render.prismNode
    if (!isPrismNodeType(call, "CallNode")) return null
    for (const argument of call.arguments_?.arguments_ ?? []) {
      if (!isPrismNodeType(argument, "KeywordHashNode")) continue
      for (const element of argument.elements ?? []) {
        if (!isPrismNodeType(element, "AssocNode")) continue
        if (!isPrismNodeType(element.key, "SymbolNode") || element.key.unescaped?.value !== "as") continue
        const value = element.value
        if (!isPrismNodeType(value, "SymbolNode") && !isPrismNodeType(value, "StringNode")) return null
        return value.unescaped?.value === name ? name : null
      }
    }

    return null
  }

  private collectionLocalNameFor(partial: string): string {
    const name = partial.split("/").pop() ?? partial

    return name.startsWith("_") ? name.slice(1) : name
  }
}

export class ActionViewPreferCollectionRenderRule extends ParserRule {
  static ruleName = "actionview-prefer-collection-render"
  static introducedIn = this.version("0.11.0")
  static defaultEnabledIn = this.version("0.11.0")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error",
      frameworks: ["actionview"],
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      iteration_nodes: true,
      render_nodes: true,
      prism_nodes: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new PreferCollectionRenderVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
