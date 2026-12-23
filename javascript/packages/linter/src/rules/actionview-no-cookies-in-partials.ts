import { ParserRule } from "../types.js"

import { isPartialFile } from "../utils/file-utils.js"
import { requestStoreOffensesIn } from "../utils/request-store-utils.js"

import type { ParseResult, ParserOptions } from "@herb-tools/core"
import type { RequestStore } from "../utils/request-store-utils.js"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"

const COOKIES: RequestStore = {
  name: "cookies",
  readMethods: new Set(["[]", "fetch", "key?", "has_key?", "include?", "each", "to_hash", "to_h", "to_header", "any?", "deleted?", "committed?"]),
  writeMethods: new Set(["[]=", "delete", "clear", "update"]),
  accessors: new Set(["signed", "encrypted", "permanent", "signed_or_encrypted"]),
}

export class ActionViewNoCookiesInPartialsRule extends ParserRule {
  static ruleName = "actionview-no-cookies-in-partials"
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
    return requestStoreOffensesIn(result, COOKIES, context).map(({ message, location }) => this.createOffense(message, location))
  }
}
