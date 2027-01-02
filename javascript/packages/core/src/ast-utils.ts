import {
  Node,
  LiteralNode,
  ERBNode,
  ERBContentNode,
  ERBIfNode,
  ERBUnlessNode,
  ERBBlockNode,
  ERBIterationBlockNode,
  ERBCaseNode,
  ERBCaseMatchNode,
  ERBWhileNode,
  ERBForNode,
  ERBBeginNode,
  ERBOpenTagNode,
  HTMLElementNode,
  HTMLOpenTagNode,
  HTMLConditionalOpenTagNode,
  HTMLCloseTagNode,
  HTMLAttributeNode,
  HTMLAttributeNameNode,
  HTMLAttributeValueNode,
  HTMLCommentNode,
  WhitespaceNode
} from "./nodes.js"

import { decodeCharacterReferences } from "./html-character-references.js"

import {
  isAnyOf,
  isLiteralNode,
  isERBNode,
  isERBCommentNode,
  isERBContentNode,
  isHTMLCommentNode,
  isHTMLElementNode,
  isHTMLOpenTagNode,
  isHTMLVirtualCloseTagNode,
  isERBOpenTagNode,
  isCDATANode,
  isHTMLTextNode,
  isWhitespaceNode,
  isHTMLAttributeNameNode,
  isHTMLAttributeValueNode,
  isRubyLiteralNode,
  areAllOfType,
  filterLiteralNodes,
  filterHTMLTextNodes,
  filterHTMLAttributeNodes
} from "./node-type-guards.js"

import { Location } from "./location.js"
import { Token } from "./token.js"

import type { Position, SerializedPosition } from "./position.js"

/**
 * Any node that can hold HTML attributes: an element, its open tag, or the
 * `ERBOpenTagNode` that ActionView tag helpers are parsed into.
 */
export type AttributeContainerNode = HTMLElementNode | HTMLOpenTagNode | HTMLConditionalOpenTagNode | ERBOpenTagNode

export type ERBOutputNode = ERBNode & {
  tag_opening: {
    value: "<%=" | "<%=="
  }
}

export type ERBEscapedNode = ERBNode & {
  tag_opening: {
    value: "<%%" | "<%%="
  }
}

/**
 * Checks if a node is an ERB output node (generates content: <%= %> or <%== %>)
 */
export function isERBOutputNode(node: Node): node is ERBOutputNode {
  if (!isERBNode(node)) return false
  if (!node.tag_opening?.value) return false

  return ["<%=", "<%=="].includes(node.tag_opening?.value)
}

/**
 * Checks if a node is an escaped ERB node (`<%%` or `<%%=`).
 */
export function isERBEscapedNode(node: Node): node is ERBEscapedNode {
  if (!isERBNode(node)) return false
  if (!node.tag_opening?.value) return false

  return ["<%%", "<%%="].includes(node.tag_opening.value)
}

/**
 * Checks if a node is an ERB tag whose Ruby is a single-line comment, like
 * `<% # a note %>`. The parser keeps those as an `ERBContentNode`, since the
 * opening is not `<%#`.
 *
 * A tag that only starts with a comment and then runs code is not one of
 * these, which is why the content has to be a single line.
 */
export function isInlineRubyCommentNode(node: Node): boolean {
  if (!isERBContentNode(node)) return false
  if (node.tag_opening?.value === "<%#") return false

  const content = node.content?.value || ""

  return content.trimStart().startsWith("#") && !content.includes("\n")
}


/**
 * Checks if a node is a non-output ERB node (control flow: <% %>)
 */
export function isERBControlFlowNode(node: Node): node is ERBContentNode {
  return isAnyOf(node, ERBIfNode, ERBUnlessNode, ERBBlockNode, ERBIterationBlockNode, ERBCaseNode, ERBCaseMatchNode, ERBWhileNode, ERBForNode, ERBBeginNode)
}

/**
 * Checks if an array of nodes contains any ERB content nodes
 */
export function hasERBContent(nodes: Node[]): boolean {
  return nodes.some(isERBContentNode)
}

/**
 * Checks if an array of nodes contains any ERB output nodes (dynamic content)
 */
export function hasERBOutput(nodes: Node[]): boolean {
  return nodes.some(isERBOutputNode)
}

