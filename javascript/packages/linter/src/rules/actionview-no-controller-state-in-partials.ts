import { SourceOffsets, substringFromByteOffset } from "@herb-tools/core"
import { ParserRule } from "../types.js"

import { isPartialFile } from "../utils/file-utils.js"
import { readExpressionRangeOf, requestStateReadsOf, strictLocalAdvice } from "../utils/request-state-utils.js"

import type { ParseResult, ParserOptions } from "@herb-tools/core"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"

const CONTROLLER_STATE_METHODS = ["action_name", "controller", "controller_name", "controller_path"]
const REASON = "since the partial otherwise changes depending on which action renders it"

export class ActionViewNoControllerStateInPartialsRule extends ParserRule {
  static ruleName = "actionview-no-controller-state-in-partials"
  static introducedIn = this.version("unreleased")
  static defaultEnabledIn = this.version("unreleased")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "warning",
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
    const source = result.value.source

    if (!source) return []

    const offsets = new SourceOffsets(source)
    const methodNames = CONTROLLER_STATE_METHODS.filter(methodName => source.includes(methodName))

    const reads = methodNames.flatMap(methodName =>
      requestStateReadsOf(result, methodName, offsets, context).map(read => ({ ...read, ...readExpressionRangeOf(read), methodName })),
    )

    return reads
      .sort((left, right) => left.startOffset - right.startOffset)
      .map(({ startOffset, length, defaultedLocal, mayBeLocal, methodName }) => {
        const expression = substringFromByteOffset(source, startOffset, length)

        return this.createOffense(
          this.messageFor(methodName, defaultedLocal, mayBeLocal, expression),
          offsets.locationFromByteOffset(startOffset, length),
        )
      })
  }

  private messageFor(methodName: string, defaultedLocal: string | null, mayBeLocal: boolean, expression: string): string {
    if (defaultedLocal) {
      return `Avoid defaulting \`${defaultedLocal}\` to \`${expression}\` in partials. Make \`${defaultedLocal}\` a required local and pass it from the caller, ${REASON}.`
    }

    return `Avoid reading \`${expression}\` in partials. Pass what the partial needs in as a local instead, ${REASON}.${mayBeLocal ? strictLocalAdvice(methodName) : ""}`
  }
}
