import { Visitor, isERBOutputNode, createLiteral, createERBOutputNode, findParentArray, isPrismNodeType, staticStringValue, stringIndexFromByteOffset, substringFromByteOffset } from "@herb-tools/core"

import { ASTRewriter } from "../ast-rewriter.js"

import type { RewriteContext } from "../context.js"
import type { Node, ERBContentNode, HTMLAttributeValueNode, PrismNode } from "@herb-tools/core"

const STRING_NODE_TYPE = "StringNode"
const INTERPOLATED_STRING_NODE_TYPE = "InterpolatedStringNode"
const EMBEDDED_STATEMENTS_NODE_TYPE = "EmbeddedStatementsNode"
const EMBEDDED_VARIABLE_NODE_TYPE = "EmbeddedVariableNode"

export interface TextPart {
  type: "text"
  content: string
}

export interface ExpressionPart {
  type: "expression"
  expression: string
}

export type ReplacementPart = TextPart | ExpressionPart

export interface InlineSafetyOptions {
  attributeValue?: HTMLAttributeValueNode | null
  escaped?: boolean
}

export function isSafeToInline(parts: ReplacementPart[], options: InlineSafetyOptions = {}): boolean {
  const { attributeValue = null, escaped = true } = options

  if (attributeValue && !attributeValue.quoted) return false

  const quote = attributeValue?.open_quote?.value ?? null

  return parts.every(part => {
    if (part.type !== "text") return true
    if (escaped && (part.content.includes("<") || part.content.includes("&"))) return false
    if (quote && part.content.includes(quote)) return false

    return true
  })
}

class ERBStringToDirectOutputVisitor extends Visitor {
  private root: Node
  private attributeValue: HTMLAttributeValueNode | null = null

  constructor(root: Node) {
    super()
    this.root = root
  }

  visitHTMLAttributeValueNode(node: HTMLAttributeValueNode): void {
    const previousAttributeValue = this.attributeValue

    this.attributeValue = node

    super.visitHTMLAttributeValueNode(node)

    this.attributeValue = previousAttributeValue
  }

  visitERBContentNode(node: ERBContentNode): void {
    if (!isERBOutputNode(node)) {
      this.visitChildNodes(node)
      return
    }

    const prismNode = node.prismNode
    if (!prismNode) {
      this.visitChildNodes(node)
      return
    }

    const source = node.source
    if (!source) {
      this.visitChildNodes(node)
      return
    }

    if (!ERBStringToDirectOutputRewriter.isStringOutputNode(prismNode)) {
      this.visitChildNodes(node)
      return
    }

    const replacementParts = ERBStringToDirectOutputRewriter.extractReplacementParts(prismNode, source)

    if (!replacementParts) {
      this.visitChildNodes(node)
      return
    }

    if (!isSafeToInline(replacementParts, { attributeValue: this.attributeValue })) {
      this.visitChildNodes(node)
      return
    }

    const tagOpening = node.tag_opening?.value ?? "<%="
    const tagClosing = node.tag_closing?.value ?? "%>"

    const parentInfo = findParentArray(this.root, node)

    if (!parentInfo) {
      this.visitChildNodes(node)
      return
    }

    const { array: parentArray, index: nodeIndex } = parentInfo
    const replacementNodes: Node[] = []

    for (const part of replacementParts) {
      if (part.type === "text") {
        replacementNodes.push(createLiteral(part.content))
      } else {
        replacementNodes.push(createERBOutputNode(` ${part.expression.trim()} `, tagOpening, tagClosing))
      }
    }

    parentArray.splice(nodeIndex, 1, ...replacementNodes)
  }
}

export class ERBStringToDirectOutputRewriter extends ASTRewriter {
  get name(): string {
    return "erb-string-to-direct-output"
  }

  get description(): string {
    return "Replaces ERB string output with direct text and expression tags"
  }

  rewrite<T extends Node>(node: T, _context: RewriteContext): T {
    const visitor = new ERBStringToDirectOutputVisitor(node)

    visitor.visit(node)

    return node
  }

  static isStringOutputNode(prismNode: PrismNode): boolean {
    return isPrismNodeType(prismNode, STRING_NODE_TYPE) || isPrismNodeType(prismNode, INTERPOLATED_STRING_NODE_TYPE)
  }

  static extractStringContent(stringNode: PrismNode, source: string): string {
    const unescapedValue = stringNode.unescaped?.value

    if (typeof unescapedValue === "string") {
      return unescapedValue
    }

    const location = stringNode.contentLoc

    if (location) {
      return substringFromByteOffset(source, location.startOffset, location.length)
    }

    return ""
  }

  static extractExpressionSource(embeddedNode: PrismNode, source: string): string | null {
    const openingLocation = embeddedNode.openingLoc
    const closingLocation = embeddedNode.closingLoc

    if (!openingLocation || !closingLocation) return null

    const expressionStart = stringIndexFromByteOffset(source, openingLocation.startOffset + openingLocation.length)
    const expressionEnd = stringIndexFromByteOffset(source, closingLocation.startOffset)

    return source.substring(expressionStart, expressionEnd)
  }

  static extractReplacementParts(prismNode: PrismNode, source: string): ReplacementPart[] | null {
    if (isPrismNodeType(prismNode, STRING_NODE_TYPE)) {
      const textContent = this.extractStringContent(prismNode, source)
      return [{ type: "text", content: textContent }]
    }

    if (isPrismNodeType(prismNode, INTERPOLATED_STRING_NODE_TYPE)) {
      const staticContent = staticStringValue(prismNode)
      if (staticContent !== null) return [{ type: "text", content: staticContent }]

      const replacementParts: ReplacementPart[] = []

      if (!this.collectInterpolatedParts(prismNode, source, replacementParts)) return null

      return replacementParts.length > 0 ? replacementParts : null
    }

    return null
  }

  private static collectInterpolatedParts(prismNode: PrismNode, source: string, replacementParts: ReplacementPart[]): boolean {
    for (const part of prismNode.parts ?? []) {
      if (isPrismNodeType(part, STRING_NODE_TYPE)) {
        this.appendText(replacementParts, this.extractStringContent(part, source))
      } else if (isPrismNodeType(part, INTERPOLATED_STRING_NODE_TYPE)) {
        if (!this.collectInterpolatedParts(part, source, replacementParts)) return false
      } else if (isPrismNodeType(part, EMBEDDED_VARIABLE_NODE_TYPE)) {
        const { startOffset, length } = part.variable.location

        replacementParts.push({ type: "expression", expression: substringFromByteOffset(source, startOffset, length) })
      } else if (isPrismNodeType(part, EMBEDDED_STATEMENTS_NODE_TYPE)) {
        const expression = this.extractExpressionSource(part, source)

        if (expression === null) return false

        if (expression) {
          replacementParts.push({ type: "expression", expression })
        }
      } else {
        return false
      }
    }

    return true
  }

  private static appendText(replacementParts: ReplacementPart[], content: string): void {
    if (!content) return

    const previous = replacementParts[replacementParts.length - 1]

    if (previous?.type === "text") {
      previous.content += content
    } else {
      replacementParts.push({ type: "text", content })
    }
  }
}