/**
 * Checks if a node outputs a dynamic value
 *
 * Covers both ERB output (`<%= %>`) and the Ruby expressions that Action View
 * helper attribute values are made of, where `id: "#{user.name}-pending"`
 * becomes a `RubyLiteralNode` next to a `LiteralNode` instead of an ERB node.
 */
export function isDynamicOutputNode(node: Node): boolean {
  return isERBOutputNode(node) || isRubyLiteralNode(node)
}

/**
 * Checks if an array of nodes contains any dynamic output nodes
 */
export function hasDynamicOutput(nodes: Node[]): boolean {
  return nodes.some(isDynamicOutputNode)
}


/**
 * Extracts a static string from an array of literal nodes
 * Returns null if any node is not a literal node
 */
export function getStaticStringFromNodes(nodes: Node[]): string | null {
  if (!areAllOfType(nodes, LiteralNode)) {
    return null
  }

  return nodes.map(node => node.content).join("")
}

/**
 * Extracts static content from nodes, including mixed literal/ERB content
 * Returns the concatenated literal content, or null if no literal nodes exist
 */
export function getStaticContentFromNodes(nodes: Node[]): string | null {
  const literalNodes = filterLiteralNodes(nodes)

  if (literalNodes.length === 0) {
    return null
  }

  return literalNodes.map(node => node.content).join("")
}

/**
 * Checks if nodes contain any literal content (for static validation)
 */
export function hasStaticContent(nodes: Node[]): boolean {
  return nodes.some(isLiteralNode)
}

/**
 * Checks if nodes are effectively static (only literals and non-output ERB)
 * Non-output ERB like <% if %> doesn't affect static validation
 */
export function isEffectivelyStatic(nodes: Node[]): boolean {
  return !hasERBOutput(nodes)
}

/**
 * Gets static-validatable content from nodes (ignores control ERB, includes literals)
 */
export function getValidatableStaticContent(nodes: Node[]): string | null {
  if (hasDynamicOutput(nodes)) {
    return null
  }

  return filterLiteralNodes(nodes).map(node => node.content).join("")
}

/**
 * Gets static text content from element body nodes (includes both LiteralNode and HTMLTextNode)
 * Returns concatenated text content for validation, or null if contains output ERB
 */
export function getStaticBodyText(nodes: Node[]): string | null {
  if (hasERBOutput(nodes)) {
    return null
  }

  const textNodes = [...filterLiteralNodes(nodes), ...filterHTMLTextNodes(nodes)]

  return textNodes.map(node => node.content).join("")
}

/**
 * Extracts a combined string from nodes, including ERB content
 * For ERB nodes, includes the full tag syntax (e.g., "<%= foo %>")
 * This is useful for debugging or displaying the full attribute name
 */
export function getCombinedStringFromNodes(nodes: Node[]): string {
  return nodes.map(node => {
    if (isLiteralNode(node)) {
      return node.content
    } else if (isERBContentNode(node)) {
      const opening = node.tag_opening?.value || ""
      const content = node.content?.value || ""
      const closing = node.tag_closing?.value || ""

      return `${opening}${content}${closing}`
    } else {
      // For other node types, return a placeholder or empty string
      return `[${node.type}]`
    }
  }).join("")
}

/**
 * Checks if an HTML attribute name node has a static (literal-only) name
 */
export function hasStaticAttributeName(attributeNameNode: HTMLAttributeNameNode): boolean {
  if (!attributeNameNode.children) {
    return false
  }

  return areAllOfType(attributeNameNode.children, LiteralNode)
}

/**
 * Checks if an HTML attribute name node has dynamic content (contains ERB)
 */
export function hasDynamicAttributeNameNode(attributeNameNode: HTMLAttributeNameNode): boolean {
  if (!attributeNameNode.children) {
    return false
  }

  return hasERBContent(attributeNameNode.children)
}

/**
 * Gets the static string value of an HTML attribute name node
 * Returns null if the attribute name contains dynamic content (ERB)
 */
export function getStaticAttributeName(attributeNameNode: HTMLAttributeNameNode): string | null {
  if (!attributeNameNode.children) {
    return null
  }

  return getStaticStringFromNodes(attributeNameNode.children)
}

/**
 * Gets the combined string representation of an HTML attribute name node
 * This includes both static and dynamic content, useful for debugging
 */
