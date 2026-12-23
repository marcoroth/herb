import { SourceOffsets, isPrismNodeType, substringFromByteOffset } from "@herb-tools/core"
import { requestStateLookupFor, requestStateReadsOf } from "./request-state-utils.js"
import { localVariableName } from "./strict-locals-utils.js"

import type { Location, ParseResult, PrismNode } from "@herb-tools/core"
import type { LintContext } from "../types.js"
import type { RequestStateRead } from "./request-state-utils.js"

const INDEX_WRITE_NODES = ["IndexOrWriteNode", "IndexAndWriteNode", "IndexOperatorWriteNode", "IndexTargetNode"] as const
const OBJECT_METHODS = new Set(["blank?", "is_a?", "nil?", "present?", "presence", "respond_to?", "try", "try!"])

export interface RequestStore {
  name: string
  readMethods: ReadonlySet<string>
  writeMethods: ReadonlySet<string>
}

export interface RequestStoreOffense {
  message: string
  location: Location
}

function isIndexWrite(call: PrismNode | null): boolean {
  if (!call) return false

  return call.name === "[]=" || INDEX_WRITE_NODES.some(type => isPrismNodeType(call, type))
}

function describesStore(reads: RequestStateRead[], store: RequestStore): boolean {
  return reads.every(({ call }) => {
    if (!call?.name || !/^[a-z_]/i.test(call.name)) return true

    return store.readMethods.has(call.name) || store.writeMethods.has(call.name) || OBJECT_METHODS.has(call.name)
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

  return reads.map(({ node, call, defaultedLocal, baseOffset }) => {
    const lookup = requestStateLookupFor(call)
    const indexWrite = isIndexWrite(call)
    const write = indexWrite || (call !== null && store.writeMethods.has(call.name))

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
