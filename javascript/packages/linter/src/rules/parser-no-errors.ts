import { ParserRule } from "../types.js"

import type { LintOffense, FullRuleConfig } from "../types.js"
import type { ParseResult, HerbError } from "@herb-tools/core"

function timeoutErrors(result: ParseResult): HerbError[] {
  return result.value.errors.filter(error => error.type === "TIMEOUT_ERROR")
}

export function hasTimeoutError(result: ParseResult): boolean {
  return timeoutErrors(result).length > 0
}

export class ParserNoErrorsRule extends ParserRule {
  static ruleName = "parser-no-errors"
  static introducedIn = this.version("0.5.0")
  static defaultEnabledIn = this.version("0.5.0")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error"
    }
  }

  check(result: ParseResult): LintOffense[] {
    return result.recursiveErrors().map(error =>
      this.herbErrorToLintOffense(error)
    )
  }

  checkTimeouts(result: ParseResult): LintOffense[] {
    return timeoutErrors(result).map(error =>
      this.herbErrorToLintOffense(error)
    )
  }

  protected herbErrorToLintOffense(error: HerbError): LintOffense {
    return {
      ...super.herbErrorToLintOffense(error),
      message: `${error.message} (\`${error.type}\`)`,
    }
  }
}