export function getCombinedAttributeName(attributeNameNode: HTMLAttributeNameNode): string {
  if (!attributeNameNode.children) {
    return ""
  }

  return getCombinedStringFromNodes(attributeNameNode.children)
}

/**
 * Gets the tag name of an HTML element, open tag, or close tag node.
 * Returns null if the node is null/undefined.
 */
export function getTagName(node: HTMLElementNode | HTMLOpenTagNode | HTMLCloseTagNode): string
export function getTagName(node: HTMLElementNode | HTMLOpenTagNode | HTMLCloseTagNode | null | undefined): string | null
export function getTagName(node: HTMLElementNode | HTMLOpenTagNode | HTMLCloseTagNode | null | undefined): string | null {
  if (!node) return null

  return node.tag_name?.value ?? null
}

/**
 * Gets the lowercased tag name of an HTML element, open tag, or close tag node.
 * Similar to `Element.localName` in the DOM API.
 * Returns null if the node is null/undefined.
 */
export function getTagLocalName(node: HTMLElementNode | HTMLOpenTagNode | HTMLCloseTagNode): string
export function getTagLocalName(node: HTMLElementNode | HTMLOpenTagNode | HTMLCloseTagNode | null | undefined): string | null
export function getTagLocalName(node: HTMLElementNode | HTMLOpenTagNode | HTMLCloseTagNode | null | undefined): string | null {
  return getTagName(node)?.toLowerCase() ?? null
}

/**
 * Check if a node is a comment (HTML comment or ERB comment)
 */
export function isCommentNode(node: Node): boolean {
  return isHTMLCommentNode(node) || isERBCommentNode(node) || isInlineRubyCommentNode(node)
}

/**
 * Gets the open tag node from an HTMLElementNode, handling both regular and conditional open tags.
 * For conditional open tags, returns null.
 * If given an HTMLOpenTagNode directly, returns it as-is.
 */
export function getOpenTag(node: AttributeContainerNode | null | undefined): HTMLOpenTagNode | null {
  if (!node) return null
  if (isHTMLOpenTagNode(node)) return node
  if (isHTMLElementNode(node) && isHTMLOpenTagNode(node.open_tag)) return node.open_tag

  return null
}

/**
 * Gets the children array from an element's open tag, regardless of whether
 * it's an HTMLOpenTagNode or ERBOpenTagNode (used by action view helpers).
 */
function getOpenTagChildren(node: AttributeContainerNode | null | undefined): Node[] {
  if (!node) return []
  if (isHTMLOpenTagNode(node)) return node.children
  if (isERBOpenTagNode(node)) return node.children

  if (isHTMLElementNode(node) && node.open_tag) {
    if (isHTMLOpenTagNode(node.open_tag)) return node.open_tag.children
    if (isERBOpenTagNode(node.open_tag)) return node.open_tag.children
  }

  return []
}

/**
 * Gets attributes from an HTMLElementNode or HTMLOpenTagNode
 */
export function getAttributes(node: AttributeContainerNode | null | undefined): HTMLAttributeNode[] {
  return filterHTMLAttributeNodes(getOpenTagChildren(node))
}

/**
 * Gets the attribute name from an HTMLAttributeNode (lowercased)
 * Returns null if the attribute name contains dynamic content (ERB)
 */
export function getAttributeName(attributeNode: HTMLAttributeNode, lowercase = true): string | null {
  if (!isHTMLAttributeNameNode(attributeNode.name)) return null

  const staticName = getStaticAttributeName(attributeNode.name)

  if (!lowercase) return staticName

  return staticName ? staticName.toLowerCase() : null
}

/**
 * Checks if an attribute value contains only static content (no ERB).
 * Accepts an HTMLAttributeNode directly, or an element/open tag + attribute name.
 * Returns false for null/undefined input.
 */
export function hasStaticAttributeValue(attributeNode: HTMLAttributeNode | null | undefined): boolean
export function hasStaticAttributeValue(node: AttributeContainerNode | null | undefined, attributeName: string): boolean
export function hasStaticAttributeValue(nodeOrAttribute: HTMLAttributeNode | AttributeContainerNode | null | undefined, attributeName?: string): boolean {
  const attributeNode = attributeName
    ? getAttribute(nodeOrAttribute as AttributeContainerNode, attributeName)
    : nodeOrAttribute as HTMLAttributeNode | null | undefined

  if (!attributeNode?.value?.children) return false

  return attributeNode.value.children.every(isLiteralNode)
}

