import { isPrismNodeType } from "@herb-tools/core"

import { renderArgument, renderPartialExpression } from "./render-expression"
import { withoutTemplateExtension } from "./partial-resolution"

import type { PrismNode } from "@herb-tools/core"

export const WILDCARD = "*"
const WRAPPING_PARTIALS = ["layout", "spacer_template"]
const COMPONENT_CONSTRUCTORS = new Set(["new", "with_collection"])

/**
 * The names of the partials a `render` call could render without being recorded
 * as their caller. Parts that are only known at runtime become a `*`, so
 * `render "posts/#{type}"` gives `posts/*` and `render partial_name` gives `*`.
 */
export function possibleRenderTargets(call: PrismNode | null, isPartialKnown: boolean): string[] {
  if (!isPrismNodeType(call, "CallNode")) return [WILDCARD]

  const expression = renderPartialExpression(call)
  const partial = expression && !isPartialKnown ? [targetFor(expression.node)] : []

  if (expression && !expression.explicit) return partial
  if (!expression && hasSplattedOptions(call)) return [WILDCARD]

  return [...partial, ...wrappingTargets(call)]
}

/**
 * The partials that `layout:` and `spacer_template:` render. Only for calls with
 * explicit options, since `render "posts/card", layout: true` passes a local.
 */
function wrappingTargets(call: PrismNode): string[] {
  return WRAPPING_PARTIALS
    .map(name => renderArgument(call, name))
    .filter(argument => argument && !isPrismNodeType(argument, "FalseNode") && !isPrismNodeType(argument, "NilNode"))
    .map(targetFor)
}

function targetFor(node: PrismNode): string {
  if (isPrismNodeType(node, "StringNode")) return node.unescaped?.value ?? WILDCARD

  if (isPrismNodeType(node, "InterpolatedStringNode")) {
    return node.parts.map(part => isPrismNodeType(part, "StringNode") ? part.unescaped?.value ?? WILDCARD : WILDCARD).join("")
  }

  return instantiatedTarget(node) ?? WILDCARD
}

/**
 * `render CardComponent.new` renders a component and `render Post.new` renders
 * `posts/_post`. Both are named after the class.
 */
function instantiatedTarget(node: PrismNode): string | null {
  if (!isPrismNodeType(node, "CallNode") || !COMPONENT_CONSTRUCTORS.has(node.name)) return null

  const receiver = node.receiver
  if (!isPrismNodeType(receiver, "ConstantReadNode") && !isPrismNodeType(receiver, "ConstantPathNode")) return null
  if (!receiver.name) return null

  return `${WILDCARD}/${underscore(receiver.name)}`
}

function underscore(constant: string): string {
  return constant.replace(/(?<=[A-Z])(?=[A-Z][a-z])|(?<=[a-z\d])(?=[A-Z])/g, "_").toLowerCase()
}

function hasSplattedOptions(call: PrismNode): boolean {
  const args: PrismNode[] = call.arguments_?.arguments_ ?? []

  return args.some(argument => isPrismNodeType(argument, "KeywordHashNode") && argument.elements.some(element => isPrismNodeType(element, "AssocSplatNode")))
}

/**
 * Anchors a target in the view roots. Action View looks up a name without a `/`
 * in the directories of the current controller, which could be any directory.
 * The same goes for every name when the view root isn't known (`.`).
 */
export function pathsForTarget(target: string, viewRoots: string[]): string[] {
  const name = withoutTemplateExtension(target).replace(/^\//, "")

  return viewRoots.flatMap(root => {
    const prefix = root === "." ? "" : `${root}/`
    const isAnchored = name === WILDCARD || (name.includes("/") && root !== ".")

    return isAnchored ? [`${prefix}${name}`] : [`${prefix}${name}`, `${prefix}${WILDCARD}/${name}`]
  })
}

/**
 * Whether a path from `pathsForTarget()`, split at its wildcards, matches a name.
 */
export function matchesTarget([prefix, ...rest]: string[], name: string): boolean {
  const suffix = rest.pop()

  if (suffix === undefined) return name === prefix
  if (!name.startsWith(prefix)) return false

  let position = prefix.length

  for (const part of rest) {
    const index = name.indexOf(part, position)
    if (index === -1) return false

    position = index + part.length
  }

  return name.length - suffix.length >= position && name.endsWith(suffix)
}
