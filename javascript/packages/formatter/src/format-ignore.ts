import { HTMLCloseTagNode, RAW_TEXT_ELEMENTS, RCDATA_ELEMENTS, Visitor, isERBCommentNode, isERBNode, isERBStrictLocalsNode, isHTMLOpenTagNode, isNode, isPureWhitespaceNode, stringIndexFromByteOffset } from "@herb-tools/core"

import { IdentityPrinter } from "@herb-tools/printer"

import type { Node, ERBNode, HTMLElementNode, Token } from "@herb-tools/core"

const HERB_FORMATTER_PREFIX = "herb:formatter"
const HERB_FORMATTER_IGNORE_PREFIX = `${HERB_FORMATTER_PREFIX} ignore`
export const IGNORE_CONTENT_DIRECTIVE = `${HERB_FORMATTER_IGNORE_PREFIX}:content`

/**
 * Check if an ERB content node is a herb:formatter ignore comment
 */
export function isHerbFormatterIgnoreComment(node: Node): boolean {
  if (!isERBNode(node)) return false
  if (!isERBCommentNode(node)) return false

  const content = node.content?.value || ""

  return content.trim() === HERB_FORMATTER_IGNORE_PREFIX
}

/**
 * Check if the document contains a herb:formatter ignore directive anywhere.
 */
export function hasFormatterIgnoreDirective(node: Node): boolean {
  const detector = new FormatterIgnoreDetector()
  detector.visit(node)
  return detector.hasIgnoreDirective
}

/**
* Visitor that detects if the AST contains a herb:formatter ignore directive.
*/
class FormatterIgnoreDetector extends Visitor {
  public hasIgnoreDirective = false

  visitERBNode(node: ERBNode): void {
    if (isHerbFormatterIgnoreComment(node)) {
      this.hasIgnoreDirective = true
    }
  }
}

function isIgnoreContentComment(node: Node): boolean {
  return isERBCommentNode(node) && node.content?.value.trim() === IGNORE_CONTENT_DIRECTIVE
}

function startsWithIgnoreContentComment(body: Node[]): boolean {
  for (const child of body) {
    if (isIgnoreContentComment(child)) return true
    if (!isPureWhitespaceNode(child) && !isERBCommentNode(child) && !isERBStrictLocalsNode(child)) return false
  }

  return false
}

/**
 * Find where the last HTML open tag before `position` starts, skipping attribute values, HTML comments, ERB tags
 * and the contents of raw text elements.
 */
export function findLastOpenTagStart(line: string, position: number): number {
  let start = -1
  let tagName = ""
  let insideTag = false
  let insideComment = false
  let quote: string | null = null

  for (let index = 0; index < position; index++) {
    if (line.startsWith("<%", index)) {
      const end = line.indexOf("%>", index)

      if (end < 0) return -1

      index = end + 1
      continue
    }

    if (insideComment) {
      if (line.startsWith("-->", index)) insideComment = false
      continue
    }

    if (!insideTag && line.startsWith("<!--", index)) {
      insideComment = true
      continue
    }

    const character = line[index]

    if (quote) {
      if (character === quote) quote = null
    } else if (insideTag) {
      if (character === `"` || character === "'") quote = character
      if (character === ">") {
        insideTag = false

        if (RAW_TEXT_ELEMENTS.has(tagName) || RCDATA_ELEMENTS.has(tagName)) {
          const closingTag = new RegExp(`</${tagName}`, "ig")
          closingTag.lastIndex = index + 1
          const close = closingTag.exec(line)?.index ?? -1

          if (close < 0 || close >= position) return -1

          index = close
        }
      }
    } else if (character === "<" && /[a-z]/i.test(line[index + 1] ?? "")) {
      start = index
      tagName = (/^[a-z][^\s/>]*/i.exec(line.slice(index + 1))?.[0] ?? "").toLowerCase()
      insideTag = true
    }
  }

  return insideTag ? -1 : start
}

export function hasMultilinePreservedBody(element: HTMLElementNode): boolean {
  const tags = getPreservedBodyTags(element)

  return tags !== null && tags.open.location.end.line < tags.close.location.start.line
}

export function getPreservedBodyTags(element: HTMLElementNode): { open: Token, close: Token } | null {
  if (!isHTMLOpenTagNode(element.open_tag) || !isNode(element.close_tag, HTMLCloseTagNode)) return null

  const open = element.open_tag.tag_closing
  const close = element.close_tag.tag_opening

  if (!open?.range || !close?.range) return null
  if (open.range.from >= open.range.to || close.range.from >= close.range.to || open.range.to >= close.range.from) return null

  if (!startsWithIgnoreContentComment(element.body)) return null

  return { open, close }
}

