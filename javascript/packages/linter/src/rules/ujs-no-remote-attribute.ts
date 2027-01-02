import { UJSAttributeVisitor } from "./ujs-base.js"
import { ParserRule } from "../types.js"

import type { UJSAttributeDescriptor } from "./ujs-base.js"
import type { ParseResult, ParserOptions } from "@herb-tools/core"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"

const REMOTE_OPTION_HELPERS = new Set([
  "button_to",
  "form_for",
  "form_tag",
  "link_to",
  "link_to_if",
  "link_to_unless",
  "link_to_unless_current",
])

const DESCRIPTOR: UJSAttributeDescriptor = {
  attribute: "data-remote",
  dataKey: "remote",
  replacement: null,
  keyword: { name: "remote", helpers: REMOTE_OPTION_HELPERS },
}

export class UJSNoRemoteAttributeRule extends ParserRule {
  static ruleName = "ujs-no-remote-attribute"
  static introducedIn = this.version("0.11.0")
  static defaultEnabledIn = this.version("0.11.0")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "warning",
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      action_view_helpers: true,
      prism_nodes: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new UJSAttributeVisitor(DESCRIPTOR, this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