/**
 * Gets the static string value of an attribute (returns null if it contains ERB).
 * Accepts an HTMLAttributeNode directly, or an element/open tag + attribute name.
 * Returns null for null/undefined input.
 */
export function getStaticAttributeValue(attributeNode: HTMLAttributeNode | null | undefined): string | null
export function getStaticAttributeValue(node: AttributeContainerNode | null | undefined, attributeName: string): string | null
export function getStaticAttributeValue(nodeOrAttribute: HTMLAttributeNode | AttributeContainerNode | null | undefined, attributeName?: string): string | null {
  const attributeNode = attributeName
    ? getAttribute(nodeOrAttribute as AttributeContainerNode, attributeName)
    : nodeOrAttribute as HTMLAttributeNode | null | undefined

  if (!attributeNode) return null
  if (!hasStaticAttributeValue(attributeNode)) return null

  const valueNode = attributeNode.value
  if (!valueNode) return null

  return filterLiteralNodes(valueNode.children).map(child => child.content).join("") || ""
}

/**
 * Attributes whose values are space-separated token lists.
 */
export const TOKEN_LIST_ATTRIBUTES = new Set([
  "class", "data-controller", "data-action",
])

/**
 * Splits a space-separated attribute value into individual tokens.
 * Accepts a string, or an element/open tag + attribute name to look up.
 * Returns an empty array for null/undefined/empty input.
 */
export function getTokenList(value: string | null | undefined): string[]
export function getTokenList(node: AttributeContainerNode | null | undefined, attributeName: string): string[]
export function getTokenList(valueOrNode: string | AttributeContainerNode | null | undefined, attributeName?: string): string[] {
  const value = attributeName
    ? getStaticAttributeValue(valueOrNode as AttributeContainerNode, attributeName)
    : valueOrNode as string | null | undefined

  if (!value) return []

  return value.trim().split(/\s+/).filter(token => token.length > 0)
}

/**
 * Finds an attribute by name in a list of attribute nodes
 */
export function findAttributeByName(attributes: Node[], attributeName: string): HTMLAttributeNode | null {
  for (const attribute of filterHTMLAttributeNodes(attributes)) {
    const name = getAttributeName(attribute)

    if (name === attributeName.toLowerCase()) {
      return attribute
    }
  }

  return null
}

/**
 * Gets a specific attribute from an HTMLElementNode or HTMLOpenTagNode by name
 */
export function getAttribute(node: AttributeContainerNode | null | undefined, attributeName: string): HTMLAttributeNode | null {
  const attributes = getAttributes(node)

  return findAttributeByName(attributes, attributeName)
}

/**
 * Checks if an element or open tag has a specific attribute
 */
export function hasAttribute(node: AttributeContainerNode | null | undefined, attributeName: string): boolean {
  if (!node) return false

  return getAttribute(node, attributeName) !== null
}

/**
 * Checks if an attribute has a dynamic (ERB-containing) name.
 */
export function hasDynamicAttributeName(attributeNode: HTMLAttributeNode): boolean {
  if (!isHTMLAttributeNameNode(attributeNode.name)) return false

  return hasDynamicAttributeNameNode(attributeNode.name)
}

/**
 * Gets the combined string representation of an attribute name (including ERB syntax).
 * Accepts an HTMLAttributeNode (wraps the core HTMLAttributeNameNode-level check).
 */
export function getCombinedAttributeNameString(attributeNode: HTMLAttributeNode): string {
  if (!isHTMLAttributeNameNode(attributeNode.name)) return ""

  return getCombinedAttributeName(attributeNode.name)
}

/**
 * Checks if an attribute value contains dynamic content (ERB)
 */
export function hasDynamicAttributeValue(attributeNode: HTMLAttributeNode): boolean {
  if (!attributeNode.value?.children) return false

  return attributeNode.value.children.some(isERBContentNode)
}

/**
 * Gets the value nodes array from an attribute for dynamic inspection
 */
export function getAttributeValueNodes(attributeNode: HTMLAttributeNode): Node[] {
  return attributeNode.value?.children || []
}

/**
 * Checks if an attribute value contains any static content (for validation purposes)
 */
export function hasStaticAttributeValueContent(attributeNode: HTMLAttributeNode): boolean {
  return hasStaticContent(getAttributeValueNodes(attributeNode))
}

