import { HTML_BOOLEAN_ATTRIBUTES, isPrismNodeType, getHelperEntries, getHelpersForTag } from "@herb-tools/core"
import type { PrismNode } from "@herb-tools/core"

const ACTION_VIEW_HELPER_NAMES = new Set(
  getHelperEntries()
    .filter(helper => helper.output === "html" && helper.visibility === "public" && helper.name !== "tag")
    .flatMap(helper => [helper.name, ...helper.aliases])
)

export function helperNamesForTags(...tagNames: string[]): ReadonlySet<string> {
  return new Set(
    tagNames
      .flatMap(tagName => getHelpersForTag(tagName))
      .filter(helper => helper.visibility === "public")
      .flatMap(helper => [helper.name, ...helper.aliases])
  )
}

export function isTagBuilderCall(prismNode: PrismNode): boolean {
  if (!isPrismNodeType(prismNode, "CallNode")) return false
  if (!isPrismNodeType(prismNode.receiver, "CallNode")) return false

  return prismNode.receiver.name === "tag" && !prismNode.receiver.receiver
}

export function isActionViewHelperCall(prismNode: PrismNode): { helperName: string } | null {
  if (!isPrismNodeType(prismNode, "CallNode")) return null

  if (isTagBuilderCall(prismNode)) {
    return { helperName: "tag" }
  }

  if (!prismNode.receiver && ACTION_VIEW_HELPER_NAMES.has(prismNode.name)) {
    return { helperName: prismNode.name }
  }

  return null
}

/**
 * Checks if a Prism node represents a `tag.attributes(...)` call.
 */
export function isTagAttributesCall(prismNode: PrismNode): boolean {
  if (!isPrismNodeType(prismNode, "CallNode")) return false
  if (prismNode.name !== "attributes") return false
  if (!isPrismNodeType(prismNode.receiver, "CallNode")) return false

  return prismNode.receiver.name === "tag"
}

/**
 * Checks if a Prism node wraps a `tag.attributes(...)` call in a conditional or logical expression.
 * Matches patterns like:
 * - `tag.attributes(...) if condition`
 * - `tag.attributes(...) unless condition`
 * - `condition ? tag.attributes(...) : tag.attributes(...)`
 * - `condition && tag.attributes(...)`
 * - `condition || tag.attributes(...)`
 */
export function isConditionalTagAttributesCall(prismNode: PrismNode): boolean {
  if (isPrismNodeType(prismNode, "IfNode") || isPrismNodeType(prismNode, "UnlessNode")) {
    const body = prismNode.statements?.body

    if (!Array.isArray(body) || body.length !== 1) return false

    return isTagAttributesCall(body[0])
  }

  if (isPrismNodeType(prismNode, "AndNode") || isPrismNodeType(prismNode, "OrNode")) {
    return isTagAttributesCall(prismNode.right)
  }

  return false
}

/**
 * Attributes Action View renders as `name="name"` that HTML doesn't define as boolean attributes.
 */
const ACTION_VIEW_ONLY_BOOLEAN_ATTRIBUTES = new Set([
  "allowpaymentrequest",
  "defaultchecked",
  "defaultmuted",
  "defaultselected",
  "enabled",
  "indeterminate",
  "pauseonexit",
  "visible",
])

const NESTED_ATTRIBUTE_PREFIXES = new Set(["aria", "data"])
const SAFE_ATTRIBUTE_NAME = /^[A-Za-z_][A-Za-z0-9_.:-]*$/

type StaticValue = string | boolean | null

export interface StaticTagAttribute {
  name: string
  value: string | null
}

function staticStringValue(prismNode: PrismNode): string | undefined {
  if (!isPrismNodeType(prismNode, "StringNode") && !isPrismNodeType(prismNode, "SymbolNode")) return undefined
  if (!prismNode.unescaped?.validEncoding) return undefined

  return prismNode.unescaped.value
}

function staticScalarValue(prismNode: PrismNode): StaticValue | undefined {
  if (isPrismNodeType(prismNode, "TrueNode")) return true
  if (isPrismNodeType(prismNode, "FalseNode")) return false
  if (isPrismNodeType(prismNode, "NilNode")) return null
  if (isPrismNodeType(prismNode, "IntegerNode")) return String(prismNode.value)

  return staticStringValue(prismNode)
}

function staticTokenListValue(prismNode: PrismNode): string | undefined {
  if (!isPrismNodeType(prismNode, "ArrayNode")) return undefined
  if (prismNode.elements.length === 0) return undefined

  const tokens = prismNode.elements.map(staticStringValue)
  if (tokens.some((token: string | undefined) => !token?.trim())) return undefined

  return tokens.join(" ")
}

function staticHashEntries(prismNode: PrismNode): { key: string, value: PrismNode }[] | null {
  if (!isPrismNodeType(prismNode, "HashNode") && !isPrismNodeType(prismNode, "KeywordHashNode")) return null

  const entries: { key: string, value: PrismNode }[] = []

  for (const element of prismNode.elements) {
    if (!isPrismNodeType(element, "AssocNode")) return null

    const key = staticStringValue(element.key)
    if (!key || !SAFE_ATTRIBUTE_NAME.test(key)) return null

    entries.push({ key, value: element.value })
  }

  return entries
}

function staticNestedAttributes(prefix: string, prismNode: PrismNode): StaticTagAttribute[] | null {
  const entries = staticHashEntries(prismNode)
  if (!entries) return null

  const attributes: StaticTagAttribute[] = []

  for (const { key, value: valueNode } of entries) {
    const value = staticScalarValue(valueNode)

    if (value === undefined) return null
    if (value === null) continue

    attributes.push({ name: `${prefix}-${key.replace(/_/g, "-")}`, value: String(value) })
  }

  return attributes
}

function staticAttributes(name: string, prismNode: PrismNode): StaticTagAttribute[] | null {
  if (ACTION_VIEW_ONLY_BOOLEAN_ATTRIBUTES.has(name)) return null

  if (NESTED_ATTRIBUTE_PREFIXES.has(name) && isPrismNodeType(prismNode, "HashNode")) {
    return staticNestedAttributes(name, prismNode)
  }

  const value = isPrismNodeType(prismNode, "ArrayNode") ? staticTokenListValue(prismNode) : staticScalarValue(prismNode)

  if (value === undefined) return null
  if (value === null) return []
  if (HTML_BOOLEAN_ATTRIBUTES.has(name)) return value === false ? [] : [{ name, value: null }]

  return [{ name, value: String(value) }]
}

/**
 * Resolves the attributes a `tag.attributes(...)` call renders when all of its keys and values are
 * literals. Boolean attributes have a `null` value, and attributes Action View omits are left out.
 *
 * Returns `null` when any part of the call is dynamic, or when its output can't be determined.
 */
export function getStaticTagAttributes(prismNode: PrismNode): StaticTagAttribute[] | null {
  if (!isTagBuilderCall(prismNode) || !isTagAttributesCall(prismNode)) return null
  if (prismNode.block || prismNode.receiver.arguments_) return null

  const callArguments = prismNode.arguments_?.arguments_ ?? []
  if (callArguments.length !== 1) return null

  const entries = staticHashEntries(callArguments[0])
  if (!entries) return null

  const attributes: StaticTagAttribute[] = []

  for (const { key, value } of entries) {
    const resolved = staticAttributes(key, value)
    if (!resolved) return null

    attributes.push(...resolved)
  }

  const names = new Set(attributes.map(attribute => attribute.name))
  if (names.size !== attributes.length) return null

  return attributes
}
