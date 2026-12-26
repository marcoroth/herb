import { ParserRule, BaseAutofixContext, Mutable } from "../types.js"
import { BaseRuleVisitor, ElementStackVisitor, findParent, SVG_CAMEL_CASE_ELEMENTS } from "../utils/rule-utils.js"
import { getTagName, getOpenTag, isHTMLOpenTagNode, isHTMLElementNode, isKnownHTMLElement, isBuiltInComponent } from "@herb-tools/core"

import type { UnboundLintOffense, LintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { HTMLOpenTagNode, HTMLCloseTagNode, ParseResult, ParserOptions, XMLDeclarationNode, Node } from "@herb-tools/core"

interface TagNameAutofixContext extends BaseAutofixContext {
  node: Mutable<HTMLOpenTagNode | HTMLCloseTagNode>
  tagName: string
  correctedTagName: string
}

class XMLDeclarationChecker extends BaseRuleVisitor {
  hasXMLDeclaration: boolean = false

  visitXMLDeclarationNode(_node: XMLDeclarationNode): void {
    this.hasXMLDeclaration = true
  }

  visitChildNodes(node: Node): void {
    if (this.hasXMLDeclaration) return
    super.visitChildNodes(node)
  }
}

class TagNameLowercaseVisitor extends ElementStackVisitor<TagNameAutofixContext> {
  visitHTMLOpenTagNode(node: HTMLOpenTagNode) {
    if (!this.mayBeInsideSVG || this.currentTagName === "svg") {
      this.checkTagName(node)
    }

    super.visitHTMLOpenTagNode(node)
  }

  visitHTMLCloseTagNode(node: HTMLCloseTagNode) {
    if (!this.mayBeInsideSVG || this.currentTagName === "svg") {
      this.checkTagName(node)
    }

    super.visitHTMLCloseTagNode(node)
  }

  /**
   * Whether this position could be inside an `<svg>`, counting the elements the
   * call sites nest this file in.
   *
   * SVG tag names are case sensitive, so lowercasing `<linearGradient>` breaks
   * it. That makes the safe direction to stay quiet whenever an `<svg>` is
   * possible, including when only some call sites supply one, rather than to
   * lowercase markup that is already correct.
   *
   * Without a render graph the callers are unknown, so `checkTagName` also
   * leaves SVG's camelCase names such as `<linearGradient>` alone.
   */
  private get mayBeInsideSVG(): boolean {
    const verdict = this.isInsideElementAcrossCallers("svg")

    return verdict === "always" || verdict === "mixed"
  }

  private checkTagName(node: HTMLOpenTagNode | HTMLCloseTagNode): void {
    const tagName = getTagName(node)

    if (!tagName) return

    if (isBuiltInComponent(tagName)) return

    if (SVG_CAMEL_CASE_ELEMENTS.has(tagName) && this.isInsideElementAcrossCallers("svg") === "unknown") return

    if (/^[A-Z]/.test(tagName) && /[a-z]/.test(tagName) && !isKnownHTMLElement(tagName.toLowerCase())) return

    const lowercaseTagName = tagName.toLowerCase()

    const type = isHTMLOpenTagNode(node) ? "Opening" : "Closing"
    const open = isHTMLOpenTagNode(node) ? "<" : "</"

    if (tagName !== lowercaseTagName) {
      this.addOffense(
        `${type} tag name \`${open}${tagName}>\` should be lowercase. Use \`${open}${lowercaseTagName}>\` instead.`,
        node.tag_name!.location,
        {
          node,
          tagName,
          correctedTagName: lowercaseTagName
        }
      )
    }
  }
}

export class HTMLTagNameLowercaseRule extends ParserRule<TagNameAutofixContext> {
  static autocorrectable = true
  static ruleName = "html-tag-name-lowercase"
  static needsPartialCallerIndex = true
  static introducedIn = this.version("0.4.0")
  static defaultEnabledIn = this.version("0.4.0")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error",
      exclude: ["**/*.xml", "**/*.xml.erb"]
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      prism_nodes: true,
    }
  }

  isEnabled(result: ParseResult, _context?: Partial<LintContext>): boolean {
    const checker = new XMLDeclarationChecker(this.ruleName)

    checker.visit(result.value)

    return !checker.hasXMLDeclaration
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense<TagNameAutofixContext>[] {
    const visitor = new TagNameLowercaseVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }

  autofix(offense: LintOffense<TagNameAutofixContext>, result: ParseResult, _context?: Partial<LintContext>): ParseResult | null {
    if (!offense.autofixContext) return null

    const { node, correctedTagName } = offense.autofixContext
    if (!node.tag_name) return null

    node.tag_name.value = correctedTagName

    const parentElement = findParent(result.value, node as any as Node)
    if (!parentElement || !isHTMLElementNode(parentElement)) return result

    switch (node.type) {
      case "AST_HTML_OPEN_TAG_NODE":
        if (!parentElement.close_tag) break

        const closeTag = parentElement.close_tag as Mutable<HTMLCloseTagNode>
        closeTag.tag_name!.value = correctedTagName
        break
      case "AST_HTML_CLOSE_TAG_NODE":
        const openTag = getOpenTag(parentElement) as Mutable<HTMLOpenTagNode> | null
        if (openTag?.tag_name) {
          openTag.tag_name.value = correctedTagName
        }
        break
      default:
        break
    }

    return result
  }
}
