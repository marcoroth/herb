import { UJSAttributeVisitor, symbolKey } from "./ujs-base.js"
import { ParserRule } from "../types.js"

import { isPrismNodeType } from "@herb-tools/core"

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

const LOCAL_OPTION_MESSAGE = "This option renders `data-remote`, a deprecated `@rails/ujs` attribute. Use the top-level option `local: true` instead once the app has migrated from `@rails/ujs` to Turbo."

const DESCRIPTOR: UJSAttributeDescriptor = {
  attribute: "data-remote",
  dataKey: "remote",
  replacement: null,
  keyword: { name: "remote", helpers: REMOTE_OPTION_HELPERS },
  checkHelperOption(helper, name, option, report) {
    if (helper === "form_with" && name === "local" && (isPrismNodeType(option.value, "FalseNode") || isPrismNodeType(option.value, "NilNode"))) {
      report(option.key, LOCAL_OPTION_MESSAGE)
    } else if ((helper === "form_with" || helper === "form_for") && name === "html" && isPrismNodeType(option.value, "HashNode")) {
      for (const element of option.value.elements ?? []) {
        if (!isPrismNodeType(element, "AssocNode")) continue
        if (symbolKey(element.key) !== "remote") continue
        if (isPrismNodeType(element.value, "FalseNode") || isPrismNodeType(element.value, "NilNode")) continue

        report(element.key, helper === "form_with" ? LOCAL_OPTION_MESSAGE : undefined)
      }
    }
  },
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
