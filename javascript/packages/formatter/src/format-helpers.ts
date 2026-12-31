import { isNode, isERBNode, isERBCommentNode, isInlineRubyCommentNode, isERBContentNode, getTagName, isAnyOf, isERBControlFlowNode, hasERBOutput, getStaticAttributeValue, getTokenList, isLiteralNode, HTML_WHITESPACE_PRESERVING_ELEMENTS, isInlineElement } from "@herb-tools/core"
import { Node, HTMLDoctypeNode, HTMLTextNode, HTMLElementNode, HTMLCommentNode, HTMLOpenTagNode, HTMLCloseTagNode, ERBIfNode, ERBCommentNode, ERBContentNode, WhitespaceNode } from "@herb-tools/core"

// --- Types ---

/**
 * Analysis result for HTMLElementNode formatting decisions
 */
export interface ElementFormattingAnalysis {
  openTagInline: boolean
  elementContentInline: boolean
  closeTagInline: boolean
}

/**
 * Content unit represents a piece of content in text flow
 * Can be atomic (inline elements, ERB) or splittable (text)
 */
export interface ContentUnit {
  content: string
  type: 'text' | 'inline' | 'erb' | 'block'
  isAtomic: boolean
  breaksFlow: boolean
}

/**
 * Content unit paired with its source AST node
 */
export interface ContentUnitWithNode {
  unit: ContentUnit
  node: Node | null
  mergedNodes?: Node[]
}

// --- Constants ---

/**
 * ASCII whitespace pattern - use instead of \s to preserve Unicode whitespace
 * characters like NBSP (U+00A0) and full-width space (U+3000)
 */
export const ASCII_WHITESPACE = /[ \t\n\r]+/g

