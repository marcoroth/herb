import dedent from "dedent"

import { isNode, isERBNode } from "@herb-tools/core"
import { IdentityPrinter } from "@herb-tools/printer"
import { Node, HTMLTextNode, LiteralNode } from "@herb-tools/core"

/**
 * Result of formatting an ERB comment.
 * - `single-line`: the caller emits the text on a single line (using push or pushWithIndent)
 * - `multi-line`: the caller emits header, indented content lines, and footer separately
 */
export type ERBCommentResult =
  | { type: 'single-line'; text: string }
  | { type: 'multi-line'; header: string; contentLines: string[]; footer: string }

/**
 * Extract the raw inner text from HTML comment children.
 * Joins text/literal nodes by content and ERB nodes via IdentityPrinter.
 */
export function extractHTMLCommentContent(children: Node[]): string {
  return children.map(child => {
    if (isNode(child, HTMLTextNode) || isNode(child, LiteralNode)) {
      return child.content
    } else if (isERBNode(child)) {
      return IdentityPrinter.print(child)
    } else {
      return ""
    }
  }).join("")
}

/**
 * HTML comments that other tools read as directives. These only work when
 * written exactly as authored, so the formatter leaves their content alone.
 */
const VERBATIM_HTML_COMMENTS: { source: string, pattern: RegExp }[] = [
  { source: "Cloudflare email obfuscation", pattern: /^email_(off|on)$/ },
  { source: "Server Side Includes", pattern: /^#(include|echo|set|config|exec|flastmod|fsize|printenv|if|elif|else|endif)\b/ },
  { source: "Google Search Appliance", pattern: /^google(off|on):\s*(all|index|anchor|snippet)$/ },
  { source: "Yandex", pattern: /^\/?noindex$/ },
  { source: "WordPress", pattern: /^(more(\s.*)?|noteaser|nextpage)$/ },
  { source: "Edge Side Includes", pattern: /^esi\s/ },
]

export function isVerbatimHTMLComment(rawInner: string): boolean {
  return VERBATIM_HTML_COMMENTS.some(({ pattern }) => pattern.test(rawInner))
}

/**
 * Format the inner content of an HTML comment.
 *
 * Handles four cases:
 * 1. IE conditional comments (`[if ...` / `<![endif]`) — returned as-is
 * 2. Directive comments other tools read (`email_off`, `#include`, ...), returned as-is
 * 3. Multiline comments, re-indented with relative indent preservation
 * 4. Single-line comments, wrapped with spaces: ` content `
 *
 * Returns null for IE conditional comments to signal the caller
 * should emit the raw content without reformatting.
 *
 * @param rawInner - The joined children content string (may be empty)
 * @param indentWidth - Number of spaces per indent level
 * @param baseIndent - Indentation of the line the comment starts on, so nested
 *   comments keep their content and closing `-->` aligned with the `<!--`
 * @returns The formatted inner string, or null if rawInner is empty-ish
 */
export function formatHTMLCommentInner(rawInner: string, indentWidth: number, baseIndent: string = ""): string {
  if (!rawInner && rawInner !== "") return ""

  const trimmedInner = rawInner.trim()

  if (trimmedInner.startsWith('[if ') || trimmedInner.endsWith('<![endif]')) {
    return rawInner
  }

  if (isVerbatimHTMLComment(rawInner)) {
    return rawInner
  }

  const hasNewlines = rawInner.includes('\n')

  if (hasNewlines) {
    const lines = rawInner.split('\n')
    const childIndent = baseIndent + " ".repeat(indentWidth)
    const firstLineHasContent = lines[0].trim() !== ''

    if (firstLineHasContent && lines.length > 1) {
      const contentLines = lines.map(line => line.trim()).filter(line => line !== '')
      return '\n' + contentLines.map(line => childIndent + line).join('\n') + '\n' + baseIndent
    } else {
      const contentLines = lines.filter((line, index) => {
        return line.trim() !== '' && !(index === 0 || index === lines.length - 1)
      })

      const minIndent = contentLines.length > 0 ? Math.min(...contentLines.map(line => line.length - line.trimStart().length)) : 0

      const processedLines = lines.map((line, index) => {
        const trimmedLine = line.trim()

        if (index === 0 && trimmedLine === '') {
          return line
        }

        if (index === lines.length - 1 && trimmedLine === '') {
          return baseIndent
        }

        if (trimmedLine !== '') {
          const currentIndent = line.length - line.trimStart().length
          const relativeIndent = Math.max(0, currentIndent - minIndent)

          return childIndent + " ".repeat(relativeIndent) + trimmedLine
        }

        return line
      })

      return processedLines.join('\n')
    }
  } else {
    return ` ${rawInner.trim()} `
  }
}

/**
 * Format an ERB comment into either a single-line or multi-line result.
 *
 * @param open - The opening tag (e.g. "<%#")
 * @param content - The raw content string between open/close tags
 * @param close - The closing tag (e.g. "%>")
 * @returns A discriminated union describing how to render the comment
 */
export function formatERBCommentLines(open: string, content: string, close: string): ERBCommentResult {
  const contentLines = content.split("\n")
  const contentTrimmedLines = content.trim().split("\n")

  if (contentLines.length === 1 && contentTrimmedLines.length === 1) {
    const startsWithSpace = content[0] === " "
    const startsWithEquals = content[0] === "="
    const before = (startsWithSpace || startsWithEquals) ? "" : " "

    return { type: 'single-line', text: open + before + content.trimEnd() + ' ' + close }
  }

  if (contentTrimmedLines.length === 1) {
    const startsWithEquals = content.trim().startsWith("=")
    const before = startsWithEquals ? "" : " "

    return { type: 'single-line', text: open + before + content.trim() + ' ' + close }
  }

  const firstLineEmpty = contentLines[0].trim() === ""
  const dedentedContent = dedent(firstLineEmpty ? content : content.trimStart())

  return {
    type: 'multi-line',
    header: open,
    contentLines: dedentedContent.split("\n"),
    footer: close
  }
}
