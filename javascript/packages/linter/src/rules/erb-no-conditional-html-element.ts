import dedent from "dedent"

import { ParserRule } from "../types.js"
import { BaseRuleVisitor, erbTagLocation } from "../utils/rule-utils.js"

import { DEFAULT_FRAMEWORK, isERBUnlessNode } from "@herb-tools/core"

import type { ParseResult, HTMLConditionalElementNode } from "@herb-tools/core"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"

class ERBNoConditionalHTMLElementRuleVisitor extends BaseRuleVisitor {
  private openConditional: HTMLConditionalElementNode["open_conditional"] = null

  visitHTMLConditionalElementNode(node: HTMLConditionalElementNode): void {
    const tagName = node.tag_name?.value || "element"
    const condition = node.condition || "condition"
    const opening = node.open_conditional ?? node.open_tag
    const enclosingConditional = this.openConditional

    this.openConditional = node.open_conditional ?? enclosingConditional

    this.addOffense(
      dedent`
        Avoid opening and closing \`<${tagName}>\` tags in separate conditional blocks with the same condition. \
        This pattern is difficult to read and maintain. ${this.suggestionFor(tagName, condition)}
      `,
      opening ? erbTagLocation(opening) : node.location,
    )

    this.visitChildNodes(node)

    this.openConditional = enclosingConditional
  }

  private suggestionFor(tagName: string, condition: string): string {
    if ((this.context.framework ?? DEFAULT_FRAMEWORK) !== "actionview") {
      return "Keep the opening and closing tag in the same branch, or build the content once and wrap it conditionally."
    }

    const wrapped = `content_tag(:${tagName}, content)`
    const branches = isERBUnlessNode(this.openConditional) ? `content : ${wrapped}` : `${wrapped} : content`

    return dedent`
      Consider using a \`capture\` block instead:

        <% content = capture do %>
          ... your content here ...
        <% end %>

        <%= ${condition} ? ${branches} %>
    `
  }
}

export class ERBNoConditionalHTMLElementRule extends ParserRule {
  static ruleName = "erb-no-conditional-html-element"
  static introducedIn = this.version("0.9.0")
  static defaultEnabledIn = this.version("0.9.0")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error"
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new ERBNoConditionalHTMLElementRuleVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
