import { BaseRuleVisitor } from "../utils/rule-utils.js"
import { ParserRule } from "../types.js"

import {
  isERBCommentNode,
  isERBContentNode,
  isERBOutputNode,
  isERBStrictLocalsNode,
  isERBYieldNode,
  isHerbDirectiveNode,
  isHerbStateDirectiveNode,
  isHTMLTextNode,
  isWhitespaceNode,
} from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { DocumentNode, ERBBlockNode, ERBIterationBlockNode, HerbDirectiveNode, Node, ParseResult } from "@herb-tools/core"

const DEBUG_DIRECTIVE_KEY = "debug"
const DISABLE_ARGUMENT = "disable"
const SIBLING_PROPERTIES = ["children", "body", "statements"] as const
const BLANK_PATTERN = /^[ \t\r\n\f\v]*$/
const BLANK_ON_SAME_LINE_PATTERN = /^[ \t]*$/
const SURROUNDING_WHITESPACE_PATTERN = /^[ \t\r\n\f\v]+|[ \t\r\n\f\v]+$/g

const MISPLACED_MESSAGE = "`herb:debug disable` has no effect here. Move it right after the output tag it should apply to, on the same line, or to the top of a `do` block or of the file."
const MISSING_ARGUMENT_MESSAGE = "`herb:debug` has no effect without an argument. Use `<%# herb:debug disable %>` to turn off debug markup."

function whitespaceValue(node: Node): string | null {
  if (isHTMLTextNode(node)) return node.content
  if (isWhitespaceNode(node)) return node.value?.value ?? ""

  return null
}

function isBlank(node: Node, pattern: RegExp): boolean {
  const value = whitespaceValue(node)

  return value !== null && pattern.test(value)
}

function isComment(node: Node): boolean {
  return isERBCommentNode(node) || isERBStrictLocalsNode(node) || isHerbDirectiveNode(node) || isHerbStateDirectiveNode(node)
}

function isOutputTag(node: Node): boolean {
  return isERBOutputNode(node) && (isERBContentNode(node) || isERBYieldNode(node))
}

class HerbDebugValidDirectiveVisitor extends BaseRuleVisitor {
  private leadingDirectives = new Set<Node>()

  visitDocumentNode(node: DocumentNode): void {
    this.collectLeadingDirectives(node.children)
    this.visitChildNodes(node)
  }

  visitERBBlockNode(node: ERBBlockNode): void {
    this.collectLeadingDirectives(node.body)
    this.visitChildNodes(node)
  }

  visitERBIterationBlockNode(node: ERBIterationBlockNode): void {
    this.collectLeadingDirectives(node.body)
    this.visitChildNodes(node)
  }

  visitChildNodes(node: Node): void {
    for (const property of SIBLING_PROPERTIES) {
      const siblings = (node as Partial<Record<typeof property, unknown>>)[property]

      if (Array.isArray(siblings)) this.checkSiblings(siblings)
    }

    super.visitChildNodes(node)
  }

  private collectLeadingDirectives(nodes: Node[]): void {
    for (const node of nodes) {
      if (!isBlank(node, BLANK_PATTERN) && !isComment(node)) return

      this.leadingDirectives.add(node)
    }
  }

  private checkSiblings(siblings: Node[]): void {
    siblings.forEach((sibling, index) => {
      if (!isHerbDirectiveNode(sibling)) return
      if (sibling.key?.value !== DEBUG_DIRECTIVE_KEY) return

      if (!this.checkArgument(sibling)) return
      if (this.leadingDirectives.has(sibling)) return
      if (this.followsOutputTag(siblings, index)) return

      this.addOffense(MISPLACED_MESSAGE, sibling.location, undefined, undefined, ["unnecessary"])
    })
  }

  private checkArgument(directive: HerbDirectiveNode): boolean {
    const argument = directive.arguments?.value.replace(SURROUNDING_WHITESPACE_PATTERN, "") ?? ""

    if (argument === DISABLE_ARGUMENT) return true

    this.addOffense(
      argument === "" ? MISSING_ARGUMENT_MESSAGE : `\`herb:debug ${argument}\` has no effect, because \`herb:debug\` only supports \`disable\`. Use \`<%# herb:debug disable %>\` to turn off debug markup.`,
      directive.arguments?.location ?? directive.location,
    )

    return false
  }

  private followsOutputTag(siblings: Node[], index: number): boolean {
    const previous = siblings.slice(0, index).reverse().find(sibling => !isBlank(sibling, BLANK_ON_SAME_LINE_PATTERN))

    return previous !== undefined && isOutputTag(previous)
  }
}

export class HerbDebugValidDirectiveRule extends ParserRule {
  static ruleName = "herb-debug-valid-directive"
  static introducedIn = this.version("unreleased")
  static defaultEnabledIn = this.version("unreleased")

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
    const visitor = new HerbDebugValidDirectiveVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
