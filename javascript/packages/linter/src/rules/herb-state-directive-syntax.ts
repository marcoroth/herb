import { BaseRuleVisitor } from "../utils/rule-utils.js"
import { ParserRule } from "../types.js"
import { applyCanonicalDirective, directiveContentOf } from "../utils/directive-syntax-utils.js"

import type { DirectiveNode, DirectiveSyntaxAutofixContext } from "../utils/directive-syntax-utils.js"
import type { Mutable, UnboundLintOffense, LintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { ParseResult, HerbStateDirectiveNode, HerbStateNonCanonicalDirectiveError, HerbError } from "@herb-tools/core"

const NON_CANONICAL_ERROR = "HERB_STATE_NON_CANONICAL_DIRECTIVE_ERROR"

function nonCanonicalError(node: HerbStateDirectiveNode): HerbStateNonCanonicalDirectiveError | undefined {
  const error = node.errors.find((candidate: HerbError) => candidate.type === NON_CANONICAL_ERROR)

  return error as HerbStateNonCanonicalDirectiveError | undefined
}

class HerbStateDirectiveSyntaxVisitor extends BaseRuleVisitor<DirectiveSyntaxAutofixContext> {
  visitHerbStateDirectiveNode(node: HerbStateDirectiveNode): void {
    const error = nonCanonicalError(node)

    if (!error) return
    if (directiveContentOf(error.expected) === null) return

    this.addOffense(
      `The \`herb:state\` directive has to be spelled \`${error.expected}\`. Write it on one line as \`<%# herb:state (...) %>\`, with a single space in each gap, so the states it declares are read the same way everywhere.`,
      error.location,
      {
        node: node as Mutable<DirectiveNode>,
        nodeType: "AST_ERB_COMMENT_NODE",
        expected: error.expected,
      },
    )
  }
}

export class HerbStateDirectiveSyntaxRule extends ParserRule<DirectiveSyntaxAutofixContext> {
  static autocorrectable = true
  static autofixRequiresContext = true
  static consumesParserErrors = true
  static ruleName = "herb-state-directive-syntax"
  static introducedIn = this.version("0.11.0")
  static defaultEnabledIn = this.version("0.11.0")

  get parserOptions() {
    return {
      herb_directives: true,
    }
  }

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error",
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense<DirectiveSyntaxAutofixContext>[] {
    const visitor = new HerbStateDirectiveSyntaxVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }

  autofix(offense: LintOffense<DirectiveSyntaxAutofixContext>, result: ParseResult): ParseResult | null {
    if (!offense.autofixContext) return null

    const { node, expected } = offense.autofixContext

    return applyCanonicalDirective(node, expected) ? result : null
  }
}
