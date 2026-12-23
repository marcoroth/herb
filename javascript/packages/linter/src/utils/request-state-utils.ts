import { PrismVisitor, SourceOffsets, isPrismNodeType } from "@herb-tools/core"
import { projectRelativePath } from "@herb-tools/analysis"
import { getBasename } from "./file-utils.js"
import { strictLocalsDeclarationOf, strictLocalsDefaultsOf } from "./strict-locals-utils.js"

import type { ParseResult, PrismNode } from "@herb-tools/core"
import type { LintContext } from "../types.js"

export const RUBY_OBJECT_METHODS: ReadonlySet<string> = new Set([
  "as_json", "blank?", "class", "clone", "dup", "eql?", "equal?", "frozen?", "hash", "inspect",
  "instance_of?", "instance_variable_get", "is_a?", "itself", "kind_of?", "nil?", "object_id",
  "presence", "present?", "public_send", "respond_to?", "send", "tap", "then", "to_json", "to_s",
  "try", "try!",
])

export const LOOKUP_METHODS = new Set(["[]", "fetch", "dig"])

export interface RequestStateLookup {
  node: PrismNode
  key: string
}

export interface RequestStateRead {
  node: PrismNode
  call: PrismNode | null
  chain: PrismNode[]
  defaultedLocal: string | null
  baseOffset: number
}

type CollectedRead = Pick<RequestStateRead, "node" | "call" | "chain">

class RequestStateReadCollector extends PrismVisitor {
  readonly reads: CollectedRead[] = []

  private readonly handledNodes = new Set<PrismNode>()

  constructor(private readonly methodName: string) {
    super()
  }

  visitCallNode(node: PrismNode): void {
    this.collectReceiver(node)

    if (this.isRequestStateRead(node)) {
      this.collect(node, [])
    }

    this.visitChildNodes(node)
  }

  visitIndexOrWriteNode(node: PrismNode): void {
    this.collectIndexWrite(node)
  }

  visitIndexAndWriteNode(node: PrismNode): void {
    this.collectIndexWrite(node)
  }

  visitIndexOperatorWriteNode(node: PrismNode): void {
    this.collectIndexWrite(node)
  }

  visitIndexTargetNode(node: PrismNode): void {
    this.collectIndexWrite(node)
  }

  private collectIndexWrite(node: PrismNode): void {
    this.collectReceiver(node)
    this.visitChildNodes(node)
  }

  private collectReceiver(node: PrismNode): void {
    const chain: PrismNode[] = [node]

    let receiver = node.receiver

    while (isPrismNodeType(receiver, "CallNode") && !this.isRequestStateRead(receiver)) {
      chain.unshift(receiver)
      receiver = receiver.receiver
    }

    if (this.isRequestStateRead(receiver)) {
      this.collect(receiver, chain)
    }
  }

  private collect(node: PrismNode, chain: PrismNode[]): void {
    if (this.handledNodes.has(node)) return

    this.handledNodes.add(node)
    this.reads.push({ node, call: chain[0] ?? null, chain })
  }

  private isRequestStateRead(node: PrismNode | null | undefined): boolean {
    if (!isPrismNodeType(node, "CallNode")) return false
    if (node.name !== this.methodName) return false

    if (node.receiver && !isPrismNodeType(node.receiver, "SelfNode")) return false

    return !node.arguments_ && !node.block
  }
}

function literalKey(node: PrismNode): string | null {
  if (!isPrismNodeType(node, "SymbolNode") && !isPrismNodeType(node, "StringNode")) return null

  return node.unescaped?.value ?? null
}

export function requestStateLookupFor(call: PrismNode | null): RequestStateLookup | null {
  if (!call || !LOOKUP_METHODS.has(call.name)) return null

  const lookupArguments = call.arguments_?.arguments_ ?? []
  const keys = (call.name === "fetch" ? lookupArguments.slice(0, 1) : lookupArguments).map(literalKey)

  if (keys.length === 0 || keys.includes(null)) return null

  return { node: call, key: call.name === "dig" ? keys[keys.length - 1] : keys[0] }
}

function readsIn(program: PrismNode, methodName: string): CollectedRead[] {
  const collector = new RequestStateReadCollector(methodName)

  collector.visit(program)

  return collector.reads
}

function receivesLocal(result: ParseResult, name: string, context?: Partial<LintContext>): boolean {
  if (strictLocalsDeclarationOf(result.value).locals.has(name)) return true

  const fileName = context?.fileName

  if (!fileName) return false

  const callSites = context.partialCallers?.callersOf(projectRelativePath(fileName, context.projectPath)) ?? []

  if (callSites.some(callSite => callSite.locals.includes(name) || callSite.objectLocal === name)) return true
  if (getBasename(fileName).split(".")[0] !== `_${name}`) return false

  return !callSites.some(callSite => callSite.via === "render")
}

function isExplicitCall(node: PrismNode): boolean {
  return Boolean(node.receiver || node.openingLoc)
}

export function requestStateReadsOf(result: ParseResult, methodName: string, offsets: SourceOffsets, context?: Partial<LintContext>): RequestStateRead[] {
  const program = result.value.prismNode

  if (!program) return []

  const localReceived = receivesLocal(result, methodName, context)
  const reads: RequestStateRead[] = readsIn(program, methodName)
    .filter(read => !localReceived || isExplicitCall(read.node))
    .map(read => ({ ...read, defaultedLocal: null, baseOffset: 0 }))

  if (!context?.herb) return reads

  for (const { local, program: defaultProgram, startOffset } of strictLocalsDefaultsOf(result.value, context.herb, offsets)) {
    for (const read of readsIn(defaultProgram, methodName)) {
      reads.push({ ...read, defaultedLocal: local, baseOffset: startOffset })
    }
  }

  return reads
}
