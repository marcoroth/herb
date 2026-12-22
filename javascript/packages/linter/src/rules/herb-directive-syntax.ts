import { BaseRuleVisitor } from "../utils/rule-utils.js"
import { ParserRule } from "../types.js"
import { applyCanonicalDirective, directiveContentOf } from "../utils/directive-syntax-utils.js"

import type { DirectiveNode, DirectiveSyntaxAutofixContext } from "../utils/directive-syntax-utils.js"
import type { Mutable, UnboundLintOffense, LintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { ParseResult, HerbDirectiveNode, HerbNonCanonicalDirectiveError, HerbError } from "@herb-tools/core"

const TRIM_CLOSING = "-%>"
const LINTER_KEY = "linter"
const NON_CANONICAL_ERROR = "HERB_NON_CANONICAL_DIRECTIVE_ERROR"

function nonCanonicalError(node: HerbDirectiveNode): HerbNonCanonicalDirectiveError | undefined {
  const error = node.errors.find((candidate: HerbError) => candidate.type === NON_CANONICAL_ERROR)

  return error as HerbNonCanonicalDirectiveError | undefined
}

class HerbDirectiveSyntaxVisitor extends BaseRuleVisitor<DirectiveSyntaxAutofixContext> {
  visitHerbDirectiveNode(node: HerbDirectiveNode): void {
    const error = nonCanonicalError(node)

    if (!error) return
    if (directiveContentOf(error.expected) === null) return

    this.addOffense(
      `The \`herb:${node.key?.value}\` directive has to be spelled \`${error.expected}\`, on one line, with a single space in each gap and without trim markers.`,
      node.location,
      {
        node: node as Mutable<DirectiveNode>,
        nodeType: "AST_ERB_COMMENT_NODE",
        expected: error.expected,
        unsafe: node.tag_closing?.value === TRIM_CLOSING || node.key?.value === LINTER_KEY,
      },
    )
  }
}

export class HerbDirectiveSyntaxRule extends ParserRule<DirectiveSyntaxAutofixContext> {
  static autocorrectable = true
  static autofixRequiresContext = true
  static consumesParserErrors = true
  static ruleName = "herb-directive-syntax"
  static introducedIn = this.version("unreleased")
  static defaultEnabledIn = this.version("unreleased")

  get parserOptions() {
    return {
      herb_directives: true,
      strict_directives: true,
    }
  }

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error",
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense<DirectiveSyntaxAutofixContext>[] {
    const visitor = new HerbDirectiveSyntaxVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }

  autofix(offense: LintOffense<DirectiveSyntaxAutofixContext>, result: ParseResult): ParseResult | null {
    if (!offense.autofixContext) return null

    const { node, expected } = offense.autofixContext

    return applyCanonicalDirective(node, expected) ? result : null
  }
}
