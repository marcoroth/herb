import { isPrismNodeType } from "@herb-tools/core"
import type { PrismNode } from "@herb-tools/core"

export const BINDING_DEBUGGER_METHODS = new Set(["pry", "irb"])
export const CONTROL_FLOW_METHODS = new Set(["raise", "throw", "fail"])
export const DEBUG_OUTPUT_METHODS = new Set(["p", "pp", "puts", "print", "warn", "debug", "byebug"])

const CONTROL_FLOW_NODE_TYPES = ["BreakNode", "NextNode", "RedoNode", "RetryNode", "ReturnNode"]
const COMPARISON_METHODS = new Set(["==", "===", "!=", "<=", ">=", "<=>", "=~"])

export const SIDE_EFFECT_METHODS = new Set([
  "content_for",
  "provide",
  "flush",
  "turbo_refreshes_with",
  "turbo_exempts_page_from_cache",
  "turbo_exempts_page_from_preview",
  "turbo_page_requires_reload",
])

export function isSideEffectCall(node: PrismNode): boolean {
  if (!isPrismNodeType(node, "CallNode")) return false
  if (node.receiver) return false

  return SIDE_EFFECT_METHODS.has(node.name)
}

export function isControlFlowNode(node: PrismNode): boolean {
  const type: string = node?.constructor?.name
  if (!type) return false

  if (CONTROL_FLOW_NODE_TYPES.includes(type)) return true

  if (isPrismNodeType(node, "CallNode") && !node.receiver) {
    return CONTROL_FLOW_METHODS.has(node.name)
  }

  return false
}

export function unwrapModifierStatement(node: PrismNode): PrismNode {
  if (
    !isPrismNodeType(node, "IfNode") &&
    !isPrismNodeType(node, "UnlessNode") &&
    !isPrismNodeType(node, "WhileNode") &&
    !isPrismNodeType(node, "UntilNode")
  ) {
    return node
  }

  const body = node.statements?.body
  if (!body || body.length !== 1) return node

  return body[0]
}

export function isAssignmentNode(prismNode: PrismNode): boolean {
  const type: string = prismNode?.constructor?.name
  if (!type) return false

  return type.endsWith("WriteNode")
}

export function isAttributeWriteCall(node: PrismNode): boolean {
  if (!isPrismNodeType(node, "CallNode")) return false
  if (!node.receiver) return false
  if (!node.name.endsWith("=")) return false

  return !COMPARISON_METHODS.has(node.name)
}

export function isDebugOutputCall(node: PrismNode): boolean {
  if (!node.receiver && DEBUG_OUTPUT_METHODS.has(node.name)) return true

  if (BINDING_DEBUGGER_METHODS.has(node.name)) {
    const receiver = node.receiver

    if (isPrismNodeType(receiver, "CallNode")) {
      return receiver.name === "binding" && !receiver.receiver
    }
  }

  return false
}

export function isSleepCall(node: PrismNode): boolean {
  if (!isPrismNodeType(node, "CallNode")) return false
  if (node.name !== "sleep") return false

  const receiver = node.receiver

  if (!receiver) return true

  return isPrismNodeType(receiver, "ConstantReadNode") && receiver.name === "Kernel"
}

export function rootReceiver(node: PrismNode): PrismNode {
  let current = node

  while (current.receiver) {
    current = current.receiver
  }

  return current
}

export function isCallOnLocal(node: PrismNode, localNames: Set<string>): boolean {
  const root = rootReceiver(node)

  if (isPrismNodeType(root, "LocalVariableReadNode")) {
    return localNames.has(root.name)
  }

  if (isPrismNodeType(root, "CallNode") && !root.receiver) {
    return localNames.has(root.name)
  }

  return false
}


export function isStaticPartialPath(node: PrismNode): boolean {
  if (isStringLiteral(node)) return true

  if (isPrismNodeType(node, "IfNode")) {
    return branchesOf(node).every(branch => branch !== null && isStaticPartialPath(branch))
  }

  return false
}

function isStringLiteral(node: PrismNode): boolean {
  if (isPrismNodeType(node, "StringNode")) return true
  if (!isPrismNodeType(node, "InterpolatedStringNode")) return false

  return node.parts.every((part: PrismNode) => isStringLiteral(part))
}

function branchesOf(node: PrismNode): (PrismNode | null)[] {
  const branches: (PrismNode | null)[] = [onlyStatement(node.statements)]
  const subsequent = node.subsequent

  if (!subsequent) return [...branches, null]

  if (isPrismNodeType(subsequent, "ElseNode")) return [...branches, onlyStatement(subsequent.statements)]

  return [...branches, subsequent]
}

function onlyStatement(statements: PrismNode | null | undefined): PrismNode | null {
  if (!isPrismNodeType(statements, "StatementsNode")) return null

  const body = statements.body ?? []

  return body.length === 1 ? body[0] : null
}

export function constructsObject(node: PrismNode): boolean {
  let current: PrismNode | undefined = node

  while (current) {
    if (isPrismNodeType(current, "CallNode") && current.name === "new") return true

    current = current.receiver ?? undefined
  }

  return false
}
