import { AttributeVisitorMixin } from "../utils/rule-utils.js"
import { IdentityPrinter } from "@herb-tools/printer"
import { ParserRule, BaseAutofixContext, Mutable } from "../types.js"

import { getStaticAttributeValue, hasAttributeValue, isERBOpenTagNode } from "@herb-tools/core"

import type { StaticAttributeStaticValueParams, StaticAttributeDynamicValueParams } from "../utils/rule-utils.js"
import type { UnboundLintOffense, LintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { HTMLAttributeNode, HTMLOpenTagNode, ERBOpenTagNode, ParseResult, ParserOptions } from "@herb-tools/core"

const FALSE_LIKE_VALUES = new Set(["false", "0", "no", "off"])
const ZERO_INTEGER_LITERAL = /^[+-]?0[bodx]?[0_]*$/i

interface TurboPermanentAutofixContext extends BaseAutofixContext {
  node: Mutable<HTMLAttributeNode>
}

class TurboPermanentNoMisleadingValueVisitor extends AttributeVisitorMixin<TurboPermanentAutofixContext> {
  protected checkStaticAttributeStaticValue({ attributeName, attributeNode, parentNode }: StaticAttributeStaticValueParams): void {
    this.checkTurboPermanentAttribute(attributeName, attributeNode, parentNode)
  }

  protected checkStaticAttributeDynamicValue({ attributeName, attributeNode, parentNode }: StaticAttributeDynamicValueParams): void {
    if (isERBOpenTagNode(parentNode)) return

    this.checkTurboPermanentAttribute(attributeName, attributeNode, parentNode)
  }

  private checkTurboPermanentAttribute(attributeName: string, attributeNode: HTMLAttributeNode, parentNode: HTMLOpenTagNode | ERBOpenTagNode): void {
    if (attributeName !== "data-turbo-permanent") return
    if (!hasAttributeValue(attributeNode)) return

    const value = (getStaticAttributeValue(attributeNode) ?? "").trim().toLowerCase()

    if (isERBOpenTagNode(parentNode)) {
      this.checkTagHelperValue(value, attributeNode)
    } else {
      this.checkHTMLValue(value, attributeNode)
    }
  }

  private checkHTMLValue(value: string, attributeNode: HTMLAttributeNode): void {
    const explanation = value === "true"
      ? `is redundant, because Turbo only checks whether the attribute is present.`
      : `still makes the element permanent, because Turbo only checks whether the attribute is present.`

    this.addOffense(
      `Attribute \`data-turbo-permanent\` should not have a value. \`${IdentityPrinter.print(attributeNode)}\` ${explanation} Use \`data-turbo-permanent\` instead.`,
      attributeNode.value!.location,
      { node: attributeNode }
    )
  }

  private checkTagHelperValue(value: string, attributeNode: HTMLAttributeNode): void {
    if (!FALSE_LIKE_VALUES.has(value) && !this.isZeroIntegerLiteral(value, attributeNode)) return

    this.addOffense(
      `Attribute \`data-turbo-permanent\` has a misleading value. \`${IdentityPrinter.print(attributeNode)}\` still makes the element permanent, because Turbo only checks whether the attribute is present. Action View tag helpers always render a value, so pass \`true\` to keep the element permanent, or \`nil\` to omit the attribute.`,
      attributeNode.value!.location
    )
  }

  private isZeroIntegerLiteral(value: string, attributeNode: HTMLAttributeNode): boolean {
    const valueNode = attributeNode.value

    if (!valueNode || valueNode.open_quote) return false

    const { start, end } = valueNode.location
    const spansOnlyTheValue = start.line === end.line && end.column - start.column === value.length

    return spansOnlyTheValue && ZERO_INTEGER_LITERAL.test(value)
  }
}

export class TurboPermanentNoMisleadingValueRule extends ParserRule<TurboPermanentAutofixContext> {
  static autocorrectable = true
  static autofixRequiresContext = true
  static ruleName = "turbo-permanent-no-misleading-value"
  static introducedIn = this.version("0.11.0")
  static defaultEnabledIn = this.version("0.11.0")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error"
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      action_view_helpers: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense<TurboPermanentAutofixContext>[] {
    const visitor = new TurboPermanentNoMisleadingValueVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }

  autofix(offense: LintOffense<TurboPermanentAutofixContext>, result: ParseResult, _context?: Partial<LintContext>): ParseResult | null {
    if (!offense.autofixContext) return null

    const { node } = offense.autofixContext

    node.equals = null
    node.value = null

    return result
  }
}
