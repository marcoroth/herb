import { SourceOffsets, isPrismNodeType, substringFromByteOffset } from "@herb-tools/core"
import { readLocationOf, requestStateLookupFor, requestStateReadsOf, strictLocalAdvice } from "./request-state-utils.js"
import { localVariableName } from "./strict-locals-utils.js"

import type { Location, ParseResult, PrismNode } from "@herb-tools/core"
import type { LintContext } from "../types.js"
import type { RequestStateRead } from "./request-state-utils.js"

const INDEX_WRITE_NODES = ["IndexOrWriteNode", "IndexAndWriteNode", "IndexOperatorWriteNode", "IndexTargetNode"] as const

export interface RequestStore {
  name: string
  accessors?: ReadonlySet<string>
}

export interface RequestStoreOffense {
  message: string
  location: Location
}

function isIndexWrite(call: PrismNode | null): boolean {
  if (!call) return false

  return call.name === "[]=" || INDEX_WRITE_NODES.some(type => isPrismNodeType(call, type))
}

function endOffsetOf(location: { startOffset: number, length: number }): number {
  return location.startOffset + location.length
}

function assignmentMessage(store: RequestStore, expression: string): string {
  return `Avoid changing \`${expression}\` in partials. Change it in the controller instead, since rendering a partial should not change \`${store.name}\` for the requests that follow.`
}

function emptyReason(store: RequestStore): string {
  return `since \`${store.name}\` is empty when the partial is rendered from a job or a broadcast`
}

function wholeStoreMessage(store: RequestStore, mayBeLocal: boolean, expression: string): string {
  return `Avoid using \`${expression}\` in partials. Pass the values the partial needs in as locals, ${emptyReason(store)}. Make any changes to \`${store.name}\` in the controller.${mayBeLocal ? strictLocalAdvice(store.name) : ""}`
}

function defaultMessage(store: RequestStore, defaultedLocal: string, expression: string): string {
  return `Avoid defaulting \`${defaultedLocal}\` to \`${expression}\` in partials. Make \`${defaultedLocal}\` a required local and pass it from the caller, ${emptyReason(store)}.`
}

function lookupMessage(store: RequestStore, key: string, expression: string): string {
  const local = localVariableName(key)
  const advice = local ? `Pass \`${local}\` in as a local instead` : "Pass the values the partial needs in as locals"

  return `Avoid reading \`${expression}\` in partials. ${advice}, ${emptyReason(store)}.`
}

function messageFor(store: RequestStore, read: RequestStateRead, assigned: boolean, key: string | null, expression: string): string {
  if (assigned) return assignmentMessage(store, expression)
  if (read.defaultedLocal) return defaultMessage(store, read.defaultedLocal, expression)
  if (key !== null) return lookupMessage(store, key, expression)

  return wholeStoreMessage(store, read.mayBeLocal, expression)
}

export function requestStoreOffensesIn(result: ParseResult, store: RequestStore, context?: Partial<LintContext>): RequestStoreOffense[] {
  const source = result.value.source

  if (!source) return []

  const offsets = new SourceOffsets(source)
  const reads = requestStateReadsOf(result, store.name, offsets, context)

  return reads.map(read => {
    const { node, chain, baseOffset } = read
    const call = chain.find(({ name }) => !store.accessors?.has(name)) ?? null
    const lookup = requestStateLookupFor(call)
    const assigned = isIndexWrite(call)

    let endOffset = endOffsetOf(readLocationOf(node))

    if (lookup) endOffset = endOffsetOf(lookup.node.location)
    if (assigned && call?.closingLoc) endOffset = endOffsetOf(call.closingLoc)

    const startOffset = baseOffset + node.location.startOffset
    const length = endOffset - node.location.startOffset
    const expression = substringFromByteOffset(source, startOffset, length)

    return {
      message: messageFor(store, read, assigned, lookup?.key ?? null, expression),
      location: offsets.locationFromByteOffset(startOffset, length),
    }
  })
}
