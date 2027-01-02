import { ParserRule, BaseAutofixContext, Mutable } from "../types.js"
import { BaseRuleVisitor } from "../utils/rule-utils.js"
import {
  HTMLCloseTagNode,
  HTMLTextNode,
  Token,
  findParentArray,
  getHTMLElement,
  isAnyOf,
  isCommentNode,
  isERBContentNode,
  isERBEscapedNode,
  isERBNode,
  isERBOutputNode,
  isHTMLConditionalElementNode,
  isHTMLElementNode,
  isHTMLOmittedCloseTagNode,
  isHTMLTextNode,
  isWhitespaceNode,
  ERBBeginNode,
  ERBBlockNode,
  ERBElseNode,
  ERBEnsureNode,
  ERBForNode,
  ERBIterationBlockNode,
  ERBRenderNode,
  ERBRescueNode,
  ERBUntilNode,
  ERBWhileNode,
} from "@herb-tools/core"

import type { UnboundLintOffense, LintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { HerbWarning, HTMLElementNode, HTMLOmittedCloseTagNode, Node, ParseResult, ParserOptions, Position } from "@herb-tools/core"

const WHITESPACE_CHARACTERS = new Set([" ", "\t", "\r", "\n", "\f"])

type FollowingContent = "closes" | "continues" | null

interface RequireClosingTagsAutofixContext extends BaseAutofixContext {
  node: Mutable<HTMLElementNode>
}

interface MarkupContainer {
  body?: Node[]
  statements?: Node[]
  children?: Node[]
  conditions?: Node[]
  subsequent?: Node | null
  rescue_clause?: Node | null
  else_clause?: Node | null
  ensure_clause?: Node | null
}

function trailingWhitespaceStart(value: string): number {
  let start = value.length

  while (start > 0 && WHITESPACE_CHARACTERS.has(value[start - 1])) start--

  return start
}

function contentOf(node: Node): Node[] {
  const { body, statements, children } = node as MarkupContainer

  return body ?? statements ?? children ?? []
}

function clausesOf(node: Node): Node[] {
  const { conditions, subsequent, rescue_clause, else_clause, ensure_clause } = node as MarkupContainer

  return [...(conditions ?? []), subsequent, rescue_clause, else_clause, ensure_clause].filter(clause => !!clause) as Node[]
}

function clausesAfter(node: Node, current: Node): Node[] {
  if (!isAnyOf(node, ERBBeginNode, ERBBlockNode, ERBIterationBlockNode, ERBRenderNode)) return []
  if (isAnyOf(current, ERBEnsureNode)) return []

  const clauses = clausesOf(node)
  if (!isAnyOf(current, ERBRescueNode, ERBElseNode)) return clauses

  return clauses.filter(clause => isAnyOf(clause, ERBEnsureNode))
}

function isBlank(node: Node): boolean {
  return isWhitespaceNode(node) || (isHTMLTextNode(node) && trailingWhitespaceStart(node.content) === 0)
}

function isLoop(node: Node): boolean {
  return isAnyOf(node, ERBBlockNode, ERBForNode, ERBIterationBlockNode, ERBUntilNode, ERBWhileNode)
}

function hasOmittedClosingTag(node: Node): node is HTMLElementNode {
  return isHTMLElementNode(node) && isHTMLOmittedCloseTagNode(node.close_tag)
}

function endsBefore(element: HTMLElementNode, tagName: string): boolean {
  const optionalEndTag = getHTMLElement(element.tag_name?.value ?? "")?.optionalEndTag
  if (!optionalEndTag) return false

  const { before, invalidBefore, notBefore } = optionalEndTag
  const name = tagName.toLowerCase()

  return before.includes(name) || invalidBefore.includes(name) || (notBefore.length > 0 && !notBefore.includes(name))
}

class RequireClosingTagsVisitor extends BaseRuleVisitor<RequireClosingTagsAutofixContext> {
  private readonly requiredClosingTags = new Set<string>()
  private readonly ancestors: Node[] = []

  constructor(ruleName: string, context: Partial<LintContext> | undefined, warnings: HerbWarning[]) {
    super(ruleName, context)

    for (const { type, location } of warnings) {
      if (type === "MISSING_REQUIRED_CLOSING_TAG_WARNING" && location) this.requiredClosingTags.add(this.positionKey(location.start))
    }
  }

  visitChildNodes(node: Node): void {
    this.ancestors.push(node)
    super.visitChildNodes(node)
    this.ancestors.pop()
  }

  visitHTMLElementNode(node: HTMLElementNode): void {
    if (isHTMLOmittedCloseTagNode(node.close_tag)) this.checkOmittedClosingTag(node, node.close_tag)

    super.visitHTMLElementNode(node)
  }

  private checkOmittedClosingTag(node: HTMLElementNode, closeTag: HTMLOmittedCloseTagNode): void {
    const tagName = closeTag.tag_name
    if (!tagName) return

    const missing = `Missing explicit closing tag for \`<${tagName.value}>\`.`

    const message = this.isRequired(node)
      ? `${missing} HTML doesn't allow omitting \`</${tagName.value}>\` here.`
      : `${missing} Use \`</${tagName.value}>\` instead of relying on implicit tag closing.`

    this.addOffense(message, tagName.location, { node, unsafe: this.mayEndElsewhere(node) || undefined })
  }

  private isRequired(node: HTMLElementNode): boolean {
    const start = node.open_tag?.location.start
    if (!start) return false

    return this.requiredClosingTags.has(this.positionKey(start))
  }

  private positionKey({ line, column }: Position): string {
    return `${line}:${column}`
  }

  private mayEndElsewhere(node: HTMLElementNode): boolean {
    const openElements = this.openElementsAt(node)

    return this.endsInsideBranch(node.body, openElements) || this.continuesAfterBranch(node, openElements)
  }

  private openElementsAt(node: HTMLElementNode): HTMLElementNode[] {
    const openElements = [node]

    for (const ancestor of [...this.ancestors].reverse()) {
      if (hasOmittedClosingTag(ancestor)) {
        openElements.push(ancestor)
      } else if (!isERBNode(ancestor)) {
        break
      }
    }

    return openElements
  }

  private endsInsideBranch(nodes: Node[], openElements: HTMLElementNode[]): boolean {
    return nodes.some(node => {
      if (isHTMLElementNode(node)) {
        if (this.endsAny(openElements, node)) return true

        return hasOmittedClosingTag(node) && this.endsInsideBranch(node.body, openElements)
      }

      if (!isERBNode(node)) return false

      return this.endsInsideBranch([...contentOf(node), ...clausesOf(node)], openElements)
    })
  }

  private continuesAfterBranch(node: HTMLElementNode, openElements: HTMLElementNode[]): boolean {
    let current: Node = node

    for (const ancestor of [...this.ancestors].reverse()) {
      const siblings = contentOf(ancestor)
      const index = siblings.indexOf(current)
      const following = index === -1 ? null : this.firstContentOf(siblings.slice(index + 1), openElements)

      if (following) return following === "continues"
      if (this.firstContentOf(clausesAfter(ancestor, current), openElements) === "continues") return true

      if (isERBNode(ancestor)) {
        if (isERBOutputNode(ancestor)) return false
        if (isLoop(ancestor) && this.firstContentOf(siblings, openElements) === "continues") return true
      } else if (!hasOmittedClosingTag(ancestor)) {
        return false
      }

      current = ancestor
    }

    return false
  }

  private firstContentOf(nodes: Node[], openElements: HTMLElementNode[]): FollowingContent {
    for (const node of nodes) {
      if (isBlank(node) || isCommentNode(node)) continue

      if (isHTMLElementNode(node) || isHTMLConditionalElementNode(node)) return this.endsAny(openElements, node) ? "closes" : "continues"
      if (!isERBNode(node) || isERBOutputNode(node) || isERBEscapedNode(node)) return "continues"
      if (isERBContentNode(node)) continue

      const branches = [contentOf(node), ...clausesOf(node).map(clause => [clause])]

      if (branches.some(branch => this.firstContentOf(branch, openElements) === "continues")) return "continues"
    }

    return null
  }

  private endsAny(openElements: HTMLElementNode[], node: { tag_name: Token | null }): boolean {
    const tagName = node.tag_name?.value
    if (!tagName) return false

    return openElements.some(element => endsBefore(element, tagName))
  }
}

export class HTMLRequireClosingTagsRule extends ParserRule<RequireClosingTagsAutofixContext> {
  static autocorrectable = true
  static ruleName = "html-require-closing-tags"
  static introducedIn = this.version("0.9.0")
  static defaultEnabledIn = this.version("0.9.0")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error",
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return { strict: false }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense<RequireClosingTagsAutofixContext>[] {
    const visitor = new RequireClosingTagsVisitor(this.ruleName, context, result.warnings)

    visitor.visit(result.value)

    return visitor.offenses
  }

  autofix(offense: LintOffense<RequireClosingTagsAutofixContext>, result: ParseResult): ParseResult | null {
    if (!offense.autofixContext) return null

    const { node } = offense.autofixContext
    const element = node as any as HTMLElementNode
    const { tag_name } = element

    if (!tag_name || !hasOmittedClosingTag(element)) return null

    const parent = findParentArray(result.value, element)
    if (!parent) return null

    const whitespace = this.takeTrailingWhitespace(element.body)

    if (whitespace) {
      parent.array.splice(parent.index + 1, 0, HTMLTextNode.build({ content: whitespace }))
    }

    node.close_tag = HTMLCloseTagNode.build({
      tag_opening: Token.from("TOKEN_HTML_TAG_START_CLOSE", "</"),
      tag_name: Token.from("TOKEN_IDENTIFIER", tag_name.value),
      tag_closing: Token.from("TOKEN_HTML_TAG_END", ">"),
    })

    return result
  }

  private takeTrailingWhitespace(nodes: Node[]): string {
    const last = nodes.at(-1)
    if (!last) return ""

    if (hasOmittedClosingTag(last)) return this.takeTrailingWhitespace(last.body)

    if (isWhitespaceNode(last)) {
      nodes.pop()

      return this.takeTrailingWhitespace(nodes) + (last.value?.value ?? "")
    }

    if (!isHTMLTextNode(last)) return ""

    const whitespaceStart = trailingWhitespaceStart(last.content)
    const content = last.content.slice(0, whitespaceStart)
    const whitespace = last.content.slice(whitespaceStart)

    if (content) {
      (last as Mutable<HTMLTextNode>).content = content

      return whitespace
    }

    nodes.pop()

    return this.takeTrailingWhitespace(nodes) + whitespace
  }
}
