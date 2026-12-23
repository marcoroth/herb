import { ParserRule } from "../types.js"

import { isPartialFile } from "../utils/file-utils.js"
import { requestStoreOffensesIn } from "../utils/request-store-utils.js"

import type { ParseResult, ParserOptions } from "@herb-tools/core"
import type { RequestStore } from "../utils/request-store-utils.js"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"

const COOKIES: RequestStore = {
  name: "cookies",
  readMethods: new Set([
    "[]", "all?", "any?", "chain", "chunk", "chunk_while", "collect", "collect_concat", "committed?",
    "compact", "count", "cycle", "deleted?", "detect", "drop", "drop_while", "each", "each_cons",
    "each_entry", "each_slice", "each_with_index", "each_with_object", "entries", "fetch", "filter",
    "filter_map", "find", "find_all", "find_index", "first", "flat_map", "grep", "grep_v", "group_by",
    "has_key?", "include?", "inject", "key?", "lazy", "map", "max", "max_by", "member?", "min", "min_by",
    "minmax", "minmax_by", "none?", "one?", "partition", "reduce", "reject", "reverse_each", "select",
    "slice_after", "slice_before", "slice_when", "sort", "sort_by", "sum", "take", "take_while", "tally",
    "to_a", "to_h", "to_hash", "to_header", "to_set", "uniq", "zip",
  ]),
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
