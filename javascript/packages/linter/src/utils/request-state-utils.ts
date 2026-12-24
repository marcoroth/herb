import { PrismVisitor, SourceOffsets, isPrismNodeType } from "@herb-tools/core"
import { getBasename } from "./file-utils.js"
import { strictLocalsDeclarationOf, strictLocalsDefaultsOf } from "./strict-locals-utils.js"

import type { ParseResult, PrismNode } from "@herb-tools/core"
import type { LintContext } from "../types.js"
import type { StrictLocalsDeclarationCollector } from "./strict-locals-utils.js"

const LOOKUP_METHODS = new Set(["[]", "fetch", "dig"])

export interface RequestStateLookup {
  node: PrismNode
  key: string
}

export interface RequestStateRead {
  node: PrismNode
  call: PrismNode | null
  chain: PrismNode[]
  defaultedLocal: string | null
  mayBeLocal: boolean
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

export function namedCallOf(call: PrismNode | null): PrismNode | null {
  if (!call?.messageLoc || !/^[a-z_]\w*[?!]?$/i.test(call.name)) return null

  return call
}

export function readLocationOf(node: PrismNode): { startOffset: number; length: number } {
  const { startOffset } = node.location
  const endLocation = node.closingLoc ?? node.messageLoc

  return { startOffset, length: endLocation.startOffset + endLocation.length - startOffset }
}

export function readExpressionRangeOf(read: RequestStateRead): { startOffset: number; length: number } {
  const { startOffset } = read.node.location
  const endLocation = namedCallOf(read.call)?.messageLoc ?? readLocationOf(read.node)

  return {
    startOffset: read.baseOffset + startOffset,
    length: endLocation.startOffset + endLocation.length - startOffset,
  }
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

function declaresLocal(declaration: StrictLocalsDeclarationCollector, name: string, fileName: string | undefined): boolean {
  if (declaration.hasDeclaration) return declaration.locals.has(name) || declaration.keywordRestName === name

  return fileName !== undefined && getBasename(fileName).split(".")[0] === `_${name}`
}

export function strictLocalAdvice(name: string): string {
  return ` If \`${name}\` is a local that the caller passes in, declare it as a strict local.`
}

function isExplicitCall(node: PrismNode): boolean {
  return Boolean(node.receiver || node.openingLoc)
}

export function requestStateReadsOf(result: ParseResult, methodName: string, offsets: SourceOffsets, context?: Partial<LintContext>): RequestStateRead[] {
  const program = result.value.prismNode

  if (!program) return []

  const declaration = strictLocalsDeclarationOf(result.value)
  const isLocal = declaresLocal(declaration, methodName, context?.fileName)
  const acceptsOtherLocals = !declaration.hasDeclaration || declaration.hasKeywordRest

  const reads: RequestStateRead[] = readsIn(program, methodName)
    .filter(read => !isLocal || isExplicitCall(read.node))
    .map(read => ({ ...read, defaultedLocal: null, mayBeLocal: acceptsOtherLocals && !isExplicitCall(read.node), baseOffset: 0 }))

  if (!context?.herb) return reads

  for (const { local, program: defaultProgram, startOffset } of strictLocalsDefaultsOf(result.value, context.herb, offsets)) {
    for (const read of readsIn(defaultProgram, methodName)) {
      reads.push({ ...read, defaultedLocal: local, mayBeLocal: false, baseOffset: startOffset })
    }
  }

  return reads
}
