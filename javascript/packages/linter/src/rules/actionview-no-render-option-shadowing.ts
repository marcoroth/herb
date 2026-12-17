import { BaseRuleVisitor } from "../utils/rule-utils.js"
import { ParserRule } from "../types.js"

import { HELPER_REGISTRY, isPrismNodeType, isRubyRenderLocalNode, substringFromByteOffset } from "@herb-tools/core"

import type { ERBRenderNode, ParseResult, ParserOptions, PrismNode, RubyRenderLocalNode } from "@herb-tools/core"
import type { BaseAutofixContext, FullRuleConfig, LintContext, LintOffense, Mutable, UnboundLintOffense } from "../types.js"

const REPORTED_BY_PARSER = new Set(["partial", "locals"])

const RENDER_OPTIONS = new Set(
  (HELPER_REGISTRY.render?.options ?? [])
    .map(option => option.name)
    .filter(name => !REPORTED_BY_PARSER.has(name)),
)

interface RenderOptionShadowingAutofixContext extends BaseAutofixContext {
  node: Mutable<ERBRenderNode>
  original: string
  replacement: string
}

class ActionViewNoRenderOptionShadowingVisitor extends BaseRuleVisitor<RenderOptionShadowingAutofixContext> {
  visitERBRenderNode(node: ERBRenderNode): void {
    this.checkRender(node)

    this.visitChildNodes(node)
  }

  private checkRender(node: ERBRenderNode): void {
    const call = node.prismNode

    if (!isPrismNodeType(call, "CallNode")) return

    const [partial, keywordHash] = call.arguments_?.arguments_ ?? []

    if (!partial || isPrismNodeType(partial, "KeywordHashNode")) return

    const autofixContext = this.autofixContextFor(node, call, partial, keywordHash)

    for (const local of node.keywords?.locals ?? []) {
      if (!isRubyRenderLocalNode(local)) continue

      this.checkLocal(local, autofixContext)
    }
  }

  private checkLocal(local: RubyRenderLocalNode, autofixContext: RenderOptionShadowingAutofixContext | undefined): void {
    const name = local.name?.value

    if (!name) return
    if (!RENDER_OPTIONS.has(name)) return

    this.addOffense(
      `\`${name}:\` is passed to the partial as a local, but \`${name}:\` is also a \`render\` option. The shorthand \`render "partial", ...\` form turns every keyword into a local, while \`render partial: "...", ...\` reads the same keyword as the option, so the call means something different depending on how it is written. Pass it in an explicit \`locals: { ${name}: ... }\` hash so it can only be read as a local.`,
      local.name!.location,
      autofixContext,
    )
  }

  private autofixContextFor(node: ERBRenderNode, call: PrismNode, partial: PrismNode, keywordHash: PrismNode | undefined): RenderOptionShadowingAutofixContext | undefined {
    const source = node.source

    if (!source) return undefined
    if (call.block) return undefined
    if (call.arguments_?.arguments_?.length !== 2) return undefined
    if (!isPrismNodeType(partial, "StringNode") && !isPrismNodeType(partial, "InterpolatedStringNode")) return undefined
    if (!isPrismNodeType(keywordHash, "KeywordHashNode")) return undefined
    if ((node.keywords?.state ?? []).length > 0) return undefined

    const start = partial.location.startOffset
    const end = keywordHash.location.startOffset + keywordHash.location.length

    const original = substringFromByteOffset(source, start, end - start)
    const partialText = substringFromByteOffset(source, start, partial.location.length)
    const localsText = substringFromByteOffset(source, keywordHash.location.startOffset, keywordHash.location.length)

    return {
      node: node as Mutable<ERBRenderNode>,
      nodeType: "AST_ERB_CONTENT_NODE",
      original,
      replacement: `partial: ${partialText}, locals: { ${localsText} }`,
    }
  }
}

export class ActionViewNoRenderOptionShadowingRule extends ParserRule<RenderOptionShadowingAutofixContext> {
  static ruleName = "actionview-no-render-option-shadowing"
  static introducedIn = this.version("0.11.0")
  static defaultEnabledIn = this.version("0.11.0")
  static autocorrectable = true
  static autofixRequiresContext = true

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

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense<RenderOptionShadowingAutofixContext>[] {
    const visitor = new ActionViewNoRenderOptionShadowingVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }

  autofix(offense: LintOffense<RenderOptionShadowingAutofixContext>, result: ParseResult): ParseResult | null {
    if (!offense.autofixContext) return null

    const { node, original, replacement } = offense.autofixContext
    const content = node.content

    if (!content) return null

    const index = content.value.indexOf(original)

    if (index === -1) return null
    if (content.value.indexOf(original, index + 1) !== -1) return null

    content.value = content.value.slice(0, index) + replacement + content.value.slice(index + original.length)

    return result
  }
}
