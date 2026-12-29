import { BaseRuleVisitor, isNilAttributeValue } from "../utils/rule-utils.js"
import { getAttribute, getAttributeName, getAttributes } from "@herb-tools/core"

import { ParserRule } from "../types.js"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { HTMLAttributeNode, HTMLOpenTagNode, ERBOpenTagNode, ParseResult, ParserOptions } from "@herb-tools/core"

class TurboPermanentRequireIdVisitor extends BaseRuleVisitor {
  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    this.checkTurboPermanent(node)
    super.visitHTMLOpenTagNode(node)
  }

  visitERBOpenTagNode(node: ERBOpenTagNode): void {
    this.checkTurboPermanent(node)
    super.visitERBOpenTagNode(node)
  }

  private checkTurboPermanent(node: HTMLOpenTagNode | ERBOpenTagNode): void {
    const turboPermanentAttribute = getAttributes(node).find(attribute =>
      getAttributeName(attribute) === "data-turbo-permanent" && !this.isOmittedByActionView(attribute)
    )

    if (!turboPermanentAttribute) {
      return
    }

    const idAttribute = getAttribute(node, "id")

    if (!idAttribute || isNilAttributeValue(idAttribute)) {
      this.addOffense(
        "Elements with `data-turbo-permanent` must have an `id` attribute. Without an `id`, Turbo can't track the element across page changes and the permanent behavior won't work as expected.",
        turboPermanentAttribute.location,
      )
    }
  }

  private isOmittedByActionView(attribute: HTMLAttributeNode): boolean {
    return isNilAttributeValue(attribute) && !attribute.value?.open_quote
  }
}

export class TurboPermanentRequireIdRule extends ParserRule {
  static ruleName = "turbo-permanent-require-id"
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
      action_view_helpers: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new TurboPermanentRequireIdVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
