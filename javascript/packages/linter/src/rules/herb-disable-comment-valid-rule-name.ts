import { ParserRule } from "../types.js"
import { HerbDisableCommentParsedVisitor } from "./herb-disable-comment-base.js"

import { didyoumean } from "@herb-tools/core"
import { parseHerbDisableContent } from "../herb-disable-comment-utils.js"
import { replacementForRetiredRule } from "../retired-rules.js"

import type { BaseAutofixContext, FullRuleConfig, LintContext, LintOffense, Mutable, UnboundLintOffense } from "../types.js"
import type { ERBCommentNode, HerbDirectiveNode, ParseResult } from "@herb-tools/core"
import type { HerbDisableComment } from "../herb-disable-comment-utils.js"

interface RenamedRuleAutofixContext extends BaseAutofixContext {
  formerName: string
  currentName: string
}

class HerbDisableCommentValidRuleNameVisitor extends HerbDisableCommentParsedVisitor<RenamedRuleAutofixContext> {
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
      const currentName = this.context.currentRuleNames?.get(name)

      if (currentName) {
        this.addOffense(`Rule \`${name}\` was renamed to \`${currentName}\`.`, location ?? node.location, {
          node,
          nodeType: "AST_ERB_COMMENT_NODE",
          formerName: name,
          currentName,
        })
      } else {
        this.addOffenseWithFallback(this.messageFor(name), location, node)
      }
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

export class HerbDisableCommentValidRuleNameRule extends ParserRule<RenamedRuleAutofixContext> {
  static ruleName = "herb-disable-comment-valid-rule-name"
  static autocorrectable = true
  static autofixRequiresContext = true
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

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense<RenamedRuleAutofixContext>[] {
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

  autofix(offense: LintOffense<RenamedRuleAutofixContext>, result: ParseResult): ParseResult | null {
    if (!offense.autofixContext) return null

    const { formerName, currentName } = offense.autofixContext
    const node = offense.autofixContext.node as Mutable<ERBCommentNode>
    if (!node.content) return null

    const content = node.content.value
    const herbDisable = parseHerbDisableContent(content)
    if (!herbDisable) return null

    const offset = herbDisable.ruleNameDetails.find(detail => detail.name === formerName)?.offset
      ?? herbDisable.fileScopedEntries.find(entry => entry.name === formerName)?.nameOffset

    if (offset === undefined) return null

    node.content.value = content.slice(0, offset) + currentName + content.slice(offset + formerName.length)

    return result
  }
}