export const NON_SQUIGGLY_HEREDOC = /<<(?!~)-?['"`]?[A-Za-z_]/

/**
 * Matches a line break, with or without a carriage return.
 */
export const LINE_BREAK = /\r?\n/

/**
 * Matches ASCII whitespace at the very start of a string.
 *
 * Deliberately not `\s`, for the reason {@link ASCII_WHITESPACE} gives.
 */
export const LEADING_ASCII_WHITESPACE = /^[ \t\n\r]+/

/**
 * Matches an ERB tag appearing anywhere inside a string.
 */
export const ERB_TAG = /<%[^%]*%>/

/**
 * Matches a line break at the very start of a string, after optional horizontal space.
 */
export const LEADING_LINE_BREAK = /^[ \t]*\r?\n/

/**
 * Matches a newline at the start of a string, after optional ASCII whitespace.
 */
export const LEADING_NEWLINE = /^[ \t\n\r]*\n/

/**
 * Matches a string that is empty or entirely ASCII whitespace.
 */
export const WHITESPACE_ONLY = /^[ \t\n\r]*$/

// TODO: we can probably expand this list with more tags/attributes
export const FORMATTABLE_ATTRIBUTES: Record<string, string[]> = {
  '*': ['class'],
  'img': ['srcset', 'sizes']
}

export const CONTENT_PRESERVING_ELEMENTS = HTML_WHITESPACE_PRESERVING_ELEMENTS

// https://tailwindcss.com/docs/white-space
export const WHITESPACE_PRESERVING_CLASSES = [
  'whitespace-pre-line',
  'whitespace-pre-wrap',
  'whitespace-pre',
  'whitespace-break-spaces',
]

// https://developer.mozilla.org/en-US/docs/Web/CSS/white-space
export const WHITESPACE_PRESERVING_STYLE_VALUES = new Set([
  'pre',
  'pre-line',
  'pre-wrap',
  'break-spaces',
])

export const SPACEABLE_CONTAINERS = new Set([
  'div', 'section', 'article', 'main', 'header', 'footer', 'aside',
  'figure', 'details', 'summary', 'dialog', 'fieldset'
])


// --- Node Utility Functions ---

/**
 * Check if a node only holds ASCII whitespace.
 *
 * Deliberately not `isPureWhitespaceNode` from `@herb-tools/core`, which also
 * matches Unicode whitespace such as NBSP (U+00A0). That is content here.
 */
export function isAsciiWhitespaceNode(node: Node): boolean {
  if (isNode(node, WhitespaceNode)) return true
  if (isLiteralNode(node) || isNode(node, HTMLTextNode)) return isAsciiWhitespaceOnly(node.content ?? "")

  return false
}

/**
 * Check if a node is non-whitespace (has meaningful content)
 */
export function isNonWhitespaceNode(node: Node): boolean {
  return !isAsciiWhitespaceNode(node)
}

/**
 * Find the previous meaningful (non-whitespace) sibling
 * Returns -1 if no meaningful sibling is found
 */
export function findPreviousMeaningfulSibling(siblings: Node[], currentIndex: number): number {
  for (let i = currentIndex - 1; i >= 0; i--) {
    if (isNonWhitespaceNode(siblings[i])) {
      return i
    }
  }

  return -1
}

/**
 * Find the index of the next non-whitespace sibling, or -1 when there is none
 */
export function findNextMeaningfulSibling(siblings: Node[], currentIndex: number): number {
  for (let i = currentIndex + 1; i < siblings.length; i++) {
    if (isNonWhitespaceNode(siblings[i])) {
      return i
    }
  }

  return -1
}

/**
 * Check if there's whitespace between two indices in children array
 */
export function hasWhitespaceBetween(children: Node[], startIndex: number, endIndex: number): boolean {
  for (let j = startIndex + 1; j < endIndex; j++) {
    if (isNode(children[j], WhitespaceNode) || isAsciiWhitespaceNode(children[j])) {
      return true
    }
  }

  return false
}

/**
 * Filter children to remove insignificant whitespace
 */
export function filterSignificantChildren(body: Node[]): Node[] {
  return body.filter((child, index) => {
    if (isNode(child, WhitespaceNode)) return false

    if (isNode(child, HTMLTextNode)) {
      if (child.content === " ") return true
      if (!isAsciiWhitespaceOnly(child.content)) return true

      return isNode(body[index - 1], HTMLTextNode) && isNode(body[index + 1], HTMLTextNode)
    }

    return true
  })
}

// --- Punctuation and Word Spacing Functions ---

/**
 * Check if a word is standalone closing punctuation
 */
export function isClosingPunctuation(word: string): boolean {
  return /^[.,;:!?)\]]+$/.test(word)
}

/**
 * Check if a line ends with opening punctuation
 */
