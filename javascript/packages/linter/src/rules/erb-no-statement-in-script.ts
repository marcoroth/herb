import { ParserRule } from "../types.js"
import { BaseRuleVisitor, erbTagLocation, isJavaScriptTagBlock, javaScriptTagBlockContent } from "../utils/rule-utils.js"
import {
  getTagLocalName,
  getAttribute,
  getStaticAttributeValue,
  isERBNode,
  isERBOutputNode,
  isERBCommentNode,
  isInlineRubyCommentNode,
  isHTMLOpenTagNode,
} from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { ParseResult, ParserOptions, HTMLElementNode, ERBBlockNode, Node } from "@herb-tools/core"

const END_PATTERN = /^\s*end\b/

class ERBNoStatementInScriptVisitor extends BaseRuleVisitor {
  private checkedNodes = new Set<Node>()

  visitHTMLElementNode(node: HTMLElementNode): void {
    if (!isHTMLOpenTagNode(node.open_tag)) {
      super.visitHTMLElementNode(node)
      return
    }

    if (getTagLocalName(node.open_tag) === "script") {
      this.checkScriptElement(node)
    }

    super.visitHTMLElementNode(node)
  }

  visitERBBlockNode(node: ERBBlockNode): void {
    if (isJavaScriptTagBlock(node)) {
      this.checkNodesForStatements(javaScriptTagBlockContent(node))
    }

    super.visitERBBlockNode(node)
  }

  private checkScriptElement(node: HTMLElementNode): void {
    if (!isHTMLOpenTagNode(node.open_tag)) return

    const typeAttribute = getAttribute(node.open_tag, "type")
    const typeValue = typeAttribute ? getStaticAttributeValue(typeAttribute) : null

    if (typeValue === "text/html") {
      return
    }

    if (!node.body || node.body.length === 0) {
      return
    }

    this.checkNodesForStatements(node.body)
  }

  private checkNodesForStatements(nodes: Node[]): void {
    for (const child of nodes) {
      if (!isERBNode(child)) {
        this.checkNodesForStatements(child.compactChildNodes())
        continue
      }

      if (isERBOutputNode(child)) continue
      if ((isERBCommentNode(child) || isInlineRubyCommentNode(child))) continue

      const content = child.content?.value || ""

      if (END_PATTERN.test(content)) continue
      if (this.checkedNodes.has(child)) continue

      this.checkedNodes.add(child)

      this.addOffense(
        "Avoid `<% %>` tags inside `<script>`. Use `<%= %>` to interpolate values into JavaScript.",
        erbTagLocation(child),
      )
    }
  }
}

export class ERBNoStatementInScriptRule extends ParserRule {
  static ruleName = "erb-no-statement-in-script"
  static introducedIn = this.version("0.9.0")
  static defaultEnabledIn = this.version("0.9.0")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "warning"
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      prism_nodes: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new ERBNoStatementInScriptVisitor(this.ruleName, context)
    visitor.visit(result.value)
    return visitor.offenses
  }
}
