import { Position as HerbPosition, SourceOffsets } from "@herb-tools/core"
import { Position, Range } from "vscode-languageserver-types"

import type { TextDocument } from "vscode-languageserver-textdocument"
import type { SerializedPosition, SerializedLocation, Node, Token, ERBNode, HTMLOpenTagNode } from "@herb-tools/core"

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
export function documentPosition(document: TextDocument, herbPosition: SerializedPosition): Position {
  const index = SourceOffsets.for(document.getText()).stringIndexFromCharacterPosition(HerbPosition.from(herbPosition))

  return index === null ? lspPosition(herbPosition) : document.positionAt(index)
}

export function documentRange(document: TextDocument, { start, end }: SerializedLocation): Range {
  return Range.create(documentPosition(document, start), documentPosition(document, end))
}

/**
 * The range of a piece of text inside of a token or node, with `offset` and `length` as string indexes.
 */
export function documentRangeWithin(document: TextDocument, start: SerializedPosition, offset: number, length: number): Range {
  const from = document.offsetAt(documentPosition(document, start)) + offset

  return Range.create(document.positionAt(from), document.positionAt(from + length))
}

/**
 * Converts the column of a Herb position into a string index into the text of its line.
 */
export function lineIndexFromColumn(lineText: string, column: number): number {
  return SourceOffsets.for(lineText).stringIndexFromCharacterPosition(new HerbPosition(1, column)) ?? column
}

export function erbTagToRange(document: TextDocument, node: ERBNode): Range | null {
  if (!node.tag_opening || !node.tag_closing) return null

  return Range.create(
    documentPosition(document, node.tag_opening.location.start),
    documentPosition(document, node.tag_closing.location.end),
  )
}

export function tokenToRange(document: TextDocument, token: Token | null): Range | null {
  if (!token) return null

  return documentRange(document, token.location)
}

export function nodeToRange(document: TextDocument, node: Node): Range {
  return documentRange(document, node.location)
}

export function openTagRanges(document: TextDocument, tag: HTMLOpenTagNode): (Range | null)[] {
  const ranges: (Range | null)[] = []

  if (tag.tag_opening && tag.tag_name) {
    ranges.push(Range.create(
      documentPosition(document, tag.tag_opening.location.start),
      documentPosition(document, tag.tag_name.location.end),
    ))
  }

  ranges.push(tokenToRange(document, tag.tag_closing))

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