/**
 * List the elements with a `herb:formatter ignore:content` directive in document order.
 */
export function findPreservedBodyElements(node: Node): HTMLElementNode[] {
  const elements: HTMLElementNode[] = []

  class PreservedBodyElementVisitor extends Visitor {
    visitHTMLElementNode(element: HTMLElementNode): void {
      if (getPreservedBodyTags(element)) {
        elements.push(element)
      } else {
        super.visitHTMLElementNode(element)
      }
    }
  }

  new PreservedBodyElementVisitor().visit(node)

  return elements
}

/**
 * The text between the open and close tag of an element with a `herb:formatter ignore:content` directive.
 */
export function preservedBodySource(element: HTMLElementNode, source: string): string | null {
  const tags = getPreservedBodyTags(element)

  if (!tags) return null

  return source.slice(stringIndexFromByteOffset(source, tags.open.range.to), stringIndexFromByteOffset(source, tags.close.range.from))
}

/**
 * Read the body of every element with a `herb:formatter ignore:content` directive from `source`.
 */
export function readPreservedBodies(node: Node, source: string): Map<HTMLElementNode, string> {
  return new Map(findPreservedBodyElements(node).map(element => [element, preservedBodySource(element, source) ?? ""]))
}

function withoutWhitespace(text: string): string {
  return text.replace(/\s+/g, "")
}

/**
 * Give each marked element of a rewritten tree the body it had before rewriting. An element the rewriter kept
 * gets its own body. An element the rewriter replaced gets the unclaimed body with the same text apart from
 * whitespace, because a tree parsed without `track_whitespace` prints whitespace differently.
 * Returns null when an element has no such body.
 */
export function matchPreservedBodies(node: Node, bodies: Map<HTMLElementNode, string>): Map<HTMLElementNode, string> | null {
  const elements = findPreservedBodyElements(node)
  const unclaimed = new Map(bodies)
  const matched = new Map<HTMLElementNode, string>()

  for (const element of elements) {
    const body = unclaimed.get(element)

    if (body === undefined) continue

    matched.set(element, body)
    unclaimed.delete(element)
  }

  for (const element of elements) {
    if (matched.has(element)) continue

    const text = withoutWhitespace(element.body.map(child => IdentityPrinter.print(child)).join(""))
    const original = [...unclaimed.keys()].find(candidate => withoutWhitespace(unclaimed.get(candidate)!) === text)

    if (!original) return null

    matched.set(element, unclaimed.get(original)!)
    unclaimed.delete(original)
  }

  return matched
}

export interface PreservedElementSpan {
  start: number
  bodyStart: number
  bodyEnd: number
  end: number
}

/**
 * List the elements with a `herb:formatter ignore:content` directive as string indexes into `source`.
 */
export function findPreservedElements(node: Node, source: string): PreservedElementSpan[] {
  const spans: PreservedElementSpan[] = []
  const indexOf = (byteOffset: number) => stringIndexFromByteOffset(source, byteOffset)

  class PreservedElementVisitor extends Visitor {
    visitHTMLElementNode(element: HTMLElementNode): void {
      const tags = getPreservedBodyTags(element)
      const start = isHTMLOpenTagNode(element.open_tag) ? element.open_tag.tag_opening?.range : null
      const end = isNode(element.close_tag, HTMLCloseTagNode) ? element.close_tag.tag_closing?.range : null

      if (!tags || !start || !end) {
        super.visitHTMLElementNode(element)
        return
      }

      spans.push({
        start: indexOf(start.from),
        bodyStart: indexOf(tags.open.range.to),
        bodyEnd: indexOf(tags.close.range.from),
        end: indexOf(end.to),
      })
    }
  }

  new PreservedElementVisitor().visit(node)

  return spans
}

export function restorePreservedBodyLines(node: Node, source: string, withTabs: string): string {
  const originalLines = source.split("\n")
  const lines = withTabs.split("\n")

  class PreservedBodyVisitor extends Visitor {
    visitHTMLElementNode(element: HTMLElementNode): void {
      const tags = getPreservedBodyTags(element)

      if (!tags) {
        super.visitHTMLElementNode(element)
        return
      }

      // A line after the opening tag starts in the body, even on the closing-tag line.
      for (let index = tags.open.location.end.line; index < tags.close.location.start.line; index++) {
        lines[index] = originalLines[index]
      }
    }
  }

  new PreservedBodyVisitor().visit(node)

  return lines.join("\n")
}
