import { ParserRule } from "../types.js"
import { isPrismNodeType, locationFromByteOffset, substringFromByteOffset } from "@herb-tools/core"
import { TemplateLayout, ValueExpressions } from "../utils/split-value-utils.js"

import type { ParseResult, ParserOptions, PrismNode, PrismNodes } from "@herb-tools/core"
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
        layout.rendersMarkup(conditional) ? markupMessage(keyword) : valueMessage(keyword, conditional),
        locationFromByteOffset(source, startOffset, length),
      )
    })
  }
}

function markupMessage(keyword: string): string {
  return `Avoid rendering markup inside \`${keyword}\` when its value is used. The markup is output in place instead of being collected into the value. Render it where the value is used, or collect it with a helper like \`capture\`.`
}

function valueMessage(keyword: string, conditional: ConditionalNode): string {
  const suggestion = fitsTernary(conditional) ? "Use a ternary" : "Write it"

  return `Avoid splitting the value of \`${keyword}\` over several ERB tags. Text between the tags can replace the value. ${suggestion} in a single ERB tag, or move it to a helper method.`
}

function keywordLocation(conditional: ConditionalNode): PrismNode["location"] {
  if (isPrismNodeType(conditional, "IfNode")) return conditional.ifKeywordLoc!
  if (isPrismNodeType(conditional, "UnlessNode")) return conditional.unlessKeywordLoc
  if (isPrismNodeType(conditional, "BeginNode")) return conditional.beginKeywordLoc!

  return conditional.caseKeywordLoc
}

function fitsTernary(conditional: ConditionalNode): boolean {
  if (isPrismNodeType(conditional, "IfNode")) {
    return isPrismNodeType(conditional.subsequent, "ElseNode") && isSimpleBranch(conditional.statements) && isSimpleBranch(conditional.subsequent.statements)
  }

  if (isPrismNodeType(conditional, "UnlessNode")) {
    return isSimpleBranch(conditional.statements) && isSimpleBranch(conditional.elseClause?.statements)
  }

  return false
}

function isSimpleBranch(statements: PrismNodes.StatementsNode | null | undefined): boolean {
  if (statements?.body.length !== 1) return false

  const [statement] = statements.body

  return !["IfNode", "UnlessNode", "CaseNode", "CaseMatchNode", "BeginNode"].includes(statement.constructor.name)
}
