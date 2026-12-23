import { ParserRule } from "../types.js"

import { isPartialFile } from "../utils/file-utils.js"
import { requestStoreOffensesIn } from "../utils/request-store-utils.js"

import type { ParseResult, ParserOptions } from "@herb-tools/core"
import type { RequestStore } from "../utils/request-store-utils.js"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"

const SESSION: RequestStore = {
  name: "session",
  readMethods: new Set(["[]", "fetch", "dig", "key?", "has_key?", "include?", "id", "id_was", "keys", "values", "each", "to_hash", "to_h", "empty?", "exists?", "loaded?", "enabled?", "options"]),
  writeMethods: new Set(["[]=", "store", "delete", "clear", "destroy", "update", "merge!"]),
  keepsValueChanges: true,
}

export class ActionViewNoSessionInPartialsRule extends ParserRule {
  static ruleName = "actionview-no-session-in-partials"
  static needsPartialCallerIndex = true
  static introducedIn = this.version("unreleased")
  static defaultEnabledIn = this.version("unreleased")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error",
      frameworks: ["actionview"],
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      strict_locals: true,
      prism_program: true,
    }
  }

  isEnabled(_result: ParseResult, context?: Partial<LintContext>): boolean {
    return isPartialFile(context?.fileName) === true
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    return requestStoreOffensesIn(result, SESSION, context).map(({ message, location }) => this.createOffense(message, location))
  }
}
