import { isPrismNodeType, isRubyParameterNode } from "@herb-tools/core"
import type { Node, PrismNode } from "@herb-tools/core"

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

const RENDER_RECEIVERS = new Set(["helpers", "view_context"])

function isBareIdentifierCall(node: PrismNode): boolean {
  return isPrismNodeType(node, "CallNode") && !node.receiver && !node.openingLoc && !node.arguments_ && !node.block
}

/**
 * Whether `node` is a ViewComponent slot setter call such as `card.with_header`.
 */
export function isSlotSetterCall(node: PrismNode): boolean {
  return isPrismNodeType(node, "CallNode") && Boolean(node.receiver) && node.name.startsWith("with_")
}

/**
 * Whether `node` is a `render` call whose block yields a slot builder:
 * `render`, `helpers.render` or `view_context.render`.
 */
export function isSlotBuilderRenderCall(node: PrismNode): boolean {
  if (!isPrismNodeType(node, "CallNode") || node.name !== "render") return false
  if (!node.receiver) return true

  const receiver = node.receiver

  return isPrismNodeType(receiver, "CallNode") && isBareIdentifierCall(receiver) && RENDER_RECEIVERS.has(receiver.name)
}

/**
 * Whether `node` is called directly on one of `localNames`, as in `card.with_header`
 * but not `card.child.with_header` or `card().with_header`.
 */
export function isDirectCallOnLocal(node: PrismNode, localNames: Set<string>): boolean {
  const receiver = node.receiver

  if (isPrismNodeType(receiver, "LocalVariableReadNode")) return localNames.has(receiver.name)
  if (isBareIdentifierCall(receiver)) return localNames.has(receiver.name)

  return false
}

/**
 * The names an ERB block binds through its parameters, as in `|card, index|`.
 */
export function blockArgumentNames(node: { block_arguments: Node[] }): string[] {
  const names: string[] = []

  for (const argument of node.block_arguments) {
    if (!isRubyParameterNode(argument)) continue

    const name = argument.name?.value
    if (name) names.push(name)
  }

  return names
}

/**
 * The block-local variables of a block call, as in `|item; card|`.
 */
export function blockLocalVariableNames(node: PrismNode | null | undefined): string[] {
  const locals = node?.block?.parameters?.locals ?? []

  return locals.map((local: PrismNode) => local?.name).filter((name: unknown): name is string => typeof name === "string")
}

function localTargetNames(target: PrismNode | null | undefined): string[] {
  if (!target) return []
  if (isPrismNodeType(target, "LocalVariableTargetNode")) return [target.name]
  if (isPrismNodeType(target, "SplatNode")) return localTargetNames(target.expression)
  if (isPrismNodeType(target, "MultiTargetNode") || isPrismNodeType(target, "MultiWriteNode")) {
    return [...(target.lefts ?? []), target.rest, ...(target.rights ?? [])].flatMap(localTargetNames)
  }

  return []
}

/**
 * The names a `for` loop binds, as in `for card in cards` or `for (key, *rest), value in pairs`.
 */
export function forLoopIndexNames(node: PrismNode | null | undefined): string[] {
  if (!node || !isPrismNodeType(node, "ForNode")) return []

  return localTargetNames(node.index)
}

/**
 * The local variable names an assignment statement writes, as in `card = ...` or `(card, other), extra = ...`.
 */
export function assignedLocalNames(node: PrismNode): string[] {
  if (isPrismNodeType(node, "MultiWriteNode")) return localTargetNames(node)

  const type: string = node?.constructor?.name ?? ""

  if (type.startsWith("LocalVariable") && type.endsWith("WriteNode")) return [node.name]

  return []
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
