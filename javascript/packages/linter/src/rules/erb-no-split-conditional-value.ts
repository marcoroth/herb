import { ParserRule } from "../types.js"
import { isPrismNodeType, locationFromByteOffset, substringFromByteOffset } from "@herb-tools/core"
import { TemplateLayout, ValueExpressions } from "../utils/split-value-utils.js"
import { singleStatement, suggestTernary } from "../utils/split-value-suggestions.js"

import type { ParseResult, ParserOptions, PrismNode } from "@herb-tools/core"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { ConditionalNode } from "../utils/split-value-utils.js"

export class ERBNoSplitConditionalValueRule extends ParserRule {
  static ruleName = "erb-no-split-conditional-value"
  static introducedIn = this.version("unreleased")
  static defaultEnabledIn = this.version("unreleased")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "warning",
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      prism_program: true,
    }
  }

  check(result: ParseResult, _context?: Partial<LintContext>): UnboundLintOffense[] {
    const source = result.value.source
    const program = result.value.prismNode

    if (!program || !source) return []

    const { conditionals } = ValueExpressions.collect(program)
    if (conditionals.length === 0) return []

    const layout = TemplateLayout.collect(result.value, source)

    return conditionals.filter(conditional => layout.isSplit(conditional)).map(conditional => {
      const { startOffset, length } = keywordLocation(conditional)
      const keyword = substringFromByteOffset(source, startOffset, length)

      return this.createOffense(
        layout.rendersMarkup(conditional) ? markupMessage(keyword) : valueMessage(keyword, conditional, suggestTernary(conditional, program, layout, source)),
        locationFromByteOffset(source, startOffset, length),
      )
    })
  }
}

function markupMessage(keyword: string): string {
  return `Avoid rendering markup inside \`${keyword}\` when its value is used. The markup is output in place instead of being collected into the value. Render it where the value is used, or collect it with a helper like \`capture\`.`
}

function valueMessage(keyword: string, conditional: ConditionalNode, suggestion: string | null): string {
  return `Avoid splitting the value of \`${keyword}\` over several ERB tags. Text between the tags can replace the value. ${advice(conditional, suggestion)}, or move it to a helper method.`
}

function advice(conditional: ConditionalNode, suggestion: string | null): string {
  if (suggestion) return `Use \`${suggestion}\` instead`

  return fitsTernary(conditional) ? "Use a ternary in a single ERB tag" : "Write it in a single ERB tag"
}

function keywordLocation(conditional: ConditionalNode): PrismNode["location"] {
  if (isPrismNodeType(conditional, "IfNode")) return conditional.ifKeywordLoc!
  if (isPrismNodeType(conditional, "UnlessNode")) return conditional.unlessKeywordLoc
  if (isPrismNodeType(conditional, "BeginNode")) return conditional.beginKeywordLoc!

  return conditional.caseKeywordLoc
}

function fitsTernary(conditional: ConditionalNode): boolean {
  if (isPrismNodeType(conditional, "IfNode")) {
    return isPrismNodeType(conditional.subsequent, "ElseNode") && hasSingleStatements(conditional.statements, conditional.subsequent.statements)
  }

  if (isPrismNodeType(conditional, "UnlessNode")) {
    return hasSingleStatements(conditional.statements, conditional.elseClause?.statements)
  }

  return false
}

function hasSingleStatements(...branches: Parameters<typeof singleStatement>[0][]): boolean {
  return branches.every(branch => singleStatement(branch) !== null)
}
