import { ParserRule } from "../types.js"
import { MarkupNamespaceVisitor } from "../utils/markup-namespace-visitor.js"
import { attributeNameLocation } from "../utils/rule-utils.js"

import {
  getAttributeName,
  getHTMLAttribute,
  getHTMLElement,
  getMathMLAttribute,
  getMathMLElement,
  getSVGAttribute,
  getSVGElement,
} from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { HTMLAttributeNode, ParseResult, ParserOptions } from "@herb-tools/core"

const LOOKUPS = {
  html: { label: "", getElement: getHTMLElement, getAttribute: getHTMLAttribute },
  svg: { label: "SVG ", getElement: getSVGElement, getAttribute: getSVGAttribute },
  mathml: { label: "MathML ", getElement: getMathMLElement, getAttribute: getMathMLAttribute },
}

class NoExperimentalAttributesVisitor extends MarkupNamespaceVisitor {
  visitHTMLAttributeNode(node: HTMLAttributeNode): void {
    this.checkAttribute(node)
    super.visitHTMLAttributeNode(node)
  }

  private checkAttribute(node: HTMLAttributeNode): void {
    if (!this.openTag) return

    const { tagName, namespaces } = this.openTag
    const attributeName = getAttributeName(node)
    if (!attributeName) return

    const matches = namespaces.flatMap(namespace => {
      const { label, getElement, getAttribute } = LOOKUPS[namespace]
      const element = getElement(tagName)
      const attribute = getAttribute(tagName, attributeName)

      return element && attribute?.isExperimental ? [{ label, element, attribute }] : []
    })

    if (matches.length === 0 || matches.length !== namespaces.length) return

    const [{ label, element, attribute }] = matches

    this.addOffense(
      `The \`${attribute.name}\` attribute on ${matches.length === 1 ? label : ""}\`<${element.name}>\` is experimental. It may not work in every browser and can still change or be removed. Remove it, or make sure the page also works without it.`,
      attributeNameLocation(node),
    )
  }
}

export class HTMLNoExperimentalAttributesRule extends ParserRule {
  static ruleName = "html-no-experimental-attributes"
  static needsPartialCallerIndex = true
  static introducedIn = this.version("unreleased")
  static defaultEnabledIn = this.version("unreleased")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "info",
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      action_view_helpers: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new NoExperimentalAttributesVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
