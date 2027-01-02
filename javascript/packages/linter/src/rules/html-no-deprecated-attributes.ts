import { ParserRule } from "../types.js"
import { MarkupNamespaceVisitor } from "../utils/markup-namespace-visitor.js"
import { attributeNameLocation } from "../utils/rule-utils.js"

import {
  getAttributeName,
  getAttributeReplacement,
  getHTMLAttribute,
  getHTMLElement,
  getMathMLAttribute,
  getMathMLElement,
  getSVGAttribute,
  getSVGElement,
} from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type {
  HTMLAttributeNode,
  HTMLConditionalElementNode,
  HTMLElementNode,
  Node,
  ParseResult,
  ParserOptions,
} from "@herb-tools/core"

const ELEMENT_LOOKUPS = {
  html: getHTMLElement,
  svg: getSVGElement,
  mathml: getMathMLElement,
}

const ATTRIBUTE_LOOKUPS = {
  html: getHTMLAttribute,
  svg: getSVGAttribute,
  mathml: getMathMLAttribute,
}

class NoDeprecatedAttributesVisitor extends MarkupNamespaceVisitor {
  private content: Node[] = []

  visitHTMLElementNode(node: HTMLElementNode): void {
    this.content = node.body
    super.visitHTMLElementNode(node)
  }

  visitHTMLConditionalElementNode(node: HTMLConditionalElementNode): void {
    this.content = node.body
    super.visitHTMLConditionalElementNode(node)
  }

  visitHTMLAttributeNode(node: HTMLAttributeNode): void {
    this.checkAttribute(node)
    super.visitHTMLAttributeNode(node)
  }

  private checkAttribute(node: HTMLAttributeNode): void {
    if (!this.openTag) return

    const { node: openTag, tagName, namespaces } = this.openTag
    if (namespaces.some(namespace => ELEMENT_LOOKUPS[namespace](tagName)?.isDeprecated)) return

    const attributeName = getAttributeName(node, false)
    if (!attributeName) return

    const attributes = namespaces.map(namespace => ATTRIBUTE_LOOKUPS[namespace](tagName, attributeName))
    if (!attributes.every(attribute => attribute?.isDeprecated)) return
    if (namespaces.includes("html") && this.isScopedStyle(tagName, attributeName)) return

    const replacements = new Set(attributes.map(attribute => attribute && getAttributeReplacement(openTag, attribute, node, this.content)))
    const replacement = replacements.size === 1 ? [...replacements][0] : null

    this.addOffense(
      [`The \`${attributeName}\` attribute is deprecated on \`<${tagName}>\`.`, replacement].filter(Boolean).join(" "),
      attributeNameLocation(node),
      undefined,
      undefined,
      ["deprecated"],
    )
  }

  private isScopedStyle(tagName: string, attributeName: string): boolean {
    return tagName.toLowerCase() === "style" && attributeName.toLowerCase() === "scoped"
  }
}

export class HTMLNoDeprecatedAttributesRule extends ParserRule {
  static ruleName = "html-no-deprecated-attributes"
  static needsPartialCallerIndex = true
  static introducedIn = this.version("unreleased")
  static defaultEnabledIn = this.version("unreleased")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error",
      exclude: ["**/*mailer*/**/*", "**/layouts/*mail*"],
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      action_view_helpers: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new NoDeprecatedAttributesVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
