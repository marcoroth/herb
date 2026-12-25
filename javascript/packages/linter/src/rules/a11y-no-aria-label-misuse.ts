import { ParserRule } from "../types.js"
import { BaseRuleVisitor, VALID_ARIA_ROLES, decodeAttributeValue, getRoleTokens, asciiLowercase, attributeNameLocation } from "../utils/rule-utils.js"

import { getTagLocalName, getStaticAttributeValue, hasStaticAttributeValue, getAttribute } from "@herb-tools/core"

import type { ParseResult, ParserOptions, HTMLElementNode, HTMLAttributeNode } from "@herb-tools/core"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"

const GENERIC_ELEMENTS = ["span", "div"]
const HEADING_ELEMENTS = ["h1", "h2", "h3", "h4", "h5", "h6"]
const NAME_RESTRICTED_ELEMENTS = ["wbr"]

// https://www.w3.org/TR/html-aria/#docconformance
const NAME_PROHIBITED_ELEMENTS = [
  "abbr", "b", "bdi", "bdo", "cite", "code", "del", "em", "i", "ins", "kbd", "mark", "p", "pre",
  "q", "rp", "rt", "s", "samp", "small", "strong", "sub", "sup", "time", "u", "var",
]
const LABEL_ATTRIBUTES = ["aria-label", "aria-labelledby"] as const

// https://w3c.github.io/aria/#namefromprohibited
// https://w3c.github.io/dpub-aria/#doc-pagefooter
const ROLES_WHICH_CANNOT_BE_NAMED = [
  "caption",
  "code",
  "definition",
  "deletion",
  "doc-pagefooter",
  "doc-pageheader",
  "emphasis",
  "generic",
  "insertion",
  "mark",
  "none",
  "paragraph",
  "presentation",
  "strong",
  "subscript",
  "suggestion",
  "superscript",
  "term",
  "time",
  "tooltip",
]

function getRoleToken(roleAttribute: HTMLAttributeNode | null): string | null | undefined {
  if (!roleAttribute) return undefined
  if (roleAttribute.value?.children && !hasStaticAttributeValue(roleAttribute)) return null

  const value = decodeAttributeValue(getStaticAttributeValue(roleAttribute) ?? "", roleAttribute)
  const tokens = getRoleTokens(value).map(asciiLowercase)

  return tokens.find(token => VALID_ARIA_ROLES.has(token))
}

class NoAriaLabelMisuseVisitor extends BaseRuleVisitor {
  visitHTMLElementNode(node: HTMLElementNode): void {
    this.checkElement(node)
    super.visitHTMLElementNode(node)
  }

  private checkElement(node: HTMLElementNode): void {
    const tagName = getTagLocalName(node)
    if (!tagName) return

    const role = getRoleToken(getAttribute(node, "role"))

    for (const attributeName of LABEL_ATTRIBUTES) {
      const attribute = getAttribute(node, attributeName)
      if (!attribute) continue

      if (NAME_RESTRICTED_ELEMENTS.includes(tagName)) {
        this.addOffense(
          `The \`${attributeName}\` attribute must not be used on the \`<${tagName}>\` element. Assistive technologies do not reliably support naming on this element. Use visible text content instead, or wrap the content in an element that supports naming.`,
          attributeNameLocation(attribute),
        )

        continue
      }

      const isNameProhibited = NAME_PROHIBITED_ELEMENTS.includes(tagName)

      if (isNameProhibited && role === undefined) {
        this.addOffense(
          `The \`${attributeName}\` attribute must not be used on the \`<${tagName}>\` element without a \`role\` that supports naming. Use visible text content instead, or add a \`role\` that can be named (e.g. \`role="note"\` or \`role="img"\`).`,
          attributeNameLocation(attribute),
        )

        continue
      }

      const isGeneric = GENERIC_ELEMENTS.includes(tagName)

      if (!isGeneric && !isNameProhibited && !HEADING_ELEMENTS.includes(tagName)) continue

      if (isGeneric && role === undefined) {
        this.addOffense(
          `The \`${attributeName}\` attribute on \`<${tagName}>\` requires a permitted ARIA \`role\`. Add a valid \`role\` attribute (e.g. \`role="region"\`, \`role="group"\`, or \`role="img"\`), or use an interactive element like \`<button>\` or \`<a>\` instead.`,
          attributeNameLocation(attribute),
        )

        continue
      }

      if (!role) continue

      if (ROLES_WHICH_CANNOT_BE_NAMED.includes(role)) {
        this.addOffense(
          `The \`${attributeName}\` attribute on \`<${tagName}>\` is not allowed with ARIA role \`${role}\` because that role cannot be named. Change the \`role\` to one that supports naming, or remove the \`${attributeName}\` attribute.`,
          attributeNameLocation(attribute),
        )
      }
    }
  }
}

export class A11yNoAriaLabelMisuseRule extends ParserRule {
  static ruleName = "a11y-no-aria-label-misuse"
  static introducedIn = this.version("0.10.2")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: false,
      severity: "warning",
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      action_view_helpers: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new NoAriaLabelMisuseVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
