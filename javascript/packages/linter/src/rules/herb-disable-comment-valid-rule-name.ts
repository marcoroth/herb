import { ParserRule } from "../types.js"
import { HerbDisableCommentParsedVisitor } from "./herb-disable-comment-base.js"

import { didyoumean } from "@herb-tools/core"
import { replacementForRetiredRule } from "../retired-rules.js"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { HerbDirectiveNode, ParseResult } from "@herb-tools/core"
import type { HerbDisableComment } from "../herb-disable-comment-utils.js"

class HerbDisableCommentValidRuleNameVisitor extends HerbDisableCommentParsedVisitor {
  private validRuleNames: Set<string> = new Set()
  private validRuleNamesList: string[] = []

  constructor(ruleName: string, validRuleNames: string[], context?: Partial<LintContext>) {
    super(ruleName, context)

    this.validRuleNames = new Set([...validRuleNames, "all"])
    this.validRuleNamesList = Array.from(this.validRuleNames)
  }

  protected checkParsedHerbDisable(node: HerbDirectiveNode, _content: string, herbDisable: HerbDisableComment): void {
    const check = (name: string, offset: number, length: number) => {
      if (this.validRuleNames.has(name)) return

      const location = this.createRuleNameLocation(node, { name, offset, length })
      this.addOffenseWithFallback(this.messageFor(name), location, node)
    }

    herbDisable.ruleNameDetails.forEach(ruleDetail => {
      check(ruleDetail.name, ruleDetail.offset, ruleDetail.length)
    })

    herbDisable.fileScopedEntries.forEach(entry => {
      check(entry.name, entry.nameOffset, entry.nameLength)
    })
  }

  private messageFor(name: string): string {
    const replacement = replacementForRetiredRule(name)
    if (replacement) return `Rule \`${name}\` was retired in favor of \`${replacement}\`.`

    const suggestion = didyoumean(name, this.validRuleNamesList)
    if (suggestion) return `Unknown rule \`${name}\`. Did you mean \`${suggestion}\`?`

    return `Unknown rule \`${name}\`.`
  }
}

export class HerbDisableCommentValidRuleNameRule extends ParserRule {
  static ruleName = "herb-disable-comment-valid-rule-name"
  static introducedIn = this.version("0.8.0")
  static defaultEnabledIn = this.version("0.8.0")

  get parserOptions() {
    return {
      herb_directives: true,
    }
  }

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "warning"
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const validRuleNames = context?.validRuleNames

    if (!validRuleNames) return []
    if (validRuleNames.length === 0) return []

    const visitor = new HerbDisableCommentValidRuleNameVisitor(
      this.ruleName,
      validRuleNames,
      context
    )

    visitor.visit(result.value)

    return visitor.offenses
  }
}
