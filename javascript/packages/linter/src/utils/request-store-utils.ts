import { SourceOffsets, isPrismNodeType, substringFromByteOffset } from "@herb-tools/core"
import { LOOKUP_METHODS, RUBY_OBJECT_METHODS, requestStateLookupFor, requestStateReadsOf } from "./request-state-utils.js"
import { localVariableName } from "./strict-locals-utils.js"

import type { Location, ParseResult, PrismNode } from "@herb-tools/core"
import type { LintContext } from "../types.js"
import type { RequestStateRead } from "./request-state-utils.js"

const INDEX_WRITE_NODES = ["IndexOrWriteNode", "IndexAndWriteNode", "IndexOperatorWriteNode", "IndexTargetNode"] as const
const RECEIVER_RETURNING_METHODS = new Set(["itself", "tap"])
const VALUE_WRITE_METHODS = new Set([
  "<<", "append", "capitalize!", "clear", "collect!", "compact!", "concat", "deep_merge!", "delete",
  "delete_at", "delete_if", "downcase!", "except!", "fill", "filter!", "flatten!", "gsub!", "insert",
  "keep_if", "map!", "merge!", "pop", "prepend", "push", "reject!", "replace", "reverse!",
  "rotate!", "select!", "shift", "shuffle!", "slice!", "sort!", "sort_by!", "squish!", "store",
  "strip!", "sub!", "transform_keys!", "transform_values!", "uniq!", "unshift", "upcase!", "update",
])

export interface RequestStore {
  name: string
  readMethods: ReadonlySet<string>
  writeMethods: ReadonlySet<string>
  accessors?: ReadonlySet<string>
  keepsValueChanges?: boolean
}

export interface RequestStoreOffense {
  message: string
  location: Location
}

function isIndexWrite(call: PrismNode | null): boolean {
  if (!call) return false

  return call.name === "[]=" || INDEX_WRITE_NODES.some(type => isPrismNodeType(call, type))
}

function changesStore(calls: PrismNode[], store: RequestStore): boolean {
  const storeCalls = calls.filter(call => !RECEIVER_RETURNING_METHODS.has(call.name))

  for (const [index, call] of storeCalls.entries()) {
    const writeMethods = index === 0 ? store.writeMethods : VALUE_WRITE_METHODS

    if (index > 0 && !store.keepsValueChanges) return false
    if (isIndexWrite(call) || writeMethods.has(call.name)) return true
    if (!LOOKUP_METHODS.has(call.name) && call.name !== "options") return false
  }

  return false
}

function storeCallsOf(chain: PrismNode[], store: RequestStore): PrismNode[] {
  const index = chain.findIndex(call => !store.accessors?.has(call.name))

  return index === -1 ? [] : chain.slice(index)
}

function describesStore(reads: RequestStateRead[], store: RequestStore): boolean {
  return reads.every(({ chain }) => {
    const call = storeCallsOf(chain, store)[0]

    if (!call?.name || !/^[a-z_]/i.test(call.name)) return true

    return store.readMethods.has(call.name) || store.writeMethods.has(call.name) || RUBY_OBJECT_METHODS.has(call.name)
  })
}

function endOffsetOf(location: { startOffset: number, length: number }): number {
  return location.startOffset + location.length
}

function writeMessage(store: RequestStore, expression: string): string {
  return `Avoid changing \`${expression}\` in partials. Change it in the controller instead, since rendering a partial should not change \`${store.name}\` for the requests that follow.`
}

function readMessage(store: RequestStore, key: string | null, defaultedLocal: string | null, expression: string): string {
  const reason = `since \`${store.name}\` is empty when the partial is rendered from a job or a broadcast`

  if (defaultedLocal) {
    return `Avoid defaulting \`${defaultedLocal}\` to \`${expression}\` in partials. Make \`${defaultedLocal}\` a required local and pass it from the caller, ${reason}.`
  }

  const local = localVariableName(key)
  const advice = local ? `Pass \`${local}\` in as a local instead` : "Pass the values the partial needs in as locals"

  return `Avoid reading \`${expression}\` in partials. ${advice}, ${reason}.`
}

export function requestStoreOffensesIn(result: ParseResult, store: RequestStore, context?: Partial<LintContext>): RequestStoreOffense[] {
  const source = result.value.source

  if (!source) return []

  const offsets = new SourceOffsets(source)
  const reads = requestStateReadsOf(result, store.name, offsets, context)

  if (!describesStore(reads, store)) return []

  return reads.map(({ node, chain, defaultedLocal, baseOffset }) => {
    const calls = storeCallsOf(chain, store)
    const call = calls[0] ?? null
    const lookup = requestStateLookupFor(call)
    const indexWrite = isIndexWrite(call)
    const write = changesStore(calls, store)

    let endOffset = endOffsetOf(node.location)

    if (lookup) endOffset = endOffsetOf(lookup.node.location)
    if (indexWrite && call?.closingLoc) endOffset = endOffsetOf(call.closingLoc)

    const startOffset = baseOffset + node.location.startOffset
    const length = endOffset - node.location.startOffset
    const expression = substringFromByteOffset(source, startOffset, length)

    return {
      message: write ? writeMessage(store, expression) : readMessage(store, lookup?.key ?? null, defaultedLocal, expression),
      location: offsets.locationFromByteOffset(startOffset, length),
    }
  })
}
