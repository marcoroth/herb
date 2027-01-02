import { isPrismNodeType } from "@herb-tools/core"

import type { PrismNode } from "@herb-tools/core"

export interface RenderPartialExpression {
  node: PrismNode
  explicit: boolean
}

export function renderPartialExpression(node: PrismNode): RenderPartialExpression | null {
  const call = renderCall(node)

  if (!call) return null

  const args = call.arguments_?.arguments_ ?? []
  const [first] = args

  if (!first) return null

  if (isPrismNodeType(first, "StringNode") || isPrismNodeType(first, "InterpolatedStringNode")) {
    return { node: first, explicit: false }
  }

  const named = namedArgument(args, "partial")

  if (named) return { node: named, explicit: true }

  if (isPrismNodeType(first, "KeywordHashNode")) return null

  return { node: first, explicit: false }
}

export function renderArgument(node: PrismNode | null, name: string): PrismNode | null {
  const call = renderCall(node)

  if (!call) return null

  return namedArgument(call.arguments_?.arguments_ ?? [], name)
}

function renderCall(node: PrismNode | null) {
  const hasModifier = isPrismNodeType(node, "IfNode") || isPrismNodeType(node, "UnlessNode")
  const call = hasModifier ? node.statements?.body[0] : node

  return isPrismNodeType(call, "CallNode") ? call : null
}

function namedArgument(args: PrismNode[], name: string): PrismNode | null {
  for (const argument of args) {
    if (!isPrismNodeType(argument, "KeywordHashNode")) continue

    for (const element of argument.elements ?? []) {
      if (!isPrismNodeType(element, "AssocNode")) continue
      if (!isPrismNodeType(element.key, "SymbolNode")) continue
      if (element.key.unescaped?.value !== name) continue

      return element.value
    }
  }

  return null
}
