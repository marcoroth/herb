import { ParserService } from "./parser_service"
import { LineContextCollector } from "./line_context_collector"
import { lineIndexFromColumn } from "./range_utils"

import { HTMLCommentNode, Token } from "@herb-tools/core"
import { IdentityPrinter } from "@herb-tools/printer"

import { isERBCommentNode, isLiteralNode, createLiteral } from "@herb-tools/core"
import { asMutable, cloneNode } from "@herb-tools/rewriter"

import type { Node, ERBContentNode } from "@herb-tools/core"

/**
 * Commenting strategy for a line:
 * - "single-erb": sole ERB tag on the line → insert # at column offset
 * - "all-erb": multiple ERB tags with no significant HTML → # into each
 * - "per-segment": control-flow ERB wrapping HTML, or an ERB tag that continues on the next line → # each ERB, <!-- --> each HTML segment
 * - "whole-line": output ERB mixed with HTML → wrap entire line in <!-- --> with ERB #
 * - "html-only": pure HTML content → wrap in <!-- -->
 */
export type CommentStrategy = "single-erb" | "all-erb" | "per-segment" | "whole-line" | "html-only"

interface LineSegment {
  text: string
  isERB: boolean
  node?: ERBContentNode
}

export function commentERBNode(node: ERBContentNode): void {
  const mutable = asMutable(node)

  if (mutable.tag_opening) {
    const currentValue = mutable.tag_opening.value

    mutable.tag_opening = Token.from(
      mutable.tag_opening.type,
      currentValue.substring(0, 2) + "#" + currentValue.substring(2)
    )
  }
}

export function carriesCommentedTagPrefix(contentValue: string, prefixes: string[]): boolean {
  return prefixes.some(prefix => contentValue.startsWith(` ${prefix} `))
}

/**
 * Uncomments the opening of an ERB comment in the text that starts with it.
 */
export function uncommentERBText(text: string, node: ERBContentNode, prefixes: string[]): string {
  const removed = carriesCommentedTagPrefix(node.content?.value ?? "", prefixes) ? 2 : 1

  return text.substring(0, 2) + text.substring(2 + removed)
}

export function uncommentERBNode(node: ERBContentNode, prefixes: string[]): void {
  const mutable = asMutable(node)

  if (mutable.tag_opening && mutable.tag_opening.value === "<%#") {
    const contentValue = mutable.content?.value || ""

    if (carriesCommentedTagPrefix(contentValue, prefixes)) {
      mutable.tag_opening = Token.from(mutable.tag_opening.type, "<%")
      mutable.content = Token.from(mutable.content!.type, contentValue.substring(1))
    } else {
      mutable.tag_opening = Token.from(mutable.tag_opening.type, "<%")
    }
  }
}

export function spansMultipleLines(node: ERBContentNode): boolean {
  return node.tag_closing!.location.end.line > node.tag_opening!.location.start.line
}

export function determineStrategy(erbNodes: ERBContentNode[], lineText: string): CommentStrategy {
  if (erbNodes.length === 0) {
    return "html-only"
  }

  if (erbNodes.length === 1) {
    const node = erbNodes[0]
    if (!node.tag_opening || !node.tag_closing) return "html-only"

    const nodeStart = lineIndexFromColumn(lineText, node.tag_opening.location.start.column)

    if (spansMultipleLines(node)) {
      return lineText.substring(0, nodeStart).trim() === "" ? "single-erb" : "per-segment"
    }

    const nodeEnd = lineIndexFromColumn(lineText, node.tag_closing.location.end.column)
    const isSoleContent = lineText.substring(0, nodeStart).trim() === "" && lineText.substring(nodeEnd).trim() === ""

    if (isSoleContent) {
      return "single-erb"
    }

    return "whole-line"
  }

  const segments = getLineSegments(lineText, erbNodes)
  const hasHTML = segments.some(segment => !segment.isERB && segment.text.trim() !== "")

  if (!hasHTML) {
    return "all-erb"
  }

  const allControlTags = erbNodes.every(node => node.tag_opening?.value === "<%")

  if (allControlTags || erbNodes.some(spansMultipleLines)) {
    return "per-segment"
  }

  return "whole-line"
}

function getLineSegments(lineText: string, erbNodes: ERBContentNode[]): LineSegment[] {
  const segments: LineSegment[] = []
  const sorted = [...erbNodes].sort((a, b) => a.tag_opening!.location.start.column - b.tag_opening!.location.start.column)

  let position = lineText.length - lineText.trimStart().length

  for (const node of sorted) {
    const nodeStart = lineIndexFromColumn(lineText, node.tag_opening!.location.start.column)
    const nodeEnd = spansMultipleLines(node) ? lineText.length : lineIndexFromColumn(lineText, node.tag_closing!.location.end.column)

    if (nodeStart > position) {
      segments.push({ text: lineText.substring(position, nodeStart), isERB: false })
    }

    segments.push({ text: lineText.substring(nodeStart, nodeEnd), isERB: true, node })
    position = nodeEnd
  }

  if (position < lineText.length) {
    segments.push({ text: lineText.substring(position), isERB: false })
  }

  return segments
}