/**
 * Decodes the character references in a static attribute value the way a browser does.
 * Values written through Action View tag helpers, including `tag.attributes`, are Ruby strings,
 * so they are returned as written. Their separator is `:` or `=>`, or a synthetic `=` positioned
 * at the start of the attribute. Values read from a rendered page are already decoded, and their
 * `=` is positioned the same way or has no location.
 */
export function decodeAttributeValue(value: string, attribute: HTMLAttributeNode): string {
  const { equals } = attribute

  if (equals?.value.trim() !== "=") return value
  if (!equals.location || isPositionEqual(equals.location.start, attribute.location.start)) return value

  return decodeCharacterReferences(value)
}

/**
 * Gets the static value of an attribute the way a browser reads it, with its character references decoded.
 * Returns null if the attribute has no value or contains ERB.
 */
export function getDecodedStaticAttributeValue(attribute: HTMLAttributeNode): string | null {
  const value = getStaticAttributeValue(attribute)

  return value === null ? null : decodeAttributeValue(value, attribute)
}

/**
 * Gets the static content of an attribute value (all literal parts combined).
 * Unlike getStaticAttributeValue, this extracts only the static portions from mixed content.
 * Returns the concatenated literal content, or null if no literal nodes exist.
 */
export function getStaticAttributeValueContent(attributeNode: HTMLAttributeNode): string | null {
  return getStaticContentFromNodes(getAttributeValueNodes(attributeNode))
}

/**
 * Gets the combined attribute value including both static text and ERB tag syntax.
 * For ERB nodes, includes the full tag syntax (e.g., "<%= foo %>").
 * Returns null if the attribute has no value.
 */
export function getAttributeValue(attributeNode: HTMLAttributeNode): string | null {
  const valueNode = attributeNode.value
  if (!valueNode) return null

  if (valueNode.type !== "AST_HTML_ATTRIBUTE_VALUE_NODE" || !valueNode.children?.length) {
    return null
  }

  let result = ""

  for (const child of valueNode.children) {
    if (isERBContentNode(child)) {
      if (child.content) {
        result += `${child.tag_opening?.value}${child.content.value}${child.tag_closing?.value}`
      }
    } else if (isLiteralNode(child)) {
      result += child.content
    }
  }

  return result
}

/**
 * Checks if an attribute has a value node
 */
export function hasAttributeValue(attributeNode: HTMLAttributeNode): boolean {
  return isHTMLAttributeValueNode(attributeNode.value)
}

/**
 * Gets the quote type used for an attribute value
 */
export function getAttributeValueQuoteType(node: HTMLAttributeNode | HTMLAttributeValueNode): "single" | "double" | "none" | null {
  const valueNode = isHTMLAttributeValueNode(node) ? node : node.value
  if (!valueNode) return null

  if (valueNode.quoted && valueNode.open_quote) {
    return valueNode.open_quote.value === '"' ? "double" : "single"
  }

  return "none"
}

/**
 * Checks if an attribute value is quoted
 */
export function isAttributeValueQuoted(attributeNode: HTMLAttributeNode): boolean {
  if (!isHTMLAttributeValueNode(attributeNode.value)) return false

  return !!attributeNode.value.quoted
}

/**
 * Iterates over all attributes of an element or open tag node
 */
export function forEachAttribute(node: AttributeContainerNode, callback: (attributeNode: HTMLAttributeNode) => void): void {
  for (const attribute of getAttributes(node)) {
    callback(attribute)
  }
}

// --- Class Name Grouping Utilities ---

/**
 * Checks if a node is a whitespace-only literal or text node (no visible content)
 */
export function isPureWhitespaceNode(node: Node): boolean {
  if (isWhitespaceNode(node)) return true
  if (isLiteralNode(node)) return !node.content.trim()
  if (isHTMLTextNode(node)) return !(node.content ?? "").trim()

  return false
}

/**
 * Splits literal nodes at whitespace boundaries into separate nodes.
 * Non-literal nodes are passed through unchanged.
 *
 * For example, a literal `"bg-blue-500 text-white"` becomes two literals:
 * `"bg-blue-500"` and `" "` and `"text-white"`.
 */
