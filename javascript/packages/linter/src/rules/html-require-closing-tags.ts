import { ParserRule } from "../types.js"
import { BaseRuleVisitor } from "../utils/rule-utils.js"
import { isHTMLOmittedCloseTagNode } from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { HerbWarning, HTMLElementNode, HTMLOmittedCloseTagNode, ParseResult, ParserOptions } from "@herb-tools/core"

class RequireClosingTagsVisitor extends BaseRuleVisitor {
  private readonly requiredClosingTags: HerbWarning[]

  constructor(ruleName: string, context: Partial<LintContext> | undefined, warnings: HerbWarning[]) {
    super(ruleName, context)

    this.requiredClosingTags = warnings.filter(warning => warning.type === "MISSING_REQUIRED_CLOSING_TAG_WARNING")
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

    this.addOffense(message, tagName.location)
  }

  private isRequired(node: HTMLElementNode): boolean {
    const start = node.open_tag?.location.start
    if (!start) return false

    return this.requiredClosingTags.some(({ location }) => location?.start.equals(start))
  }
}

export class HTMLRequireClosingTagsRule extends ParserRule {
  static autocorrectable = false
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

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new RequireClosingTagsVisitor(this.ruleName, context, result.warnings)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