export function lineEndsWithOpeningPunctuation(line: string): boolean {
  return /[([]$/.test(line)
}

/**
 * Check if a string is an ERB tag
 */
export function isERBTag(text: string): boolean {
  return /^<%.*?%>$/.test(text.trim())
}

/**
 * Check if a string ends with an ERB tag
 */
export function endsWithERBTag(text: string): boolean {
  const trimmed = text.trim()

  return trimmed.endsWith('%>') || /%>\S+$/.test(trimmed)
}

/**
 * Check if a string starts with an ERB tag
 */
export function startsWithERBTag(text: string): boolean {
  return text.trim().startsWith('<%')
}

/**
 * Determine if space is needed between the current line and the next word
 */
export function needsSpaceBetween(currentLine: string, word: string): boolean {
  if (isClosingPunctuation(word)) return false
  if (lineEndsWithOpeningPunctuation(currentLine)) return false
  if (currentLine.endsWith(' ')) return false
  if (word.startsWith(' ')) return false
  if (endsWithERBTag(currentLine) && startsWithERBTag(word)) return false

  return true
}

/**
 * Build a line by adding a word with appropriate spacing
 */
export function buildLineWithWord(currentLine: string, word: string): string {
  if (!currentLine) return word

  if (word === ' ') {
    return currentLine.endsWith(' ') ? currentLine : `${currentLine} `
  }

  if (isClosingPunctuation(word)) {
    return `${currentLine}${word}`
  }

  return needsSpaceBetween(currentLine, word) ? `${currentLine} ${word}` : `${currentLine}${word}`
}

/**
 * Check if a node is an inline element or ERB node
 */
export function isInlineOrERBNode(node: Node): boolean {
  return isERBNode(node) || (isNode(node, HTMLElementNode) && isInlineElement(getTagName(node)))
}

export { isInlineElement }

/**
 * Check if the current inline element is adjacent to a previous inline element (no whitespace between)
 */
export function isAdjacentToPreviousInline(siblings: Node[], index: number): boolean {
  const previousNode = siblings[index - 1]

  if (isInlineOrERBNode(previousNode)) {
    return true
  }

  if (index > 1 && isNode(previousNode, HTMLTextNode) && !startsWithWhitespace(previousNode.content)) {
    const twoBack = siblings[index - 2]

    return isInlineOrERBNode(twoBack)
  }

  return false
}

/**
 * Check if a node is a plain ERB tag: `<% %>`, `<%= %>` or `<%# %>`, as opposed
 * to a control flow node like `ERBIfNode` that owns children.
 */
export function isERBTagNode(node: Node | null | undefined): node is ERBContentNode | ERBCommentNode {
  return isERBContentNode(node) || isERBCommentNode(node)
}

/**
 * Check if a node is an ERB comment that renders as a block.
 */
export function isMultilineERBComment(node: Node): boolean {
  return isERBTagNode(node) && (isERBCommentNode(node) || isInlineRubyCommentNode(node)) && (node.content?.value ?? "").trim().includes("\n")
}

/**
 * Matches a Ruby block-comment delimiter (`=begin` / `=end`) at the start of a line.
 */
export const ERB_BLOCK_COMMENT_DELIMITER = /\n=(begin|end)\b/

/**
 * Check if an ERB tag carries a Ruby block-comment delimiter (`=begin` / `=end`).
 */
export function isERBBlockCommentDelimiter(node: Node): boolean {
  if (!isNode(node, ERBContentNode)) return false

  const content = node.content?.value ?? ""

  return ERB_BLOCK_COMMENT_DELIMITER.test(content)
}

/**
 * Matches a heredoc opener and captures the identifier that terminates it.
 */
const HEREDOC_OPENER = /<<[-~]?(?<quote>["'`]?)(?<identifier>[A-Za-z_]\w*)\k<quote>/g

/**
 * Check if ERB content ends on a heredoc terminator line.
 *
 * A heredoc opened inside an ERB tag has to close inside the same tag, so its terminator
 * is always the last line of the content. Matching the opener alone would also catch the
 * `<<` operator written without a space, so the identifier it captures has to be the last
 * line for this to report a heredoc.
 */
export function endsWithHeredocTerminator(content: string): boolean {
  const trimmed = content.trim()

  if (!trimmed.includes("\n")) return false

  const lastLine = trimmed.slice(trimmed.lastIndexOf("\n") + 1).trim()

  if (!lastLine) return false

  for (const opener of trimmed.matchAll(HEREDOC_OPENER)) {
    if (opener.groups?.identifier === lastLine) return true
  }

  return false
}

/**
 * Check if an ERB tag ends with a heredoc.
 */
export function isERBHeredoc(node: Node): boolean {
  return isERBTagNode(node) && endsWithHeredocTerminator(node.content?.value ?? "")
}

/**
 * Check if ERB content puts a Ruby comment on the first line after the opening tag.
 *
 * Line-based markers such as `# :nocov:` only work on a line of their own, so a comment
 * the author wrote below the `<%` line cannot move up onto it.
 */
export function startsWithRubyCommentLine(content: string): boolean {
  return LEADING_LINE_BREAK.test(content) && /^(#|=begin\b)/.test(content.trim())
}

/**
 * Return the lines of multi-line ERB content without the surrounding blank lines and
 * without their common indentation.
 */
export function dedentERBContentLines(content: string): string[] {
  const lines = content.replace(/\r\n/g, "\n").split("\n").map(line => line.trimEnd())

  while (lines.length > 0 && lines[0] === "") lines.shift()
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop()

  const commonIndent = lines
    .filter(line => line !== "")
    .reduce((minimum, line) => Math.min(minimum, line.match(/^[ \t]*/)![0].length), Infinity)

  return lines.map(line => line === "" ? "" : line.slice(commonIndent))
}

/**
 * Check if an ERB tag has to sit on a line of its own.
 *
 * Ruby only recognizes `=begin` / `=end` as block-comment delimiters at the start of a
 * line, a comment that already spans lines cannot be joined onto one, and a heredoc
 * terminator has to be alone on its line. All three are lost as soon as the tag is
 * inlined, appended to a preceding line, or fused into a text-flow run, so all three are
 * kept block-level.
 */
export function isOwnLineERBTag(node: Node): boolean {
  return isMultilineERBComment(node) || isERBBlockCommentDelimiter(node) || isERBHeredoc(node)
}

/**
 * Check if a node should be appended to the last line (for adjacent inline elements and punctuation)
 */
export function shouldAppendToLastLine(child: Node, siblings: Node[], index: number): boolean {
  if (index === 0) return false

  if (isNode(child, HTMLTextNode) && !startsWithWhitespace(child.content)) {
    const previousNode = siblings[index - 1]

    return isInlineOrERBNode(previousNode)
  }

  if (isNode(child, HTMLElementNode) && isInlineElement(getTagName(child))) {
    return isAdjacentToPreviousInline(siblings, index)
  }

  if (isERBTagNode(child)) {
    if (isOwnLineERBTag(child)) return false

    for (let i = index - 1; i >= 0; i--) {
      const previousSibling = siblings[i]

      if (isAsciiWhitespaceNode(previousSibling) || isNode(previousSibling, WhitespaceNode)) {
        continue
      }

      if (previousSibling.location && child.location) {
        return previousSibling.location.end.line === child.location.start.line
      }

      break
    }
  }

  return false
}

/**
 * Check if user-intentional spacing should be preserved (double newlines between elements)
 */
export function shouldPreserveUserSpacing(child: Node, siblings: Node[], index: number): boolean {
  if (!isAsciiWhitespaceNode(child)) return false

  const hasPreviousNonWhitespace = index > 0 && isNonWhitespaceNode(siblings[index - 1])
  const hasNextNonWhitespace = index < siblings.length - 1 && isNonWhitespaceNode(siblings[index + 1])
  const hasMultipleNewlines = isNode(child, HTMLTextNode) && child.content.includes('\n\n')

  return hasPreviousNonWhitespace && hasNextNonWhitespace && hasMultipleNewlines
}

/**
 * Count the blank lines represented by a run of consecutive newlines.
 * The longest newline run in the content determines the count. Two
 * newlines separate two lines with one blank line between them.
 */
export function countBlankLines(content: string): number {
  let longestRun = 0

  for (const run of content.match(/\n+/g) || []) {
    if (run.length > longestRun) longestRun = run.length
  }

  return Math.max(0, longestRun - 1)
}

/**
 * Map a user-authored blank line count to the count the formatter emits.
 * A single blank line passes through, exactly two are kept as an
 * intentional wider break, and anything larger collapses back to one.
 */
export function normalizeBlankLineCount(count: number): number {
  if (count === 2) return 2

  return count > 0 ? 1 : 0
}


/**
 * Check if children contain any text content with newlines
 */
export function hasMultilineTextContent(children: Node[]): boolean {
  for (const child of children) {
    if (isNode(child, HTMLTextNode)) {
      return child.content.includes('\n')
    }

    if (isNode(child, HTMLElementNode) && hasMultilineTextContent(child.body)) {
      return true
    }
  }

  return false
}

/**
 * Check if all nested elements in the children are inline elements
 */
export function areAllNestedElementsInline(children: Node[]): boolean {
  for (const child of children) {
    if (isNode(child, HTMLElementNode)) {
      if (!isInlineElement(getTagName(child))) {
        return false
      }

      if (!areAllNestedElementsInline(child.body)) {
        return false
      }
    } else if (isAnyOf(child, HTMLDoctypeNode, HTMLCommentNode, isERBControlFlowNode)) {
      return false
    }
  }

  return true
}

/**
 * Check if element has complex ERB control flow
 */
export function hasComplexERBControlFlow(inlineNodes: Node[]): boolean {
  return inlineNodes.some(node => {
    if (isNode(node, ERBIfNode)) {
      if (node.statements.length > 0 && node.location) {
        const startLine = node.location.start.line
        const endLine = node.location.end.line

        return startLine !== endLine
      }

      return false
    }

    return false
  })
}

/**
 * Check if children contain mixed text and inline elements (like "text<em>inline</em>text")
 * or mixed ERB output and text (like "<%= value %> text")
 * This indicates content that should be formatted inline even with structural newlines
 */
export function hasMixedTextAndInlineContent(children: Node[]): boolean {
  let hasText = false
  let hasInlineElements = false

  for (const child of children) {
    if (isNode(child, HTMLTextNode)) {
      if (!isAsciiWhitespaceOnly(child.content)) {
        hasText = true
      }
    } else if (isNode(child, HTMLElementNode)) {
      if (isInlineElement(getTagName(child))) {
        hasInlineElements = true
      }
    }
  }

  return (hasText && hasInlineElements) || (hasERBOutput(children) && hasText)
}

export function hasWhitespacePreservingStyle(element: HTMLElementNode): boolean {
  if (getTokenList(element, "class").some(klass => WHITESPACE_PRESERVING_CLASSES.some(whitespace => klass.includes(whitespace)))) return true

  const styleValue = getStaticAttributeValue(element, "style")
  if (styleValue) {
    const match = styleValue.match(/white-space\s*:\s*([^;!]+)/)

    if (match) {
      const value = match[1].trim().toLowerCase()
      if (WHITESPACE_PRESERVING_STYLE_VALUES.has(value)) return true
    }
  }

  return false
}

export function isContentPreserving(element: HTMLElementNode | HTMLOpenTagNode | HTMLCloseTagNode): boolean {
  const tagName = getTagName(element)
  if (CONTENT_PRESERVING_ELEMENTS.has(tagName)) return true

  if (isNode(element, HTMLElementNode)) {
    return hasWhitespacePreservingStyle(element)
  }

  return false
}

/**
 * Count consecutive inline elements/ERB with no whitespace between them.
 * Starts from startIndex and skips indices in processedIndices.
 */
export function countAdjacentInlineElements(children: Node[], startIndex = 0, processedIndices?: Set<number>): number {
  let count = 0
  let lastSignificantIndex = -1

  for (let i = startIndex; i < children.length; i++) {
    const child = children[i]

    if (isAsciiWhitespaceNode(child) || isNode(child, WhitespaceNode)) {
      continue
    }

    if (processedIndices?.has(i)) {
      break
    }

    const isInlineOrERB = (isNode(child, HTMLElementNode) && isInlineElement(getTagName(child))) || isERBTagNode(child)

    if (!isInlineOrERB) {
      break
    }

    if (lastSignificantIndex >= 0 && hasWhitespaceBetween(children, lastSignificantIndex, i)) {
      break
    }

    count++
    lastSignificantIndex = i
  }

  return count
}

/**
 * Check if a node represents a block-level element
 */
export function isBlockLevelNode(node: Node): boolean {
  if (!isNode(node, HTMLElementNode)) {
    return false
  }

  const tagName = getTagName(node)

  if (isInlineElement(tagName)) {
    return false
  }

  return true
}

/**
 * Check if an element is a line-breaking element (br or hr)
 */
export function isLineBreakingElement(node: Node): boolean {
  if (!isNode(node, HTMLElementNode)) {
    return false
  }

  const tagName = getTagName(node)

  return tagName === 'br' || tagName === 'hr'
}

/**
 * Normalize text by replacing multiple spaces with single space and trim
 * Then split into words
 */
export function normalizeAndSplitWords(text: string): string[] {
  const normalized = text.replace(ASCII_WHITESPACE, ' ')

  return trimAsciiWhitespace(normalized).split(' ')
}

/**
 * Check if a character is ASCII whitespace.
 *
 * Deliberately not `\s`: Unicode whitespace such as NBSP (U+00A0) is content,
 * not layout, and must survive formatting — the same reason
 * {@link ASCII_WHITESPACE} exists.
 */
export function isAsciiWhitespace(character: string): boolean {
  return character === " " || character === "\t" || character === "\n" || character === "\r"
}

/**
 * Check if text consists only of ASCII whitespace, so NBSP and other
 * non-ASCII whitespace count as content
 */
export function isAsciiWhitespaceOnly(text: string): boolean {
  for (const character of text) {
    if (!isAsciiWhitespace(character)) return false
  }

  return true
}

/**
 * Check if text starts with whitespace
 */
export function startsWithWhitespace(text: string): boolean {
  return text.length > 0 && isAsciiWhitespace(text[0])
}

/**
 * Check if text ends with whitespace
 */
export function endsWithWhitespace(text: string): boolean {
  return text.length > 0 && isAsciiWhitespace(text[text.length - 1])
}

export function followsTextWithTrailingWhitespace(nodes: Node[], index: number): boolean {
  const previous = nodes[index - 1]

  return isNode(previous, HTMLTextNode) && endsWithWhitespace(previous.content)
}

export function adjacentTextSeparator(nodes: Node[], index: number): string {
  const current = nodes[index]
  const previous = nodes[index - 1]

  if (!isNode(current, HTMLTextNode) || !isNode(previous, HTMLTextNode)) return ""

  if (isAsciiWhitespaceOnly(previous.content)) {
    let runStart = index - 1

    while (runStart > 0) {
      const before = nodes[runStart - 1]

      if (!isNode(before, HTMLTextNode) || !isAsciiWhitespaceOnly(before.content)) break

      runStart--
    }

    return followsTextWithTrailingWhitespace(nodes, runStart) ? " " : ""
  }

  return endsWithWhitespace(previous.content) || startsWithWhitespace(current.content) ? " " : ""
}

/**
 * Collapse the whitespace runs at either end of `text` down to a single space
 * when that edge is rendered, or remove them when it isn't.
 */
export function setEdgeWhitespace(text: string, keepLeading: boolean, keepTrailing: boolean): string {
  let start = 0
  let end = text.length

  while (start < end && isAsciiWhitespace(text[start])) start++
  while (end > start && isAsciiWhitespace(text[end - 1])) end--

  if (start === end) {
    return text.length > 0 && keepLeading && keepTrailing ? " " : ""
  }

  const leading = start > 0 && keepLeading ? " " : ""
  const trailing = end < text.length && keepTrailing ? " " : ""

  return leading + text.slice(start, end) + trailing
}

/**
 * Remove the ASCII whitespace at both ends of `text`
 */
export function trimAsciiWhitespace(text: string): string {
  return setEdgeWhitespace(text, false, false)
}

/**
 * Remove the ASCII whitespace at the end of `text`
 */
export function trimTrailingAsciiWhitespace(text: string): string {
  let end = text.length

  while (end > 0 && isAsciiWhitespace(text[end - 1])) end--

  return text.slice(0, end)
}

/**
 * Check if an ERB content node is a herb:disable comment
 */
export function isHerbDisableComment(node: Node): node is ERBContentNode | ERBCommentNode {
  if (!isERBTagNode(node)) return false
  if (node.tag_opening?.value !== "<%#") return false

  const content = node?.content?.value || ""
  const trimmed = content.trim()

  return trimmed.startsWith("herb:disable")
}

/**
 * Check if a text node is YAML frontmatter (starts and ends with ---)
 */
export function isFrontmatter(node: Node): node is HTMLTextNode {
  if (!isNode(node, HTMLTextNode)) return false

  const content = node.content.trim()

  return content.startsWith("---") && /---\s*$/.test(content)
}
