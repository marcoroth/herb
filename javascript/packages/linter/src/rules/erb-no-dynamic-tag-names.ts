import { ParserRule } from "../types.js"
import { ElementStackVisitor } from "../utils/rule-utils.js"
import { isERBNode, isERBCommentNode, isHTMLAttributeNode, isHTMLCloseTagNode, isHTMLElementNode, isHTMLTextNode } from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { Node, ParseResult, HTMLOpenTagNode } from "@herb-tools/core"

const MESSAGE = "Avoid constructing tag names with ERB. Use static tag names, or `content_tag`/`tag` helpers when the tag name has to be dynamic."

// Text that ends right where a tag name would start: `<` or `</`.
const TAG_NAME_START = /<\/?$/
// Escapable raw text elements (RCDATA): their content is text, so `<` never starts a tag.
// https://html.spec.whatwg.org/multipage/syntax.html#elements-2
const RCDATA_ELEMENTS = new Set(["textarea", "title"])

class ERBNoDynamicTagNamesVisitor extends ElementStackVisitor {
  // `<<%= name %>>` and `</<%= name %>>` are not parsed as tags: the parser
  // emits a text node ending in `<` or `</`, followed by the ERB node.
  //
  // `</h<%= level %>>` is parsed as an unclosed `</h` close tag, followed by
  // the ERB node.
  visitChildNodes(node: Node): void {
    if (!this.isRCDATAElement(node)) {
      const children = node.compactChildNodes()

      for (const [index, current] of children.entries()) {
        if (index === 0) continue

        const previous = children[index - 1]

        if (!isERBNode(current) || isERBCommentNode(current)) continue

        if (this.endsWithTagNameStart(previous) || this.endsWithUnclosedCloseTag(previous, current)) {
          this.addOffense(MESSAGE, current.location)
        }
      }
    }

    super.visitChildNodes(node)
  }

  private isRCDATAElement(node: Node): boolean {
    if (!isHTMLElementNode(node)) return false

    const tagName = node.tag_name?.value.toLowerCase() ?? ""

    // Inside `<svg>`, `title` is a regular SVG element whose content is markup.
    if (tagName === "title" && this.isInsideElement("svg")) return false

    return RCDATA_ELEMENTS.has(tagName)
  }

  // `<h<%= level %> class="x">` is parsed as a `<h>` open tag whose first
  // attribute name starts with the ERB node, right after the tag name.
  // `<input<%= suffix %>>` has no `=` ahead, so the ERB node is a direct
  // child of the open tag instead.
  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    const tagName = node.tag_name
    const firstChild = node.children[0]

    if (tagName && firstChild && firstChild.location.start.equals(tagName.location.end)) {
      const candidate = isHTMLAttributeNode(firstChild) ? firstChild.name?.children[0] : firstChild

      if (isERBNode(candidate) && !isERBCommentNode(candidate)) {
        this.addOffense(MESSAGE, candidate.location)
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
