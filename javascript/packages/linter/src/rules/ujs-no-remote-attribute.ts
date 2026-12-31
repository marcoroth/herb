import { UJSAttributeVisitor, symbolKey } from "./ujs-base.js"
import { ParserRule } from "../types.js"

import { isPrismNodeType } from "@herb-tools/core"
import { helperNamesForTags } from "../utils/action-view-utils.js"

import type { UJSAttributeDescriptor } from "./ujs-base.js"
import type { ParseResult, ParserOptions } from "@herb-tools/core"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"

const REMOTE_OPTION_HELPERS = helperNamesForTags("a", "form")
const IGNORED_REMOTE_MESSAGE = "`form_with` ignores this option, so it does not render `data-remote`. You can remove it."

const DESCRIPTOR: UJSAttributeDescriptor = {
  attribute: "data-remote",
  dataKey: "remote",
  replacement: null,
  checkHelperOption(helper, name, option, report) {
    if (name === "remote" && REMOTE_OPTION_HELPERS.has(helper)) {
      report(option.key, helper === "form_with" ? IGNORED_REMOTE_MESSAGE : undefined)
    } else if (helper === "form_with" && name === "local" && isPrismNodeType(option.value, "FalseNode")) {
      report(option.key)
    } else if ((helper === "form_with" || helper === "form_for") && name === "html" && isPrismNodeType(option.value, "HashNode")) {
      for (const element of option.value.elements ?? []) {
        if (!isPrismNodeType(element, "AssocNode")) continue
        if (symbolKey(element.key) !== "remote") continue
        if (isPrismNodeType(element.value, "FalseNode") || isPrismNodeType(element.value, "NilNode")) continue

        report(element.key)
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