export function splitLiteralsAtWhitespace(nodes: Node[]): Node[] {
  const result: Node[] = []

  for (const node of nodes) {
    if (isLiteralNode(node)) {
      const parts = node.content.match(/(\S+|\s+)/g) || []

      for (const part of parts) {
        result.push(LiteralNode.build({ content: part, location: node.location }))
      }
    } else {
      result.push(node)
    }
  }

  return result
}

/**
 * Groups split nodes into "class groups" where each group represents a single
 * class name (possibly spanning multiple nodes when ERB is interpolated).
 *
 * For example, `text-<%= color %>-500 bg-blue-500` produces two groups:
 *   - [`text-`, ERB, `-500`] (interpolated class)
 *   - [`bg-blue-500`] (static class)
 *
 * The key heuristic: a hyphen at a node boundary means the nodes are part of
 * the same class name (e.g., `bg-` + ERB + `-500`), while whitespace means
 * a new class name starts.
 */
export function groupNodesByClass(nodes: Node[]): Node[][] {
  if (nodes.length === 0) return []

  const groups: Node[][] = []
  let currentGroup: Node[] = []

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]
    const previousNode = i > 0 ? nodes[i - 1] : null

    let startNewGroup = false

    if (currentGroup.length === 0) {
      startNewGroup = false
    } else if (isLiteralNode(node)) {
      if (/^\s/.test(node.content)) {
        startNewGroup = true
      } else if (/^-/.test(node.content)) {
        startNewGroup = false
      } else if (previousNode && !isLiteralNode(previousNode)) {
        startNewGroup = true
      } else if (currentGroup.every(member => isPureWhitespaceNode(member))) {
        startNewGroup = true
      }
    } else {
      if (previousNode && isLiteralNode(previousNode)) {
        if (/\s$/.test(previousNode.content)) {
          startNewGroup = true
        } else if (/-$/.test(previousNode.content)) {
          startNewGroup = false
        } else {
          startNewGroup = true
        }
      } else if (previousNode && !isLiteralNode(previousNode)) {
        startNewGroup = false
      }
    }

    if (startNewGroup && currentGroup.length > 0) {
      groups.push(currentGroup)
      currentGroup = []
    }

    currentGroup.push(node)
  }

  if (currentGroup.length > 0) {
    groups.push(currentGroup)
  }

  return groups
}

// --- Position Utilities ---

/**
 * Compares two positions to determine if the first comes before the second
 * Returns true if pos1 comes before pos2 in source order
 * @param inclusive - If true, returns true when positions are equal
 */
function isPositionBefore(position1: Position, position2: Position, inclusive = false): boolean {
  if (position1.line < position2.line) return true
  if (position1.line > position2.line) return false

  return inclusive ? position1.column <= position2.column : position1.column < position2.column
}

/**
 * Compares two positions to determine if they are equal
 * Returns true if pos1 and pos2 are at the same location
 */
export function isPositionEqual(position1: SerializedPosition, position2: SerializedPosition): boolean {
  return position1.line === position2.line && position1.column === position2.column
}

/**
 * Compares two positions to determine if the first comes after the second
 * Returns true if pos1 comes after pos2 in source order
 * @param inclusive - If true, returns true when positions are equal
 */
export function isPositionAfter(position1: Position, position2: Position, inclusive = false): boolean {
  if (position1.line > position2.line) return true
  if (position1.line < position2.line) return false

  return inclusive ? position1.column >= position2.column : position1.column > position2.column
}

/**
 * Gets nodes that appear before the specified location in source order
 * Uses line and column positions to determine ordering
 */
export function getNodesBeforeLocation<T extends Node>(nodes: T[], location: Location): T[] {
  return nodes.filter(node =>
    node.location && isPositionBefore(node.location.end, location.start)
  )
}

/**
 * Gets nodes that appear after the specified location in source order
 * Uses line and column positions to determine ordering
 */
export function getNodesAfterLocation<T extends Node>(nodes: T[], location: Location): T[] {
  return nodes.filter(node =>
    node.location && isPositionAfter(node.location.start, location.end)
  )
}

/**
 * Splits nodes into before and after the specified location
 * Returns an object with `before` and `after` arrays
 */
export function splitNodesAroundLocation<T extends Node>(nodes: T[], location: Location): { before: T[], after: T[] } {
  return {
    before: getNodesBeforeLocation(nodes, location),
    after: getNodesAfterLocation(nodes, location)
  }
}

