import { SourceRule } from "../types.js"
import { BaseSourceRuleVisitor, createEndOfFileLocation } from "../utils/rule-utils.js"

import type { UnboundLintOffense, LintOffense, LintContext, FullRuleConfig } from "../types.js"

class ERBRequireTrailingNewlineVisitor extends BaseSourceRuleVisitor {
  protected visitSource(source: string): void {
    if (source.length === 0) return
    if (!this.context.fileName) return

    if (!source.endsWith('\n')) {
      this.addOffense(
        "File must end with trailing newline.",
        createEndOfFileLocation(source),
      )
    } else if (source.endsWith('\n\n')) {
      this.addOffense(
        "File must end with exactly one trailing newline.",
        createEndOfFileLocation(source),
      )
    }
  }
}

export class ERBRequireTrailingNewlineRule extends SourceRule {
  static autocorrectable = true
  static ruleName = "erb-require-trailing-newline"
  static formerNames = ["erb-requires-trailing-newline"]
  static introducedIn = this.version("0.8.0")
  static defaultEnabledIn = this.version("0.8.0")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: {
        cli: "error",
        editor: "info",
      }
    }
  }

  check(source: string, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new ERBRequireTrailingNewlineVisitor(this.ruleName, context)

    visitor.visit(source)

    return visitor.offenses
  }

  autofix(_offense: LintOffense, source: string, _context?: Partial<LintContext>): string | null {
    return source.trimEnd() + "\n"
  }
}
