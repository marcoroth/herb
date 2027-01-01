import { ParserRule } from "../types.js"
import { BaseRuleVisitor, tagNameLocation, attributeValueLocation } from "../utils/rule-utils.js"
import { getStaticAttributeValue, getAttribute, getAttributeValue, getTagLocalName } from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { HTMLOpenTagNode, ParseResult } from "@herb-tools/core"

class IframeHasTitleVisitor extends BaseRuleVisitor {
  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    this.checkIframeElement(node)
    super.visitHTMLOpenTagNode(node)
  }

  private checkIframeElement(node: HTMLOpenTagNode): void {
    const tagName = getTagLocalName(node)

    if (tagName !== "iframe") {
      return
    }

    if (getStaticAttributeValue(node, "aria-hidden") === "true") {
      return
    }

    const attribute = getAttribute(node, "title")

    if (!attribute) {
      this.addOffense(
        "`<iframe>` elements must have a `title` attribute that describes the content of the frame for screen reader users.",
        tagNameLocation(node),
      )

      return
    }

    const value = getAttributeValue(attribute)

    if (!value || value.trim() === "") {
      this.addOffense(
        "`<iframe>` elements must have a `title` attribute that describes the content of the frame for screen reader users.",
        attributeValueLocation(attribute),
      )
    }
  }
}

export class HTMLIframeHasTitleRule extends ParserRule {
  static ruleName = "html-iframe-has-title"
  static introducedIn = this.version("0.6.0")
  static defaultEnabledIn = this.version("0.6.0")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "warning",
      environments: ["cli", "browser"],
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new IframeHasTitleVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