/**
 * Splits nodes at a specific position
 * Returns nodes that end before the position and nodes that start after the position
 * More precise than splitNodesAroundLocation as it uses a single position point
 * Uses the same defaults as the individual functions: before=exclusive, after=inclusive
 */
export function splitNodesAroundPosition<T extends Node>(nodes: T[], position: Position): { before: T[], after: T[] } {
  return {
    before: getNodesBeforePosition(nodes, position), // uses default: inclusive = false
    after: getNodesAfterPosition(nodes, position)    // uses default: inclusive = true
  }
}

/**
 * Gets nodes that end before the specified position
 * @param inclusive - If true, includes nodes that end exactly at the position (default: false, matching half-open interval semantics)
 */
export function getNodesBeforePosition<T extends Node>(nodes: T[], position: Position, inclusive = false): T[] {
  return nodes.filter(node =>
    node.location && isPositionBefore(node.location.end, position, inclusive)
  )
}

/**
 * Gets nodes that start after the specified position
 * @param inclusive - If true, includes nodes that start exactly at the position (default: true, matching typical boundary behavior)
 */
export function getNodesAfterPosition<T extends Node>(nodes: T[], position: Position, inclusive = true): T[] {
  return nodes.filter(node =>
    node.location && isPositionAfter(node.location.start, position, inclusive)
  )
}

/**
 * Checks if two attributes are structurally equivalent (same name and value),
 * ignoring positional data like location and range.
 */
export function isEquivalentAttribute(first: HTMLAttributeNode, second: HTMLAttributeNode): boolean {
  const firstName = getAttributeName(first)
  const secondName = getAttributeName(second)

  if (firstName !== secondName) return false

  if (firstName && TOKEN_LIST_ATTRIBUTES.has(firstName)) {
    const firstTokens = getTokenList(getAttributeValue(first))
    const secondTokens = getTokenList(getAttributeValue(second))

    if (firstTokens.length !== secondTokens.length) return false

    const sortedFirst = [...firstTokens].sort()
    const sortedSecond = [...secondTokens].sort()

    return sortedFirst.every((token, index) => token === sortedSecond[index])
  }

  return getAttributeValue(first) === getAttributeValue(second)
}

/**
 * Checks if two open tags are structurally equivalent (same tag name and attributes),
 * ignoring positional data like location and range.
 */
export function isEquivalentOpenTag(first: HTMLOpenTagNode, second: HTMLOpenTagNode): boolean {
  if (first.tag_name?.value !== second.tag_name?.value) return false

  const firstAttributes = getAttributes(first)
  const secondAttributes = getAttributes(second)

  if (firstAttributes.length !== secondAttributes.length) return false

  return firstAttributes.every((attribute) =>
    secondAttributes.some((other) => isEquivalentAttribute(attribute, other))
  )
}

/**
 * Checks if two elements have structurally equivalent open tags (same tag name and attributes),
 * ignoring positional data like location and range. Does not compare body or close tag.
 */
export function isEquivalentElement(first: HTMLElementNode, second: HTMLElementNode): boolean {
  if (!isHTMLOpenTagNode(first.open_tag) || !isHTMLOpenTagNode(second.open_tag)) return false

  return isEquivalentOpenTag(first.open_tag, second.open_tag)
}

/**
 * Checks if the body of an Action View helper element comes from the call itself, like
 * `<%= tag.div "hello" %>`, and not from the template source, like `<%= tag.div do %>hello<% end %>`.
 */
export function hasHelperCallBody(element: HTMLElementNode): boolean {
  if (!isERBOpenTagNode(element.open_tag)) return false
  if (isHTMLVirtualCloseTagNode(element.close_tag)) return true
  if (!element.is_void) return false

  const openTagStart = element.open_tag.location?.start
  const bodyStart = element.body[0]?.location?.start

  return !!openTagStart && !!bodyStart && isPositionEqual(openTagStart, bodyStart)
}

/**
 * Returns the body of an element as it is written in the template. For an Action View helper element
 * this leaves out a body that comes from the call itself, and the CDATA section the parser wraps
 * around the block of a `javascript_tag` call.
 */
export function getSourceBody(element: HTMLElementNode): Node[] {
  if (!isERBOpenTagNode(element.open_tag)) return element.body
  if (hasHelperCallBody(element)) return []

  const openTagStart = element.open_tag.location?.start

  return element.body.flatMap(child => {
    const childStart = child.location?.start

    if (!isCDATANode(child) || !openTagStart || !childStart) return [child]

    return isPositionEqual(openTagStart, childStart) ? child.children : [child]
  })
}

