import { SourceOffsets, substringFromByteOffset } from "@herb-tools/core"
import { ParserRule } from "../types.js"

import { isPartialFile } from "../utils/file-utils.js"
import { readLocationOf, requestStateLookupFor, requestStateReadsOf, strictLocalAdvice } from "../utils/request-state-utils.js"
import { localVariableName } from "../utils/strict-locals-utils.js"

import type { ParseResult, ParserOptions } from "@herb-tools/core"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"

const ROUTING_KEYS = new Set(["controller", "action"])
const REASON = "since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast"

export class ActionViewNoParamsInPartialsRule extends ParserRule {
  static ruleName = "actionview-no-params-in-partials"
  static introducedIn = this.version("unreleased")
  static defaultEnabledIn = this.version("unreleased")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error",
      frameworks: ["actionview"],
      exclude: ["**/views/**/*_mailer/**/*"],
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
    const source = result.value.source

    if (!source) return []

    const offsets = new SourceOffsets(source)

    return requestStateReadsOf(result, "params", offsets, context).map(({ node, call, defaultedLocal, mayBeLocal, baseOffset }) => {
      const lookup = requestStateLookupFor(call)
      const { startOffset, length } = lookup?.node.location ?? readLocationOf(node)
      const expression = substringFromByteOffset(source, baseOffset + startOffset, length)
      const message = defaultedLocal
        ? this.defaultMessageFor(defaultedLocal, expression)
        : this.messageFor(lookup?.key ?? null, mayBeLocal && !lookup, expression)

      return this.createOffense(message, offsets.locationFromByteOffset(baseOffset + startOffset, length))
    })
  }

  private messageFor(key: string | null, mayBeLocal: boolean, expression: string): string {
    const local = key && ROUTING_KEYS.has(key) ? null : localVariableName(key)
    const advice = local ? `Pass \`${local}\` in as a local instead` : "Pass the values the partial needs in as locals"

    return `Avoid reading \`${expression}\` in partials. ${advice}, ${REASON}.${mayBeLocal ? strictLocalAdvice("params") : ""}`
  }

  private defaultMessageFor(local: string, expression: string): string {
    return `Avoid defaulting \`${local}\` to \`${expression}\` in partials. Make \`${local}\` a required local and pass it from the caller, ${REASON}.`
  }
}
