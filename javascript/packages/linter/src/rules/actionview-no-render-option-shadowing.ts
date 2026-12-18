import { BaseRuleVisitor } from "../utils/rule-utils.js"
import { ParserRule } from "../types.js"

import { HELPER_REGISTRY, isPrismNodeType, isRubyRenderLocalNode } from "@herb-tools/core"

import type { ERBRenderNode, ParseResult, ParserOptions, RubyRenderLocalNode } from "@herb-tools/core"
import type { FullRuleConfig, LintContext, UnboundLintOffense } from "../types.js"

const REPORTED_BY_PARSER = new Set(["partial", "locals"])

const RENDER_OPTIONS = new Set(
  (HELPER_REGISTRY.render?.options ?? [])
    .map(option => option.name)
    .filter(name => !REPORTED_BY_PARSER.has(name)),
)

class ActionViewNoRenderOptionShadowingVisitor extends BaseRuleVisitor {
  visitERBRenderNode(node: ERBRenderNode): void {
    this.checkRender(node)

    this.visitChildNodes(node)
  }

  private checkRender(node: ERBRenderNode): void {
    if (!this.isShorthandForm(node)) return

    const hasBlock = Boolean(node.prismNode?.block)

    for (const local of node.keywords?.locals ?? []) {
      if (!isRubyRenderLocalNode(local)) continue

      this.checkLocal(local, hasBlock)
    }
  }

  private isShorthandForm(node: ERBRenderNode): boolean {
    const call = node.prismNode

    if (!isPrismNodeType(call, "CallNode")) return false

    const [first] = call.arguments_?.arguments_ ?? []

    if (!first) return false

    return !isPrismNodeType(first, "KeywordHashNode")
  }

  private checkLocal(local: RubyRenderLocalNode, hasBlock: boolean): void {
    const name = local.name?.value

    if (!name) return
    if (!RENDER_OPTIONS.has(name)) return

    const shorthand = hasBlock ? `render "partial", ... do` : `render "partial", ...`
    const keywordForm = hasBlock ? `render layout: "...", ... do` : `render partial: "...", ...`

    this.addOffense(
      `\`${name}:\` is passed to the partial as a local, but \`${name}:\` is also a \`render\` option. The shorthand \`${shorthand}\` form turns every keyword into a local, while \`${keywordForm}\` reads the same keyword as the option, so the call means something different depending on how it is written. Pass it in an explicit \`locals: { ${name}: ... }\` hash so it can only be read as a local.`,
      local.name!.location,
    )
  }
}

export class ActionViewNoRenderOptionShadowingRule extends ParserRule {
  static ruleName = "actionview-no-render-option-shadowing"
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
    const visitor = new ActionViewNoRenderOptionShadowingVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
