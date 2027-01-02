import { ParserRule } from "../types.js"
import { HerbDisableCommentParsedVisitor } from "./herb-disable-comment-base.js"

import { didyoumean } from "@herb-tools/core"
import { parseHerbDisableContent, parseHerbDisableLine } from "../herb-disable-comment-utils.js"
import { characterCount } from "../utils/rule-utils.js"
import { replacementForRetiredRule } from "../retired-rules.js"

import type { BaseAutofixContext, FullRuleConfig, LintContext, LintOffense, Mutable, UnboundLintOffense } from "../types.js"
import type { ERBCommentNode, HerbDirectiveNode, ParseResult } from "@herb-tools/core"
import type { HerbDisableComment, HerbDisableRuleName } from "../herb-disable-comment-utils.js"

interface RenamedRuleAutofixContext extends BaseAutofixContext {
  formerName: string
  currentName: string
  ruleNameIndex: number
}

function ruleNamesIn(herbDisable: HerbDisableComment): HerbDisableRuleName[] {
  return [
    ...herbDisable.ruleNameDetails,
    ...herbDisable.fileScopedEntries.map(entry => ({ name: entry.name, offset: entry.nameOffset, length: entry.nameLength })),
  ]
}

class HerbDisableCommentValidRuleNameVisitor extends HerbDisableCommentParsedVisitor<RenamedRuleAutofixContext> {
  private validRuleNames: Set<string> = new Set()
  private validRuleNamesList: string[] = []
  private sourceLines: string[]
  private firstCounters: Map<string, RenamedRuleAutofixContext | "current"> = new Map()

  constructor(ruleName: string, validRuleNames: string[], source: string, context?: Partial<LintContext>) {
    super(ruleName, context)

    this.sourceLines = source.split(/\r\n|\r|\n/)
    this.validRuleNames = new Set([...validRuleNames, "all"])
    this.validRuleNamesList = Array.from(this.validRuleNames)
  }

  protected checkParsedHerbDisable(node: HerbDirectiveNode, _content: string, herbDisable: HerbDisableComment): void {
    const hasUsableCounters = herbDisable.fileScopedEntries.length > 0 && this.isReadForSuppression(node)

    ruleNamesIn(herbDisable).forEach((ruleDetail, ruleNameIndex) => {
      const { name } = ruleDetail
      const isCounter = hasUsableCounters && ruleNameIndex >= herbDisable.ruleNameDetails.length

      if (this.validRuleNames.has(name)) {
        if (isCounter) this.trackCurrentCounter(name)

        return
      }

      const location = this.createRuleNameLocation(node, ruleDetail)
      const currentName = this.context.currentRuleNames?.get(name)

      if (currentName) {
        const autofixContext: RenamedRuleAutofixContext = {
          node,
          nodeType: "AST_ERB_COMMENT_NODE",
          formerName: name,
          currentName,
          ruleNameIndex,
        }

        if (isCounter) this.trackFormerCounter(autofixContext)

        this.addOffense(`Rule \`${name}\` was renamed to \`${currentName}\`.`, location ?? node.location, autofixContext)
      } else {
        this.addOffenseWithFallback(this.messageFor(name), location, node)
      }
    })
  }

  /**
   * The linter reads one `herb:disable` comment per line, so the counters of any other comment on
   * that line are never used.
   */
  private isReadForSuppression(node: HerbDirectiveNode): boolean {
    const { line, column } = node.location.start
    const sourceLine = this.sourceLines[line - 1]
    const herbDisable = parseHerbDisableLine(sourceLine)
    if (!herbDisable) return false

    return characterCount(sourceLine.slice(0, sourceLine.indexOf(herbDisable.match))) === column
  }

  /**
   * The first counter with the current name is used over every counter with a former name. Renaming
   * a counter in front of it would change which one is used.
   */
  private trackCurrentCounter(currentName: string): void {
    const firstCounter = this.firstCounters.get(currentName)
    if (firstCounter === "current") return
    if (firstCounter) firstCounter.unsafe = true

    this.firstCounters.set(currentName, "current")
  }

  /**
   * Without a counter for the current name, the first counter with a former name is used. Renaming
   * a later one would make that one used instead.
   */
  private trackFormerCounter(autofixContext: RenamedRuleAutofixContext): void {
    const firstCounter = this.firstCounters.get(autofixContext.currentName)

    if (!firstCounter) {
      this.firstCounters.set(autofixContext.currentName, autofixContext)
    } else if (firstCounter !== "current") {
      autofixContext.unsafe = true
    }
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
      result.source,
      context
    )

    visitor.visit(result.value)

    return visitor.offenses
  }

  autofix(offense: LintOffense<RenamedRuleAutofixContext>, result: ParseResult): ParseResult | null {
    if (!offense.autofixContext) return null

    const { formerName, currentName, ruleNameIndex } = offense.autofixContext
    const node = offense.autofixContext.node as Mutable<ERBCommentNode>
    if (!node.content) return null

    const content = node.content.value
    const herbDisable = parseHerbDisableContent(content)
    if (!herbDisable) return null

    const ruleDetail = ruleNamesIn(herbDisable)[ruleNameIndex]
    if (ruleDetail?.name !== formerName) return null

    const { offset, length } = ruleDetail

    node.content.value = content.slice(0, offset) + currentName + content.slice(offset + length)

    return result
  }
}
