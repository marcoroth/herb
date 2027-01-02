import { isPrismNodeType, substringFromByteOffset } from "@herb-tools/core"

import type { PrismNode, PrismNodes } from "@herb-tools/core"
import type { ConditionalNode, TemplateLayout } from "./split-value-utils.js"

const SELF_CONTAINED_TYPES = [
  "ArrayNode",
  "ConstantPathNode",
  "ConstantReadNode",
  "FalseNode",
  "FloatNode",
  "GlobalVariableReadNode",
  "HashNode",
  "InstanceVariableReadNode",
  "IntegerNode",
  "InterpolatedStringNode",
  "InterpolatedSymbolNode",
  "LocalVariableReadNode",
  "NilNode",
  "ParenthesesNode",
  "SelfNode",
  "StringNode",
  "SymbolNode",
  "TrueNode",
] as const

const CONDITIONAL_TYPES = ["IfNode", "UnlessNode", "CaseNode", "CaseMatchNode", "BeginNode"] as const

const LOCAL_VARIABLE_BINDING_TYPES = [
  "LocalVariableAndWriteNode",
  "LocalVariableOperatorWriteNode",
  "LocalVariableOrWriteNode",
  "LocalVariableTargetNode",
  "LocalVariableWriteNode",
] as const

const OPERATOR_METHODS = new Set([
  "!", "~", "+@", "-@",
  "**", "*", "/", "%", "+", "-",
  "<<", ">>", "&", "|", "^",
  "<", "<=", ">", ">=",
  "==", "===", "!=", "=~", "!~", "<=>",
])

const COMPARISON_METHODS = new Set(["==", "===", "!=", "<=", ">="])

/**
 * The ERB tag that computes the value of a split `if` or `unless` with a ternary, or `null` when it can't be
 * written on a single line.
 */
export function suggestTernary(conditional: ConditionalNode, program: PrismNode, layout: TemplateLayout, source: string): string | null {
  const parts = ternaryParts(conditional)
  if (!parts) return null

  const operands = [parts.predicate, parts.truthy, parts.falsy].map(node => node ? operandSource(node, layout, source) : "nil")
  if (operands.includes(null)) return null

  const [predicate, truthy, falsy] = operands
  const ternary = `${predicate} ? ${truthy} : ${falsy}`

  return singleLine(layout.replaceInTags(conditional, acceptsTernary(conditional, program) ? ternary : `(${ternary})`))
}

/**
 * The ERB tag that holds a split block on a single line, or `null` when it can't be written that way.
 */
export function suggestInlineBlock(call: PrismNodes.CallNode, layout: TemplateLayout, source: string): string | null {
  const { block } = call
  if (!isPrismNodeType(block, "BlockNode") || !isPrismNodeType(block.body, "StatementsNode")) return null
  if (call.arguments_ && !call.openingLoc) return null

  const statement = singleStatement(block.body)
  const body = statement && statementSource(statement, layout, source)
  if (!body) return null

  const parameters = isPrismNodeType(block.parameters, "BlockParametersNode") ? `${nodeSource(block.parameters, source)} ` : ""

  return singleLine(layout.replaceInTags(block, `{ ${parameters}${body} }`))
}

/**
 * The only statement in a branch or block, unless it is a conditional itself.
 */
export function singleStatement(statements: PrismNodes.StatementsNode | null | undefined): PrismNode | null {
  if (statements?.body.length !== 1) return null

  const [statement] = statements.body

  return CONDITIONAL_TYPES.some(type => isPrismNodeType(statement, type)) ? null : statement
}

function ternaryParts(conditional: ConditionalNode): { predicate: PrismNode, truthy: PrismNode | null, falsy: PrismNode | null } | null {
  if (!isPrismNodeType(conditional, "IfNode") && !isPrismNodeType(conditional, "UnlessNode")) return null

  const alternative = isPrismNodeType(conditional, "IfNode") ? conditional.subsequent : conditional.elseClause
  if (alternative && !isPrismNodeType(alternative, "ElseNode")) return null

  const consequence = singleStatement(conditional.statements)
  const otherwise = alternative ? singleStatement(alternative.statements) : null
  if (!consequence || (alternative && !otherwise)) return null

  if (isPrismNodeType(conditional, "IfNode")) return { predicate: conditional.predicate, truthy: consequence, falsy: otherwise }
  if (otherwise && (bindsLocalVariable(consequence) || bindsLocalVariable(otherwise))) return null

  return { predicate: conditional.predicate, truthy: otherwise, falsy: consequence }
}