// --- AST Mutation Utilities ---

const CHILD_ARRAY_PROPS = ["children", "body", "statements", "conditions"]

function isSearchableNode(value: any): value is Node {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) && 'type' in value
}

/**
 * Finds the array containing a target node in the AST, along with its index.
 * Traverses child arrays and any node-valued property (e.g., `subsequent`, `else_clause`,
 * `open_tag`, an attribute's `value`).
 *
 * Useful for autofix operations that need to splice nodes in/out of their parent array.
 *
 * @param root - The root node to search from
 * @param target - The node to find
 * @returns The containing array and the target's index, or null if not found
 */
export function findParentArray(root: Node, target: Node): { array: Node[], index: number } | null {
  const search = (node: Node): { array: Node[], index: number } | null => {
    const record = node as Record<string, any>

    for (const prop of CHILD_ARRAY_PROPS) {
      const array = record[prop]

      if (Array.isArray(array)) {
        const index = array.indexOf(target)

        if (index !== -1) {
          return { array, index }
        }
      }
    }

    for (const prop of CHILD_ARRAY_PROPS) {
      const array = record[prop]

      if (Array.isArray(array)) {
        for (const child of array) {
          if (isSearchableNode(child)) {
            const result = search(child)

            if (result) {
              return result
            }
          }
        }
      }
    }

    for (const value of Object.values(record)) {
      if (isSearchableNode(value)) {
        const result = search(value)

        if (result) {
          return result
        }
      }
    }

    return null
  }

  return search(root)
}

/**
 * Removes a node from an array, also removing an adjacent preceding
 * whitespace-only literal if present.
 */
export function removeNodeFromArray(array: Node[], node: Node): void {
  const index = array.indexOf(node)
  if (index === -1) return

  if (index > 0 && isPureWhitespaceNode(array[index - 1])) {
    array.splice(index - 1, 2)
  } else {
    array.splice(index, 1)
  }
}

/**
 * Replaces an element in an array with its body (children), effectively unwrapping it.
 */
export function replaceNodeWithBody(array: Node[], element: HTMLElementNode): void {
  const index = array.indexOf(element)
  if (index === -1) return

  array.splice(index, 1, ...element.body)
}

/**
 * Creates a synthetic LiteralNode with the given content and zero location.
 * Useful for inserting whitespace or newlines during AST mutations.
 */
export function createLiteral(content: string): LiteralNode {
  return LiteralNode.build({ content })
}

export function createWhitespaceNode(): WhitespaceNode {
  return WhitespaceNode.build({ value: Token.from("TOKEN_WHITESPACE", " ") })
}

export function createERBOutputNode(expression: string, tagOpening = "<%=", tagClosing = "%>"): ERBContentNode {
  return ERBContentNode.build({
    tag_opening: Token.from("TOKEN_ERB_START", tagOpening),
    content: Token.from("TOKEN_ERB_CONTENT", expression),
    tag_closing: Token.from("TOKEN_ERB_END", tagClosing),
    valid: true,
  })
}

export function createERBSilentNode(expression: string, tagOpening = "<%", tagClosing = "%>"): ERBContentNode {
  return ERBContentNode.build({
    tag_opening: Token.from("TOKEN_ERB_START", tagOpening),
    content: Token.from("TOKEN_ERB_CONTENT", expression),
    tag_closing: Token.from("TOKEN_ERB_END", tagClosing),
    valid: true,
  })
}

/**
 * A control-flow node continues into the next node when its ERB tag holds more than one
 * control-flow role, such as `<% case x when y %>` or `<% else ... end %>`. The parser splits
 * that tag so each node owns the Ruby it introduces, which leaves every node but the last
 * without a `%>` and every node but the first without a `<%`.
 *
 * Both predicates assume a parse that carries no errors, since an unterminated ERB tag is also
 * missing its `%>`.
 */
export function continuesIntoNextNode(node: Node): boolean {
  if (!isERBNode(node)) return false

  return node.tag_closing === null && node.content !== null
}

export function continuesFromPreviousNode(node: Node): boolean {
  if (!isERBNode(node)) return false

  return node.tag_opening === null && node.content !== null
}
