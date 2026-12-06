import { ParserRule } from "../types.js"
import { BaseRuleVisitor } from "../utils/rule-utils.js"
import { isERBNode, isHTMLAttributeNode, isHTMLCloseTagNode, isHTMLElementNode, isHTMLTextNode } from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { Node, ParseResult, HTMLOpenTagNode } from "@herb-tools/core"

const MESSAGE = "Avoid constructing tag names with ERB. Use static tag names, or `content_tag`/`tag` helpers when the tag name has to be dynamic."

// Text that ends right where a tag name would start: `<` or `</`.
const TAG_NAME_START = /<\/?$/

class ERBNoDynamicTagNamesVisitor extends BaseRuleVisitor {
  // `<<%= name %>>` and `</<%= name %>>` are not parsed as tags: the parser
  // emits a text node ending in `<` or `</`, followed by the ERB node.
  //
  // `</h<%= level %>>` is parsed as an unclosed `</h` close tag, followed by
  // the ERB node.
  visitChildNodes(node: Node): void {
    const children = node.compactChildNodes()

    for (const [index, current] of children.entries()) {
      if (index === 0) continue

      const previous = children[index - 1]

      if (!isERBNode(current)) continue

      if (this.endsWithTagNameStart(previous) || this.endsWithUnclosedCloseTag(previous, current)) {
        this.addOffense(MESSAGE, current.location)
      }
    }

    super.visitChildNodes(node)
  }

  // `<h<%= level %>>` is parsed as a `<h>` open tag whose first attribute
  // name starts with the ERB node, right after the tag name.
  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    const tagName = node.tag_name
    const firstChild = node.children[0]

    if (tagName && isHTMLAttributeNode(firstChild) && firstChild.location.start.equals(tagName.location.end)) {
      const nameStart = firstChild.name?.children[0]

      if (isERBNode(nameStart)) {
        this.addOffense(MESSAGE, nameStart.location)
      }
    }

    super.visitHTMLOpenTagNode(node)
  }

  private endsWithTagNameStart(node: Node): boolean {
    return isHTMLTextNode(node) && TAG_NAME_START.test(node.content)
  }

  private endsWithUnclosedCloseTag(node: Node, next: Node): boolean {
    if (!isHTMLElementNode(node)) return false

    const closeTag = node.close_tag

    return isHTMLCloseTagNode(closeTag) && closeTag.tag_closing === null && closeTag.location.end.equals(next.location.start)
  }
}

export class ERBNoDynamicTagNamesRule extends ParserRule {
  static ruleName = "erb-no-dynamic-tag-names"
  static introducedIn = this.version("unreleased")
  static defaultEnabledIn = this.version("unreleased")

  // `</h<%= level %>>` always produces an `UnclosedCloseTagError`, so the
  // rule has to run on templates with parser errors to explain them.
  static consumesParserErrors = true

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error"
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new ERBNoDynamicTagNamesVisitor(this.ruleName, context)
    visitor.visit(result.value)
    return visitor.offenses
  }
}
