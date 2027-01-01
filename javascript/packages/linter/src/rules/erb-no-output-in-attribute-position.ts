import { ParserRule } from "../types.js"
import { BaseRuleVisitor } from "../utils/rule-utils.js"
import { isTagAttributesCall, isConditionalTagAttributesCall } from "../utils/action-view-utils.js"
import { isERBOutputNode } from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { ParseResult, ERBContentNode, HTMLAttributeNode, HTMLOpenTagNode, ParserOptions } from "@herb-tools/core"

class ERBNoOutputInAttributePositionVisitor extends BaseRuleVisitor {
  private inAttributePosition = false

  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    this.withAttributePosition(true, () => super.visitHTMLOpenTagNode(node))
  }

  visitHTMLAttributeNode(node: HTMLAttributeNode): void {
    this.withAttributePosition(false, () => super.visitHTMLAttributeNode(node))
  }

  visitERBContentNode(node: ERBContentNode): void {
    if (this.inAttributePosition) {
      this.checkOutput(node)
    }

    super.visitERBContentNode(node)
  }

  private withAttributePosition(value: boolean, callback: () => void): void {
    const previous = this.inAttributePosition
    this.inAttributePosition = value

    callback()

    this.inAttributePosition = previous
  }

  private checkOutput(node: ERBContentNode): void {
    if (!isERBOutputNode(node)) return

    const prismNode = node.prismNode
    if (prismNode && isTagAttributesCall(prismNode)) return

    if (prismNode && isConditionalTagAttributesCall(prismNode)) {
      this.addOffense(
        "Avoid using conditional `tag.attributes` in attribute position. Use `<% if ... %><%= tag.attributes(...) %><% end %>` instead.",
        node.location,
      )

      return
    }

    this.addOffense(
      "Avoid `<%= %>` in attribute position. Use `<% if ... %>` with static attributes instead.",
      node.location,
    )
  }
}

export class ERBNoOutputInAttributePositionRule extends ParserRule {
  static ruleName = "erb-no-output-in-attribute-position"
  static introducedIn = this.version("0.9.0")
  static defaultEnabledIn = this.version("0.9.0")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error"
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      prism_nodes: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new ERBNoOutputInAttributePositionVisitor(this.ruleName, context)
    visitor.visit(result.value)
    return visitor.offenses
  }
}
