import { Visitor } from "./visitor.js"
import { getAttribute, getDecodedStaticAttributeValue, getStaticAttributeValue, getTagLocalName, hasAttribute, hasAttributeValue, hasStaticAttributeValue } from "./ast-utils.js"
import { isERBOpenTagNode } from "./node-type-guards.js"

import type { HTMLAttributeInfo } from "./html-attributes.js"
import type { ERBOpenTagNode, HTMLAttributeNode, HTMLElementNode, HTMLOpenTagNode, Node } from "./nodes.js"

type Suggestion = (value: string, content: Node[]) => string | null

const DIMENSION = /^(\d+(?:\.\d+)?)(px|%)?$/
const PIXELS = /^(\d+)(?:px)?$/
const COLOR = /^(?:#(?:[0-9a-f]{3}|[0-9a-f]{6})|aqua|black|blue|fuchsia|gray|green|lime|maroon|navy|olive|orange|purple|red|silver|teal|white|yellow)$/
const QUOTABLE = /^[^\s"`]+$/
const RUBY_ESCAPED = /\\|#[{$@]/

const TEXT_ALIGNMENTS = ["left", "right", "center", "justify"]
const VERTICAL_ALIGNMENTS = ["top", "middle", "bottom", "baseline"]
const HEADER_SCOPES = ["row", "col", "rowgroup", "colgroup"]

const TEXT_BLOCKS = ["h1", "h2", "h3", "h4", "h5", "h6", "p"]
const ROWS_AND_CELLS = ["tbody", "td", "tfoot", "th", "thead", "tr"]
const REPLACED_ELEMENTS = ["embed", "iframe", "img", "input[type=image]", "object"]

const TABLE_MARGINS = new Map([
  ["center", "margin-inline: auto"],
  ["right", "margin-left: auto"],
])

const IMAGE_ALIGNMENTS = new Map([
  ["top", "top"],
  ["bottom", "bottom"],
  ["baseline", "baseline"],
  ["texttop", "text-top"],
  ["absmiddle", "middle"],
  ["abscenter", "middle"],
])

const RENAMED_ATTRIBUTES = new Map([
  ["mozallowfullscreen", "allowfullscreen"],
  ["webkitallowfullscreen", "allowfullscreen"],
  ["xlink:href", "href"],
])

/**
 * The name of the attribute that replaces a deprecated attribute and takes the same value, or null if
 * there is none.
 */
export function getRenamedAttribute(tagName: string, attributeName: string): string | null {
  const name = attributeName.toLowerCase()
  if (name === "name") return tagName.toLowerCase() === "a" ? "id" : null

  return RENAMED_ATTRIBUTES.get(name) ?? null
}

function css(declaration: string): string {
  return `Set \`${declaration}\` with CSS instead.`
}

function keyword(property: string, keywords: string[]): (value: string) => string | null {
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
  if (["left", "right"].includes(value)) return css(`float: ${value}`)
  if (["center", "middle"].includes(value)) return "Use `vertical-align: middle` with CSS for the closest match instead."

  const alignment = IMAGE_ALIGNMENTS.get(value)

  return alignment ? css(`vertical-align: ${alignment}`) : null
}

/**
 * Finds a table that is aligned by the element around it. An element with its own `align` attribute
 * takes over for its content.
 */
class AlignedTableFinder extends Visitor {
  found = false

  visitHTMLElementNode(node: HTMLElementNode): void {
    if (this.found || hasAttribute(node, "align")) return

    if (getTagLocalName(node) === "table") {
      this.found = true
    } else {
      super.visitHTMLElementNode(node)
    }
  }
}

function containsAlignedTable(content: Node[]): boolean {
  const finder = new AlignedTableFinder()
  finder.visitAll(content)

  return finder.found
}

/**
 * The `align` attribute of these elements also aligns the tables in them, which `text-align` doesn't.
 */
function alignContent(value: string, content: Node[]): string | null {
  const alignment = value === "middle" ? "center" : value
  if (!TEXT_ALIGNMENTS.includes(alignment)) return null

  const suggestion = css(`text-align: ${alignment}`)
  const margin = TABLE_MARGINS.get(alignment)

  return margin && containsAlignedTable(content) ? `${suggestion} Also set \`${margin}\` on the nested table.` : suggestion
}

function pageMargin(property: string): Suggestion {
  return value => {
    const margin = pixels(value)

    return margin === null ? null : `Set \`${property}: ${margin}\` on the \`<body>\` of the page with CSS instead.`
  }
}

function preserveSpace(value: string): string | null {
  if (value === "default") return "Remove it, or set `white-space: normal` with CSS if an element around it preserves whitespace."

  return value === "preserve" ? "Remove it, or set `white-space: pre` with CSS if the text depends on its whitespace." : null
}

function forElements(tagNames: string[], attributeName: string, suggestion: Suggestion): [string, Suggestion][] {
  return tagNames.map(tagName => [`${tagName}[${attributeName}]`, suggestion])
}

const SUGGESTIONS = new Map<string, Suggestion>([
  ["bgcolor", color("background-color")],
  ["bordercolor", color("border-color")],
  ["body[text]", color("color")],
  ["br[clear]", value => ["all", "both"].includes(value) ? css("clear: both") : keyword("clear", ["left", "right"])(value)],
  ["caption[align]", keyword("caption-side", ["top", "bottom"])],
  ["iframe[frameborder]", value => ["0", "no"].includes(value) ? css("border: 0") : null],
  ["hr[align]", value => {
    if (value === "center") return "Remove it, an `<hr>` is centered by default."

    return ["left", "right"].includes(value) ? css(`margin-${value}: 0`) : null
  }],
  ["iframe[marginheight]", pageMargin("margin-block")],
  ["iframe[marginwidth]", pageMargin("margin-inline")],
  ["iframe[scrolling]", value => {
    if (["auto", "yes"].includes(value)) return "Remove it, an `<iframe>` scrolls by default."
    if (!["no", "noscroll", "off"].includes(value)) return null

    return "Set `overflow: hidden` with CSS in the embedded page instead, or remove it if the content fits."
  }],
  ["img[border]", value => {
    const width = pixels(value)
    if (width === null) return null

    return width === "0" ? "Remove it, images have no border by default." : css(`border: ${width} solid`)
  }],
  ["legend[align]", keyword("justify-self", ["left", "center", "right"])],
  ["table[align]", value => value === "center" ? css("margin-inline: auto") : keyword("float", ["left", "right"])(value)],
  ["table[border]", value => {
    const width = pixels(value)
    if (width === null) return null

    return width === "0" ? "Remove it, tables have no border by default." : "Set the CSS `border` property on the table and its cells instead."
  }],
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
  ["xml:space", preserveSpace],
  ...forElements(TEXT_BLOCKS, "align", keyword("text-align", TEXT_ALIGNMENTS)),
  ...forElements(["div", ...ROWS_AND_CELLS], "align", alignContent),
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

/**
 * The value of an attribute if it can be used as an `id`, which can't be empty or contain whitespace.
 */
export function getAttributeValueAsId(attribute: HTMLAttributeNode): string | null {
  const value = getDecodedStaticAttributeValue(attribute)

  return value && !/\s/.test(value) ? value : null
}

function suggestId(openTag: HTMLOpenTagNode | ERBOpenTagNode, attribute: HTMLAttributeNode, value: string | null): string | null {
  const idValue = getAttributeValueAsId(attribute)
  if (value === null || idValue === null || !isQuotable(openTag, value)) return null

  const id = getAttribute(openTag, "id")
  if (!id) return `Use \`${attributeText(openTag, "id", value)}\` instead.`

  return getDecodedStaticAttributeValue(id) === idValue ? "Remove it, the `id` attribute already has the same value." : null
}

function suggestReplacement(openTag: HTMLOpenTagNode | ERBOpenTagNode, tagName: string, attribute: HTMLAttributeInfo, node: HTMLAttributeNode, content: Node[]): string | null {
  const value = getStaticAttributeValue(node)
  const renamed = getRenamedAttribute(tagName, attribute.name)

  if (renamed === "id") return suggestId(openTag, node, value)
  if (renamed) return suggestRename(openTag, tagName, renamed, value)
  if (value === null) return null

  const suggestion = SUGGESTIONS.get(`${suggestionKey(openTag, tagName.toLowerCase())}[${attribute.name}]`) ?? SUGGESTIONS.get(attribute.name)

  return suggestion?.(value.toLowerCase(), content) ?? null
}

/**
 * The advice for replacing a deprecated attribute in an open tag. It's specific to the value the
 * attribute has there, unless the value is dynamic or unknown. The content of the element is used for
 * advice about the elements in it.
 */
export function getAttributeReplacement(openTag: HTMLOpenTagNode | ERBOpenTagNode, attribute: HTMLAttributeInfo, node: HTMLAttributeNode, content: Node[] = []): string | null {
  if (!attribute.isDeprecated) return null

  const tagName = openTag.tag_name?.value
  if (!tagName) return attribute.replacement

  return suggestReplacement(openTag, tagName, attribute, node, content) ?? attribute.replacement
}
