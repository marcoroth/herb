import { SourceOffsets, substringFromByteOffset } from "@herb-tools/core"
import { ParserRule } from "../types.js"

import { isPartialFile } from "../utils/file-utils.js"
import { requestStateReadsOf, strictLocalAdvice } from "../utils/request-state-utils.js"

import type { ParseResult, ParserOptions, PrismNode } from "@herb-tools/core"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"

const NONCE_METHOD = "content_security_policy_nonce"
const REASON = "since `request` is not the original request when the partial is rendered from a job or a broadcast"

function namedCall(call: PrismNode | null): PrismNode | null {
  if (!call?.messageLoc || !/^[a-z_]\w*[?!]?$/i.test(call.name)) return null

  return call
}

export class ActionViewNoRequestInPartialsRule extends ParserRule {
  static ruleName = "actionview-no-request-in-partials"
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
    const source = result.value.source

    if (!source) return []

    const offsets = new SourceOffsets(source)

    return requestStateReadsOf(result, "request", offsets, context).map(({ node, call, defaultedLocal, mayBeLocal, baseOffset }) => {
      const named = namedCall(call)
      const { startOffset, length } = node.location
      const endOffset = named ? named.messageLoc.startOffset + named.messageLoc.length : startOffset + length
      const expressionLength = endOffset - startOffset
      const expression = substringFromByteOffset(source, baseOffset + startOffset, expressionLength)

      return this.createOffense(
        this.messageFor(named?.name ?? null, defaultedLocal, mayBeLocal, expression),
        offsets.locationFromByteOffset(baseOffset + startOffset, expressionLength),
      )
    })
  }

  private messageFor(methodName: string | null, defaultedLocal: string | null, mayBeLocal: boolean, expression: string): string {
    if (methodName === NONCE_METHOD) {
      return `Avoid reading \`${expression}\` in partials. Use the \`${NONCE_METHOD}\` helper instead, which returns the same nonce without reaching into \`request\`.`
    }

    if (defaultedLocal) {
      return `Avoid defaulting \`${defaultedLocal}\` to \`${expression}\` in partials. Make \`${defaultedLocal}\` a required local and pass it from the caller, ${REASON}.`
    }

    const advice = methodName ? "Pass the value in as a local instead" : "Pass the values the partial needs in as locals"

    return `Avoid reading \`${expression}\` in partials. ${advice}, ${REASON}.${mayBeLocal ? strictLocalAdvice("request") : ""}`
  }
}
