import { ParserRule, BaseAutofixContext, Mutable } from "../types.js"
import { BaseRuleVisitor } from "../utils/rule-utils.js"
import { unwrapParentheses } from "../utils/prism-rule-utils.js"

import { isSafeToInline } from "@herb-tools/rewriter"

import { isERBOutputNode, isPrismNodeType, createLiteral, findParentArray, locationFromByteOffset, staticStringValue, substringFromByteOffset } from "@herb-tools/core"

import type { ParseResult, ERBContentNode, HTMLAttributeValueNode, ParserOptions, PrismNode, Node } from "@herb-tools/core"
import type { UnboundLintOffense, LintOffense, LintContext, FullRuleConfig } from "../types.js"

interface UnnecessaryHTMLSafeAutofixContext extends BaseAutofixContext {
  node: Mutable<ERBContentNode>
  content: string
}

function stringLiteralReceiver(prismNode: PrismNode): { receiver: PrismNode, content: string } | null {
  if (!isPrismNodeType(prismNode, "CallNode")) return null
  if (prismNode.name !== "html_safe") return null
  if (prismNode.block) return null
  if (prismNode.arguments_) return null

  const receiver = unwrapParentheses(prismNode.receiver)
  const content = staticStringValue(receiver)

  if (content === null) return null

  return { receiver, content }
}

class ActionViewNoUnnecessaryHTMLSafeVisitor extends BaseRuleVisitor<UnnecessaryHTMLSafeAutofixContext> {
  private attributeValue: HTMLAttributeValueNode | null = null

  visitHTMLAttributeValueNode(node: HTMLAttributeValueNode): void {
    const previousAttributeValue = this.attributeValue

    this.attributeValue = node

    super.visitHTMLAttributeValueNode(node)

    this.attributeValue = previousAttributeValue
  }

  visitERBContentNode(node: ERBContentNode): void {
    this.checkUnnecessaryHTMLSafe(node)

    super.visitERBContentNode(node)
  }

  private checkUnnecessaryHTMLSafe(node: ERBContentNode): void {
    if (!isERBOutputNode(node)) return

    const prismNode = node.prismNode
    if (!prismNode) return

    const source = node.source
    if (!source) return

    const literalCall = stringLiteralReceiver(prismNode)
    if (!literalCall) return

    const { receiver, content } = literalCall

    const { startOffset, length } = prismNode.location
    const literal = substringFromByteOffset(source, receiver.location.startOffset, receiver.location.length)

    const inlinable =
      isSafeToInline([{ type: "text", content }], { attributeValue: this.attributeValue, escaped: false }) &&
      this.isBalancedMarkup(content)

    const autofixContext = (content.includes("<%") || !inlinable)
      ? undefined
      : { node: node as Mutable<ERBContentNode>, content }

    this.addOffense(
      `Avoid calling \`.html_safe\` on the String literal \`${literal}\`. Write the content directly in the template instead.`,
      locationFromByteOffset(source, startOffset, length),
      autofixContext,
      undefined,
      ["unnecessary"],
    )
  }

  private isBalancedMarkup(content: string): boolean {
    if (!content.includes("<")) return true

    const herb = this.context.herb

    if (!herb) return false

    return herb.parse(content).recursiveErrors().length === 0
  }
}

export class ActionViewNoUnnecessaryHTMLSafeRule extends ParserRule<UnnecessaryHTMLSafeAutofixContext> {
  static ruleName = "actionview-no-unnecessary-html-safe"
  static introducedIn = this.version("0.11.0")
  static defaultEnabledIn = this.version("0.11.0")
  static autocorrectable = true

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error",
      frameworks: ["actionview"],
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      prism_nodes: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense<UnnecessaryHTMLSafeAutofixContext>[] {
    const visitor = new ActionViewNoUnnecessaryHTMLSafeVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }

  autofix(offense: LintOffense<UnnecessaryHTMLSafeAutofixContext>, result: ParseResult): ParseResult | null {
    if (!offense.autofixContext) return null

    const { node, content } = offense.autofixContext
    const erbNode = node as unknown as ERBContentNode
    const parentInfo = findParentArray(result.value, erbNode)

    if (!parentInfo) return null

    const { array: parentArray, index: nodeIndex } = parentInfo
    const replacementNodes: Node[] = [createLiteral(content)]

    parentArray.splice(nodeIndex, 1, ...replacementNodes)

    return result
  }
}
