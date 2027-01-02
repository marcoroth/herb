import { ParserRule } from "../types.js"
import { ElementStackVisitor } from "../utils/rule-utils.js"

import { getMathMLElement } from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { HTMLOpenTagNode, ERBOpenTagNode, Token, ParseResult, ParserOptions } from "@herb-tools/core"

export const DEPRECATED_MATHML_ELEMENT_REPLACEMENTS: Record<string, string> = {
  maction: "Use JavaScript to make the formula interactive instead.",
  malignmark: "Align the content with the columns of an `<mtable>` instead.",
  mfenced: "Use `<mrow>` with an `<mo>` for each fence and separator instead.",
  mglyph: "Use an `<img>` inside `<mtext>` instead.",
  mlabeledtr: "Use `<mtr>` with the label in its own `<mtd>` instead.",
  none: "Use an empty `<mrow>` instead.",
}

class MathMLNoDeprecatedTagsVisitor extends ElementStackVisitor {
  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    this.checkTagName(node.tag_name)
    super.visitHTMLOpenTagNode(node)
  }

  visitERBOpenTagNode(node: ERBOpenTagNode): void {
    this.checkTagName(node.tag_name)
    super.visitERBOpenTagNode(node)
  }

  private checkTagName(tagNameToken: Token | null): void {
    if (this.isInsideElementAcrossCallers("math") !== "always") return

    const tagName = tagNameToken?.value
    if (!tagName) return

    const element = getMathMLElement(tagName)
    if (!element?.isDeprecated) return

    const replacement = DEPRECATED_MATHML_ELEMENT_REPLACEMENTS[element.name]

    this.addOffense(
      `MathML element \`<${tagName}>\` is deprecated. ${replacement}`,
      tagNameToken.location,
      undefined,
      undefined,
      ["deprecated"],
    )
  }
}

export class MathMLNoDeprecatedTagsRule extends ParserRule {
  static ruleName = "mathml-no-deprecated-tags"
  static needsPartialCallerIndex = true
  static introducedIn = this.version("unreleased")
  static defaultEnabledIn = this.version("unreleased")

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

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new MathMLNoDeprecatedTagsVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
