import { BaseRuleVisitor, erbTagLocation } from "../utils/rule-utils.js"
import { getBasename } from "../utils/file-utils.js"
import { ParserRule } from "../types.js"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { ERBNode, ParseResult, ParserOptions } from "@herb-tools/core"

/**
 * `<%%= title %>` is an escaped tag, and so is `<%%>`, which the parser reads as an empty `<%` and `%>` pair.
 */
function isEscapedTag(node: ERBNode): boolean {
  if (node.tag_opening?.value.startsWith("<%%")) return true
  if (node.tag_opening?.value !== "<%" || node.tag_closing?.value !== "%>") return false

  return "content" in node && !node.content?.value
}

class ERBNoTagsInHTMLFilesVisitor extends BaseRuleVisitor {
  private readonly basename: string

  constructor(ruleName: string, basename: string, context?: Partial<LintContext>) {
    super(ruleName, context)

    this.basename = basename
  }

  visitERBNode(node: ERBNode): void {
    if (this.offenses.length > 0) return
    if (isEscapedTag(node)) return

    this.addOffense(
      `This ERB tag is not evaluated when \`${this.basename}\` is served as a static file. Move the markup to an \`.html.erb\` template, or remove the ERB tags.`,
      erbTagLocation(node),
    )
  }
}

export class ERBNoTagsInHTMLFilesRule extends ParserRule {
  static ruleName = "erb-no-tags-in-html-files"
  static introducedIn = this.version("unreleased")
  static defaultEnabledIn = this.version("unreleased")
  static consumesParserErrors = true

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "warning",
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return { html: false, analyze: false }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    if (!context?.fileName) return []

    const basename = getBasename(context.fileName)
    if (!basename.endsWith(".html")) return []

    const visitor = new ERBNoTagsInHTMLFilesVisitor(this.ruleName, basename, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
