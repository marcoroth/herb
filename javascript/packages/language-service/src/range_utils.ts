import { SourceOffsets } from "@herb-tools/core"
import { Position, Range } from "vscode-languageserver-types"

import type { TextDocument } from "vscode-languageserver-textdocument"
import type { Location, Position as HerbPosition, SerializedPosition, SerializedLocation, Node, Token, ERBNode, HTMLOpenTagNode } from "@herb-tools/core"

export function lspPosition(herbPosition: SerializedPosition): Position {
  return Position.create(herbPosition.line - 1, herbPosition.column)
}

export function lspLine(herbPosition: SerializedPosition): number {
  return herbPosition.line - 1
}

export function hasSourceLocation(herbLocation: { start: { line: number } } | null | undefined): boolean {
  return !!herbLocation && herbLocation.start.line > 0
}

export function lspRangeFromLocation(herbLocation: SerializedLocation): Range {
  return Range.create(lspPosition(herbLocation.start), lspPosition(herbLocation.end))
}

/**
 * Herb counts columns in characters, while the language server protocol counts UTF-16 code units.
 * The two differ after characters like emoji, so the conversion needs the document.
 */
export function documentPosition(document: TextDocument, herbPosition: HerbPosition): Position {
  const index = SourceOffsets.for(document.getText()).stringIndexFromCharacterPosition(herbPosition)

  return index === null ? lspPosition(herbPosition) : document.positionAt(index)
}

export function documentRange(document: TextDocument, { start, end }: Location): Range {
  return Range.create(documentPosition(document, start), documentPosition(document, end))
}

export function erbTagToRange(node: ERBNode): Range | null {
  if (!node.tag_opening || !node.tag_closing) return null

  return Range.create(
    lspPosition(node.tag_opening.location.start),
    lspPosition(node.tag_closing.location.end),
  )
}

export function tokenToRange(token: Token | null): Range | null {
  if (!token) return null

  return lspRangeFromLocation(token.location)
}

export function nodeToRange(node: Node): Range {
  return lspRangeFromLocation(node.location)
}

export function openTagRanges(tag: HTMLOpenTagNode): (Range | null)[] {
  const ranges: (Range | null)[] = []

  if (tag.tag_opening && tag.tag_name) {
    ranges.push(Range.create(
      lspPosition(tag.tag_opening.location.start),
      lspPosition(tag.tag_name.location.end),
    ))
  }

  ranges.push(tokenToRange(tag.tag_closing))

  return ranges
}

export function isPositionInRange(position: Position, range: Range): boolean {
  if (position.line < range.start.line || position.line > range.end.line) {
    return false
  }

  if (position.line === range.start.line && position.character < range.start.character) {
    return false
  }

  if (position.line === range.end.line && position.character > range.end.character) {
    return false
  }

  return true
}

export function rangeSize(range: Range): number {
  if (range.start.line === range.end.line) {
    return range.end.character - range.start.character
  }

  return (range.end.line - range.start.line) * 10000 + range.end.character
}

/**
 * Returns a Range that spans the entire document
 */
export function getFullDocumentRange(document: TextDocument): Range {
  const lastLine = document.lineCount - 1
  const lastLineText = document.getText({
    start: Position.create(lastLine, 0),
    end: Position.create(lastLine + 1, 0)
  })
  const lastLineLength = lastLineText.length

  return {
    start: Position.create(0, 0),
    end: Position.create(lastLine, lastLineLength)
  }
}
