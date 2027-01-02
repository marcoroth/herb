import { ParserRule } from "../types.js"
import { ElementStackVisitor } from "../utils/rule-utils.js"

import { getSVGElement } from "@herb-tools/core"

import type {
  UnboundLintOffense,
  LintContext,
  FullRuleConfig,
} from "../types.js"
import type {
  HTMLOpenTagNode,
  ERBOpenTagNode,
  Token,
  ParseResult,
  ParserOptions,
} from "@herb-tools/core"

class SVGNoDeprecatedTagsVisitor extends ElementStackVisitor {
  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    this.checkTagName(node.tag_name)
    super.visitHTMLOpenTagNode(node)
  }

  visitERBOpenTagNode(node: ERBOpenTagNode): void {
    this.checkTagName(node.tag_name)
    super.visitERBOpenTagNode(node)
  }

  private checkTagName(tagNameToken: Token | null): void {
    if (this.isInsideElementAcrossCallers("svg") !== "always") return

    const tagName = tagNameToken?.value
    if (!tagName || !getSVGElement(tagName)?.isDeprecated) return

    this.addOffense(
      `SVG element \`<${tagName}>\` is deprecated and no longer supported in modern browsers.`,
      tagNameToken.location,
      undefined,
      undefined,
      ["deprecated"],
    )
  }
}

export class SVGNoDeprecatedTagsRule extends ParserRule {
  static ruleName = "svg-no-deprecated-tags"
  static needsPartialCallerIndex = true
  static introducedIn = this.version("0.11.0")
  static defaultEnabledIn = this.version("0.11.0")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error",
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      action_view_helpers: true,
      prism_nodes: true,
    }
  }

  check(
    result: ParseResult,
    context?: Partial<LintContext>,
  ): UnboundLintOffense[] {
    const visitor = new SVGNoDeprecatedTagsVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
