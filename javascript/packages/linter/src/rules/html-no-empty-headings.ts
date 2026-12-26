import { ParserRule } from "../types.js"
import { BaseRuleVisitor, HEADING_TAGS, getElementBranches, getRoleToken, hasAccessibleContent, hasLabel, tagNameLocation } from "../utils/rule-utils.js"
import { getAttribute, getTagLocalName } from "@herb-tools/core"

import type { ElementBranch } from "../utils/rule-utils.js"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { HTMLElementNode, HTMLOpenTagNode, ParseResult, ParserOptions } from "@herb-tools/core"

class NoEmptyHeadingsVisitor extends BaseRuleVisitor {
  visitHTMLElementNode(node: HTMLElementNode): void {
    const tagName = getTagLocalName(node)
    if (tagName === "template") return

    this.checkHeadingElement(node)
    super.visitHTMLElementNode(node)
  }

  private checkHeadingElement(node: HTMLElementNode): void {
    const tagName = getTagLocalName(node)
    if (!tagName) return

    const isStandardHeading = HEADING_TAGS.has(tagName)
    const branches = getElementBranches(node).filter(({ container }) => isStandardHeading || this.hasHeadingRole(container))

    if (branches.some(branch => this.isEmptyBranch(branch))) {
      const elementDescription = isStandardHeading
        ? `\`<${tagName}>\``
        : `\`<${tagName} role="heading">\``

      this.addOffense(
        `Heading element ${elementDescription} must not be empty. Provide accessible text content for screen readers and SEO.`,
        tagNameLocation(node),
      )
    }
  }

  private isEmptyBranch({ container, body }: ElementBranch): boolean {
    return !hasLabel(container) && !hasAccessibleContent(body)
  }

  private hasHeadingRole(node: HTMLElementNode | HTMLOpenTagNode): boolean {
    return getRoleToken(getAttribute(node, "role")) === "heading"
  }
}

export class HTMLNoEmptyHeadingsRule extends ParserRule {
  static ruleName = "html-no-empty-headings"
  static introducedIn = this.version("0.4.0")
  static defaultEnabledIn = this.version("0.4.0")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "warning",
      environments: ["cli", "browser"],
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      prism_nodes: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new NoEmptyHeadingsVisitor(this.ruleName, context)
    visitor.visit(result.value)
    return visitor.offenses
  }
}
