import { createLiteral, findParentArray, Location } from "@herb-tools/core"

import { BaseRuleVisitor, locationFromContentRange } from "../utils/rule-utils.js"
import { ParserRule, BaseAutofixContext, Mutable } from "../types.js"

import { extractRubyCommentContent, looksLikeLocalsDeclaration } from "../utils/strict-locals-utils.js"

import type { UnboundLintOffense, LintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { ParseResult, ERBContentNode } from "@herb-tools/core"
import type { TemplateEngine } from "@herb-tools/config"

interface ERBCommentSyntaxAutofixContext extends BaseAutofixContext {
  node: Mutable<ERBContentNode>
}

function linesAfterComment(content: string): string[] {
  const newlineIndex = content.indexOf("\n")

  if (newlineIndex === -1) return []

  return content
    .substring(newlineIndex + 1)
    .split("\n")
    .map(line => line.trim())
    .filter(line => line !== "")
}

function textAfterOnSameLine(lines: string[], node: ERBContentNode): string {
  const { line, column } = node.location.end

  return Array.from(lines[line - 1] ?? "").slice(column).join("")
}

class ERBCommentSyntaxVisitor extends BaseRuleVisitor<ERBCommentSyntaxAutofixContext> {
  private readonly lines: string[]

  constructor(ruleName: string, source: string, private templateEngine: TemplateEngine | undefined, context?: Partial<LintContext>) {
    super(ruleName, context)

    this.lines = source.split("\n")
  }

  visitERBContentNode(node: ERBContentNode): void {
    if (node.tag_opening?.value.startsWith("<%%")) return

    const content = node.content?.value || ""

    if (content.match(/^ +#/)) {
      const rubyComment = extractRubyCommentContent(content)

      if (rubyComment && looksLikeLocalsDeclaration(rubyComment)) return

      const openingTag = node.tag_opening?.value

      const hasCode = linesAfterComment(content).some(line => !line.startsWith("#"))
      const location = this.commentOpeningLocation(node, content)
      const unsafe = this.mayChangeOutput(node, content, hasCode)

      if (hasCode) {
        this.addOffense(
          `Move the comment in \`${openingTag} #\` into its own \`<%#\` tag. Changing the tag to \`<%#\` would also comment out the code after the comment.`,
          location,
          { node, unsafe },
        )
      } else if (content.includes("herb:disable")) {
        this.addOffense(
          `Use \`<%#\` instead of \`${openingTag} #\` for \`herb:disable\` directives. Herb directives only work with ERB comment syntax (\`<%# ... %>\`).`,
          location,
          { node, unsafe },
        )
      } else {
        this.addOffense(
          `Use \`<%#\` instead of \`${openingTag} #\`. Ruby comments immediately after ERB tags can cause parsing issues.`,
          location,
          { node, unsafe },
        )
      }
    }
  }

  private commentOpeningLocation(node: ERBContentNode, content: string): Location {
    if (!node.tag_opening || !node.content) return node.location

    const comment = locationFromContentRange(node.content.location.start, content, content.indexOf("#"), 1)

    return new Location(node.tag_opening.location.start, comment.end)
  }

  private mayChangeOutput(node: ERBContentNode, content: string, hasCode: boolean): boolean {
    const isOutput = node.tag_opening?.value.startsWith("<%=") === true

    if (this.templateEngine === "erb") return hasCode || !isOutput
    if (hasCode) return false

    const after = textAfterOnSameLine(this.lines, node)
    const commentReachesClosingTag = content.substring(content.lastIndexOf("\n") + 1).trim() !== ""
    const isFollowedByNewline = node.location.end.line < this.lines.length

    if (after.trim() !== "") return commentReachesClosingTag
    if (commentReachesClosingTag) return after !== "" && !isFollowedByNewline

    return isFollowedByNewline && isOutput
  }
}

export class ERBCommentSyntax extends ParserRule<ERBCommentSyntaxAutofixContext> {
  static autocorrectable = true
  static ruleName = "erb-comment-syntax"
  static introducedIn = this.version("0.7.5")
  static defaultEnabledIn = this.version("0.7.5")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error",
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense<ERBCommentSyntaxAutofixContext>[] {
    const visitor = new ERBCommentSyntaxVisitor(this.ruleName, result.value.source ?? "", context?.templateEngine, context)

    visitor.visit(result.value)

    return visitor.offenses
  }

  autofix(offense: LintOffense<ERBCommentSyntaxAutofixContext>, result: ParseResult, _context?: Partial<LintContext>): ParseResult | null {
    if (!offense.autofixContext) return null

    const { node } = offense.autofixContext

    if (!node.tag_opening) return null
    if (!node.content) return null

    const content = node.content.value
    const match = content.match(/^ +#/)

    if (!match) return null

    const restLines = linesAfterComment(content)

    if (restLines.every(line => line.startsWith("#"))) {
      node.tag_opening.value = "<%#"
      node.content.value = content.substring(match[0].length)

      return result
    }

    if (restLines.some(line => line.startsWith("#"))) return null
    if (content.includes("herb:disable")) return null

    const erbNode = node as unknown as ERBContentNode
    const opening = node.tag_opening.value
    const closing = node.tag_closing?.value

    if (opening === "<%-" || closing !== "%>") return null

    const indentation = this.lineIndentation(result.value.source, erbNode)

    if (indentation === null) return null

    const parent = findParentArray(result.value, erbNode)

    if (!parent) return null

    const newlineIndex = content.indexOf("\n")
    const rest = content.substring(newlineIndex + 1)
    const firstLine = content.substring(match[0].length, newlineIndex)
    const lineBreak = firstLine.endsWith("\r") ? "\r\n" : "\n"
    const comment = firstLine.trimEnd()
    const code = rest.replace(/^[ \t]+/, "")

    if (/^=begin(\s|$)/.test(code)) return null
    if (/^__END__\r?(\n|$)/.test(code)) return null

    const separator = /^\r?\n/.test(code) ? "" : " "

    parent.array.splice(parent.index, 1, createLiteral(`<%#${comment} %>${lineBreak}${indentation}${opening}${separator}${code}${closing}`))

    return result
  }

  private lineIndentation(source: string | null, node: ERBContentNode): string | null {
    if (!source) return null

    const lines = source.split("\n")
    const { line, column } = node.location.start
    const before = Array.from(lines[line - 1] ?? "").slice(0, column).join("")

    if (!/^[ \t]*$/.test(before)) return null
    if (!/^[ \t]*\r?$/.test(textAfterOnSameLine(lines, node))) return null

    return before
  }
}
