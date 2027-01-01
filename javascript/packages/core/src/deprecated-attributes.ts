import { getAttribute, getStaticAttributeValue, hasAttributeValue, hasStaticAttributeValue } from "./ast-utils.js"
import { isERBOpenTagNode } from "./node-type-guards.js"

import type { HTMLAttributeInfo } from "./html-attributes.js"
import type { ERBOpenTagNode, HTMLAttributeNode, HTMLOpenTagNode } from "./nodes.js"

type Suggestion = (value: string) => string | null

const DIMENSION = /^(\d+(?:\.\d+)?)(px|%)?$/
const PIXELS = /^(\d+)(?:px)?$/
const COLOR = /^(?:#(?:[0-9a-f]{3}|[0-9a-f]{6})|aqua|black|blue|fuchsia|gray|green|lime|maroon|navy|olive|orange|purple|red|silver|teal|white|yellow)$/
const QUOTABLE = /^[^\s"`]+$/
const RUBY_ESCAPED = /\\|#[{$@]/

const TEXT_ALIGNMENTS = ["left", "right", "center", "justify"]
const VERTICAL_ALIGNMENTS = ["top", "middle", "bottom", "baseline"]
const HEADER_SCOPES = ["row", "col", "rowgroup", "colgroup"]

const TEXT_CONTAINERS = ["div", "h1", "h2", "h3", "h4", "h5", "h6", "p", "tbody", "td", "tfoot", "th", "thead", "tr"]
const ROWS_AND_CELLS = ["tbody", "td", "tfoot", "th", "thead", "tr"]
const REPLACED_ELEMENTS = ["embed", "iframe", "img", "input[type=image]", "object"]

const RENAMED_ATTRIBUTES: Record<string, string> = {
  "mozallowfullscreen": "allowfullscreen",
  "webkitallowfullscreen": "allowfullscreen",
  "xlink:href": "href",
}

function css(declaration: string): string {
  return `Set \`${declaration}\` with CSS instead.`
}

function keyword(property: string, keywords: string[]): Suggestion {
  return value => keywords.includes(value) ? css(`${property}: ${value}`) : null
}

function dimension(property: string): Suggestion {
  return value => {
    const [, number, unit] = value.trim().match(DIMENSION) ?? []

    return number && Number(number) > 0 ? css(`${property}: ${number}${unit ?? "px"}`) : null
  }
}

function pixels(value: string): string | null {
  const [, number] = value.trim().match(PIXELS) ?? []
  if (number === undefined) return null

  return Number(number) === 0 ? "0" : `${Number(number)}px`
}

function color(property: string): Suggestion {
  return value => COLOR.test(value.trim()) ? css(`${property}: ${value.trim()}`) : null
}

function floatOrAlign(value: string): string | null {
  return keyword("float", ["left", "right"])(value) ?? keyword("vertical-align", ["top", "bottom"])(value)
}

function forElements(tagNames: string[], attributeName: string, suggestion: Suggestion): [string, Suggestion][] {
  return tagNames.map(tagName => [`${tagName}[${attributeName}]`, suggestion])
}

const SUGGESTIONS = new Map<string, Suggestion>([
  ["bgcolor", color("background-color")],
  ["bordercolor", color("border-color")],
  ["body[text]", color("color")],
  ["br[clear]", value => value === "all" ? css("clear: both") : keyword("clear", ["left", "right"])(value)],
  ["caption[align]", keyword("caption-side", ["top", "bottom"])],
  ["iframe[frameborder]", value => ["0", "no"].includes(value) ? css("border: 0") : null],
  ["img[border]", value => {
    const width = pixels(value)
    if (width === null) return null

    return width === "0" ? "Remove it, images have no border by default." : css(`border: ${width} solid`)
  }],
  ["legend[align]", keyword("justify-self", ["left", "center", "right"])],
  ["table[align]", value => value === "center" ? css("margin-inline: auto") : keyword("float", ["left", "right"])(value)],
  ["table[border]", value => pixels(value) === "0" ? "Remove it, tables have no border by default." : null],
  ["table[cellpadding]", value => {
    const padding = pixels(value)

    return padding === null ? null : `Set \`padding: ${padding}\` on the cells with CSS instead.`
  }],
  ["table[cellspacing]", value => {
    const spacing = pixels(value)

    return spacing === null ? null : css(`border-spacing: ${spacing}`)
  }],
  ["td[scope]", value => HEADER_SCOPES.includes(value) ? `Use \`<th scope="${value}">\` instead.` : null],
  ...forElements(REPLACED_ELEMENTS, "align", floatOrAlign),
  ...forElements(TEXT_CONTAINERS, "align", keyword("text-align", TEXT_ALIGNMENTS)),
  ...forElements(ROWS_AND_CELLS, "valign", keyword("vertical-align", VERTICAL_ALIGNMENTS)),
  ...forElements(["col", "hr", "table", "td", "th"], "width", dimension("width")),
  ...forElements(["table", "td", "th", "tr"], "height", dimension("height")),
])

function isQuotable(openTag: HTMLOpenTagNode | ERBOpenTagNode, value: string): boolean {
  return QUOTABLE.test(value) && !(isERBOpenTagNode(openTag) && RUBY_ESCAPED.test(value))
}

function attributeText(openTag: HTMLOpenTagNode | ERBOpenTagNode, name: string, value: string): string {
  return isERBOpenTagNode(openTag) ? `${name}: "${value}"` : `${name}="${value}"`
}

/**
 * Action View leaves out attributes with a `nil` value, so a dynamic value of a helper might not be rendered.
 */
function isAlwaysRendered(openTag: HTMLOpenTagNode | ERBOpenTagNode, attribute: HTMLAttributeNode): boolean {
  return !isERBOpenTagNode(openTag) || !hasAttributeValue(attribute) || hasStaticAttributeValue(attribute)
}

/**
 * The `align` attribute only has an effect on an `<input>` that is an image.
 */
function suggestionKey(openTag: HTMLOpenTagNode | ERBOpenTagNode, tagName: string): string {
  const isImageInput = tagName === "input" && getStaticAttributeValue(openTag, "type")?.toLowerCase() === "image"

  return isImageInput ? "input[type=image]" : tagName
}

function suggestRename(openTag: HTMLOpenTagNode | ERBOpenTagNode, tagName: string, name: string, value: string | null): string | null {
  const existing = getAttribute(openTag, name)

  if (existing) return isAlwaysRendered(openTag, existing) ? `Remove it, the \`<${tagName}>\` already has the \`${name}\` attribute.` : null
  if (name === "allowfullscreen" || value === null || !isQuotable(openTag, value)) return null

  return `Use \`${attributeText(openTag, name, value)}\` instead.`
}

function suggestId(openTag: HTMLOpenTagNode | ERBOpenTagNode, value: string | null): string | null {
  if (value === null || !isQuotable(openTag, value)) return null

  const id = getAttribute(openTag, "id")
  if (!id) return `Use \`${attributeText(openTag, "id", value)}\` instead.`

  return getStaticAttributeValue(id) === value ? "Remove it, the `id` attribute already has the same value." : null
}

function suggestReplacement(openTag: HTMLOpenTagNode | ERBOpenTagNode, tagName: string, attribute: HTMLAttributeInfo, node: HTMLAttributeNode): string | null {
  const value = getStaticAttributeValue(node)
  const renamed = RENAMED_ATTRIBUTES[attribute.name]

  if (renamed) return suggestRename(openTag, tagName, renamed, value)
  if (tagName.toLowerCase() === "a" && attribute.name === "name") return suggestId(openTag, value)
  if (value === null) return null

  const suggestion = SUGGESTIONS.get(`${suggestionKey(openTag, tagName.toLowerCase())}[${attribute.name}]`) ?? SUGGESTIONS.get(attribute.name)

  return suggestion?.(value.toLowerCase()) ?? null
}

/**
 * The advice for replacing a deprecated attribute in an open tag. It's specific to the value the
 * attribute has there, unless the value is dynamic or has no exact replacement.
 */
export function getAttributeReplacement(openTag: HTMLOpenTagNode | ERBOpenTagNode, attribute: HTMLAttributeInfo, node: HTMLAttributeNode): string | null {
  if (!attribute.isDeprecated) return null

  const tagName = openTag.tag_name?.value
  if (!tagName) return attribute.replacement

  return suggestReplacement(openTag, tagName, attribute, node) ?? attribute.replacement
}
