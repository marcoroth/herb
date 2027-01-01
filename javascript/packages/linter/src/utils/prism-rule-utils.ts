import { PrismVisitor, isPrismNodeType, isRubyParameterNode } from "@herb-tools/core"
import type { ERBBlockNode, Node, PrismNode } from "@herb-tools/core"

export const BINDING_DEBUGGER_METHODS = new Set(["pry", "irb"])
export const CONTROL_FLOW_METHODS = new Set(["raise", "throw", "fail"])
export const DEBUG_OUTPUT_METHODS = new Set(["p", "pp", "puts", "print", "warn", "debug", "byebug"])

const CONTROL_FLOW_NODE_TYPES = ["BreakNode", "NextNode", "RedoNode", "RetryNode", "ReturnNode"]
const COMPARISON_METHODS = new Set(["==", "===", "!=", "<=", ">=", "<=>", "=~"])

const STRING_EVAL_METHODS = new Set(["instance_eval", "class_eval", "module_eval"])
const EVAL_CONSTANTS = new Set(["Kernel", "TOPLEVEL_BINDING"])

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

export function isStringEvalCall(node: PrismNode): boolean {
  if (!isPrismNodeType(node, "CallNode")) return false
  if (!node.arguments_) return false
  if (STRING_EVAL_METHODS.has(node.name)) return !node.block
  if (node.name !== "eval") return false

  const receiver = node.receiver

  if (!receiver || isPrismNodeType(receiver, "SelfNode")) return true
  if (isPrismNodeType(receiver, "ConstantReadNode")) return EVAL_CONSTANTS.has(receiver.name)
  if (isPrismNodeType(receiver, "ConstantPathNode")) return !receiver.parent && EVAL_CONSTANTS.has(receiver.name ?? "")

  return isPrismNodeType(receiver, "CallNode") && receiver.name === "binding"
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

const LOCAL_WRITE_TYPES = [
  "LocalVariableWriteNode",
  "LocalVariableAndWriteNode",
  "LocalVariableOrWriteNode",
  "LocalVariableOperatorWriteNode",
  "LocalVariableTargetNode",
] as const

const NEW_SCOPE_TYPES = ["DefNode", "ClassNode", "ModuleNode", "SingletonClassNode"] as const

class LocalWriteCollector extends PrismVisitor {
  public readonly names: string[] = []

  override visit(node: PrismNode): void {
    if (!node) return
    if (NEW_SCOPE_TYPES.some(type => isPrismNodeType(node, type))) return

    if (isPrismNodeType(node, "BlockNode") || isPrismNodeType(node, "LambdaNode")) {
      const ownLocals = new Set<string>(node.locals ?? [])

      const innerNames = [...collectAssignedLocalNames(node.parameters), ...collectAssignedLocalNames(node.body)]

      this.names.push(...innerNames.filter(name => !ownLocals.has(name)))

      return
    }

    if (LOCAL_WRITE_TYPES.some(type => isPrismNodeType(node, type)) && typeof node.name === "string") {
      this.names.push(node.name)
    }

    for (const child of node.childNodes?.() ?? []) {
      if (child) this.visit(child)
    }
  }
}

/**
 * Every local variable name a Ruby expression writes, as in `card = ...`, `if card = other`,
 * `items(card = other)` or `for card in cards`. Writes to a block's own locals are left out.
 */
export function collectAssignedLocalNames(node: PrismNode | null | undefined): string[] {
  if (!node) return []

  const collector = new LocalWriteCollector()
  collector.visit(node)

  return collector.names
}

const CONDITION_HEADER_TYPES = ["IfNode", "UnlessNode", "WhileNode", "UntilNode", "CaseNode", "CaseMatchNode"] as const

/**
 * The local variable names a structural ERB tag writes in its own header, as in `if card = other`,
 * `items(card = other).each do` or `for card in cards`. Bodies come from later tags, so they are left out.
 */
export function headerAssignedLocalNames(node: PrismNode | null | undefined): string[] {
  if (!node) return []
  if (isPrismNodeType(node, "CallNode")) return [node.receiver, node.arguments_].flatMap(collectAssignedLocalNames)
  if (isPrismNodeType(node, "ForNode")) return [node.index, node.collection].flatMap(collectAssignedLocalNames)
  if (CONDITION_HEADER_TYPES.some(type => isPrismNodeType(node, type))) return collectAssignedLocalNames(node.predicate)
  if (isPrismNodeType(node, "WhenNode")) return (node.conditions ?? []).flatMap(collectAssignedLocalNames)
  if (isPrismNodeType(node, "InNode")) return collectAssignedLocalNames(node.pattern)
  if (isPrismNodeType(node, "RescueNode")) return [...(node.exceptions ?? []), node.reference].flatMap(collectAssignedLocalNames)

  return []
}

/**
 * Splits an assigned block opening, as in `card = capture do`, into the block call and the local names it assigns
 * once the block returns.
 */
export function unwrapBlockAssignment(node: PrismNode | null | undefined): { call: PrismNode | null | undefined; targetNames: string[] } {
  if (isPrismNodeType(node, "MultiWriteNode")) {
    return { call: node.value, targetNames: [...(node.lefts ?? []), node.rest, ...(node.rights ?? [])].flatMap(collectAssignedLocalNames) }
  }

  const type: string = node?.constructor?.name ?? ""

  if (type.endsWith("WriteNode") && node.value) {
    return { call: node.value, targetNames: type.startsWith("LocalVariable") ? [node.name] : [] }
  }

  return { call: node, targetNames: [] }
}

class OpenedBlockCallFinder extends PrismVisitor {
  public call: PrismNode | null = null

  constructor(private readonly tagEndOffset: number) {
    super()
  }

  override visit(node: PrismNode): void {
    if (!node || node.location.startOffset >= this.tagEndOffset) return

    super.visit(node)
  }

  visitCallNode(node: PrismNode): void {
    if (this.hasBlockOpenAtTagEnd(node)) this.call = node

    this.visitChildNodes(node)
  }

  private hasBlockOpenAtTagEnd(node: PrismNode): boolean {
    if (!isPrismNodeType(node.block, "BlockNode")) return false

    const { openingLoc, closingLoc } = node.block

    return openingLoc.startOffset < this.tagEndOffset && closingLoc.startOffset >= this.tagEndOffset
  }
}

/**
 * The call that an ERB block tag opens a block for, as in `capture` for `<% body = capture do %>`. The
 * Prism node of the tag covers everything up to the closing tag, so an assignment before the call or Ruby
 * after `end`, such as `end.html_safe` or `end || fallback`, makes the outer node a different one. The call
 * is found by its block, which is still open where the tag ends.
 */
export function openedBlockCall(node: ERBBlockNode): PrismNode | null {
  if (!node.prismNode || !node.tag_closing) return null

  const finder = new OpenedBlockCallFinder(node.tag_closing.range.from)
  finder.visit(node.prismNode)

  return finder.call
}

// Methods that call their block for its side effects and never read what it returns.
const BLOCK_VALUE_IGNORING_METHODS = new Set([
  "cycle",
  "downto",
  "each",
  "each_char",
  "each_cons",
  "each_entry",
  "each_index",
  "each_key",
  "each_line",
  "each_pair",
  "each_slice",
  "each_value",
  "each_with_index",
  "each_with_object",
  "find_each",
  "find_in_batches",
  "in_batches",
  "loop",
  "reverse_each",
  "step",
  "tap",
  "times",
  "upto",
])

// Methods that return an enumerator without a block, and whose result depends on what the block returns.
const BLOCK_VALUE_ENUMERATORS = new Set([
  "collect",
  "filter",
  "filter_map",
  "find_index",
  "flat_map",
  "group_by",
  "map",
  "max_by",
  "min_by",
  "partition",
  "reject",
  "select",
  "sort_by",
])

// Methods that pass what their block returns on to the enumerator they are called on.
const ENUMERATOR_FORWARDING_METHODS = new Set(["each", "each_with_index", "with_index"])

/**
 * Whether a call discards the return value of its block, as in `items.each do |item|`. A method called on an
 * enumerator passes the value on to it: `each.with_index` discards it, `map.with_index` and `map.each` don't.
 */
export function ignoresBlockValue(call: PrismNode | null | undefined): boolean {
  if (!isPrismNodeType(call, "CallNode")) return false
  if (call.name === "with_index") return ignoresBlockValue(call.receiver)
  if (ENUMERATOR_FORWARDING_METHODS.has(call.name) && isBlockValueEnumerator(call.receiver)) return false

  return BLOCK_VALUE_IGNORING_METHODS.has(call.name)
}

function isBlockValueEnumerator(node: PrismNode | null | undefined): boolean {
  if (!isPrismNodeType(node, "CallNode") || node.block) return false
  if (ENUMERATOR_FORWARDING_METHODS.has(node.name)) return isBlockValueEnumerator(node.receiver)

  return !node.arguments_ && BLOCK_VALUE_ENUMERATORS.has(node.name)
}

const STORED_BLOCK_METHODS = new Set(["content_for", "provide"])

/**
 * Whether a block call stores what its block renders, as in `content_for :head do`, so that the
 * content doesn't appear where the block is written. A `capture` returns its content, so it only
 * counts when the ERB tag doesn't output the result.
 */
export function isStoredBlockCall(node: PrismNode | null | undefined, isOutput: boolean): boolean {
  const { call } = unwrapBlockAssignment(node)

  if (!isPrismNodeType(call, "CallNode") || call.receiver) return false
  if (call.name === "capture") return !isOutput

  return STORED_BLOCK_METHODS.has(call.name)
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