/**
 * Whether a node assigns a local variable. Ruby resolves a name to a local variable only after its assignment, so
 * such a node can't trade places with another one.
 */
function bindsLocalVariable(node: PrismNode): boolean {
  if (LOCAL_VARIABLE_BINDING_TYPES.some(type => isPrismNodeType(node, type))) return true

  return node.compactChildNodes().some((child: PrismNode) => bindsLocalVariable(child))
}

function acceptsTernary(conditional: ConditionalNode, program: PrismNode): boolean {
  const [parent, grandparent] = findAncestors(program, conditional)

  if (isPrismNodeType(parent, "StatementsNode")) return isPrismNodeType(grandparent, "ParenthesesNode")
  if (isPrismNodeType(parent, "ArgumentsNode")) return isPrismNodeType(grandparent, "CallNode") && Boolean(grandparent.openingLoc)

  return Boolean(parent?.constructor.name.endsWith("WriteNode"))
}

function findAncestors(root: PrismNode, target: PrismNode): PrismNode[] {
  for (const child of root.compactChildNodes() as PrismNode[]) {
    if (child === target) return [root]

    const ancestors = findAncestors(child, target)
    if (ancestors.length > 0) return [...ancestors, root]
  }

  return []
}

function operandSource(node: PrismNode, layout: TemplateLayout, source: string): string | null {
  const operand = statementSource(node, layout, source)
  if (operand === null) return null

  return isSelfContained(node, source) ? operand : `(${operand})`
}

function statementSource(node: PrismNode, layout: TemplateLayout, source: string): string | null {
  if (layout.isSplit(node) || containsHeredoc(node, source)) return null

  return nodeSource(node, source)
}

/**
 * Whether a node keeps its meaning as an operand of a ternary without parentheses around it.
 */
function isSelfContained(node: PrismNode, source: string): boolean {
  if (isPrismNodeType(node, "AndNode") || isPrismNodeType(node, "OrNode")) {
    const operator = substringFromByteOffset(source, node.operatorLoc.startOffset, node.operatorLoc.length)

    return ["&&", "||"].includes(operator) && isSelfContained(node.left, source) && isSelfContained(node.right, source)
  }

  if (isPrismNodeType(node, "CallNode")) {
    if (node.name.endsWith("=") && !COMPARISON_METHODS.has(node.name)) return false
    if (node.openingLoc) return true
    if (isOperatorCall(node)) return !usesNotKeyword(node, source) && operatorOperands(node).every(operand => isSelfContained(operand, source))

    return !node.arguments_
  }

  return SELF_CONTAINED_TYPES.some(type => isPrismNodeType(node, type))
}

function isOperatorCall(call: PrismNodes.CallNode): boolean {
  return !call.callOperatorLoc && OPERATOR_METHODS.has(call.name)
}

function usesNotKeyword(call: PrismNodes.CallNode, source: string): boolean {
  const { messageLoc } = call

  return Boolean(messageLoc) && substringFromByteOffset(source, messageLoc!.startOffset, messageLoc!.length) === "not"
}

function operatorOperands(call: PrismNodes.CallNode): PrismNode[] {
  return [call.receiver, ...(call.arguments_?.arguments_ ?? [])].filter(operand => operand !== null)
}

function containsHeredoc(node: PrismNode, source: string): boolean {
  const { openingLoc } = node as { openingLoc?: PrismNode["location"] | null }

  if (openingLoc && substringFromByteOffset(source, openingLoc.startOffset, openingLoc.length).startsWith("<<")) return true

  return node.compactChildNodes().some((child: PrismNode) => containsHeredoc(child, source))
}

function nodeSource(node: PrismNode, source: string): string {
  return substringFromByteOffset(source, node.location.startOffset, node.location.length)
}

function singleLine(suggestion: string | null): string | null {
  return suggestion?.includes("\n") ? null : suggestion
}