/**
 * Comment a line using AST mutation for strategies where the parser produces flat children,
 * and text-segment manipulation for per-segment and all-erb (where the parser nests nodes,
 * and where a tag can continue on the next line).
 * The result doesn't include the indentation of the line.
 */
export function commentLineContent(lineText: string, erbNodes: ERBContentNode[], strategy: CommentStrategy, parserService: ParserService, uri?: string): string {
  if (strategy === "per-segment" || strategy === "all-erb") {
    return commentPerSegment(lineText, erbNodes)
  }

  const parseResult = parserService.parseContent(lineText.trimStart(), { track_whitespace: true }, uri)
  const document = cloneNode(parseResult.value)
  const lineCollector = new LineContextCollector()

  lineCollector.visit(document)

  const lineERBNodes = lineCollector.erbNodesPerLine.get(0) || []
  const children = asMutable(document).children

  switch (strategy) {
    case "whole-line": {
      for (const node of lineERBNodes) {
        commentERBNode(node)
      }

      const commentNode = HTMLCommentNode.build({
        comment_start: Token.from("TOKEN_HTML_COMMENT_START", "<!--"),
        children: [createLiteral(" "), ...(children.slice() as Node[]), createLiteral(" ")],
        comment_end: Token.from("TOKEN_HTML_COMMENT_END", "-->"),
      })

      children.length = 0
      children.push(commentNode)
      break
    }

    case "html-only": {
      const commentNode = HTMLCommentNode.build({
        comment_start: Token.from("TOKEN_HTML_COMMENT_START", "<!--"),
        children: [createLiteral(" "), ...(children.slice() as Node[]), createLiteral(" ")],
        comment_end: Token.from("TOKEN_HTML_COMMENT_END", "-->"),
      })

      children.length = 0
      children.push(commentNode)
      break
    }
  }

  return IdentityPrinter.print(document, { ignoreErrors: true })
}

/**
 * Per-segment commenting uses text segments because the parser creates nested
 * structures (e.g., ERBIfNode) that don't allow flat child iteration.
 */
function commentPerSegment(lineText: string, erbNodes: ERBContentNode[]): string {
  const segments = getLineSegments(lineText, erbNodes)

  return segments.map(segment => {
    if (segment.isERB) {
      return segment.text.substring(0, 2) + "#" + segment.text.substring(2)
    } else if (segment.text.trim() !== "") {
      return `<!-- ${segment.text} -->`
    }

    return segment.text
  }).join("")
}

export function uncommentLineContent(content: string, parserService: ParserService, uri?: string): string {
  const parseResult = parserService.parseContent(content, { track_whitespace: true }, uri)
  const prefixes = parserService.commentedERBTagPrefixes(parseResult.options.erb_openers, uri)
  const document = cloneNode(parseResult.value)
  const lineCollector = new LineContextCollector()

  lineCollector.visit(document)

  const lineERBNodes = lineCollector.erbNodesPerLine.get(0) || []
  const children = asMutable(document).children

  for (const node of lineERBNodes) {
    if (isERBCommentNode(node)) {
      uncommentERBNode(node, prefixes)
    }
  }

  let index = 0

  while (index < children.length) {
    const child = children[index]

    if (child.type === "AST_HTML_COMMENT_NODE") {
      const commentNode = child as HTMLCommentNode
      const innerChildren = [...commentNode.children]

      if (innerChildren.length > 0) {
        const first = innerChildren[0]

        if (isLiteralNode(first) && first.content.startsWith(" ")) {
          const trimmed = first.content.substring(1)

          if (trimmed === "") {
            innerChildren.shift()
          } else {
            innerChildren[0] = createLiteral(trimmed)
          }
        }
      }

      if (innerChildren.length > 0) {
        const last = innerChildren[innerChildren.length - 1]

        if (isLiteralNode(last) && last.content.endsWith(" ")) {
          const trimmed = last.content.substring(0, last.content.length - 1)

          if (trimmed === "") {
            innerChildren.pop()
          } else {
            innerChildren[innerChildren.length - 1] = createLiteral(trimmed)
          }
        }
      }

      const innerERBNodes: ERBContentNode[] = []
      const innerCollector = new LineContextCollector()

      for (const innerChild of innerChildren) {
        innerCollector.visit(innerChild)
      }

      innerERBNodes.push(...(innerCollector.erbNodesPerLine.get(0) || []))

      for (const erbNode of innerERBNodes) {
        if (isERBCommentNode(erbNode)) {
          uncommentERBNode(erbNode, prefixes)
        }
      }

      children.splice(index, 1, ...innerChildren)
      index += innerChildren.length

      continue
    }

    index++
  }

  return IdentityPrinter.print(document, { ignoreErrors: true })
}
