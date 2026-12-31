import { SelectionRange, Position, Range } from "vscode-languageserver-types"
import { TextDocument } from "vscode-languageserver-textdocument"

import { isHTMLElementNode } from "@herb-tools/core"

import type { Node } from "@herb-tools/core"

import { ParserService } from "./parser_service"
import { documentPosition, isPositionInRange, nodeToRange } from "./range_utils"

function collectAncestors(document: TextDocument, node: Node, position: Position, path: Node[]): void {
  path.push(node)

  for (const child of node.compactChildNodes()) {
    if (isPositionInRange(position, nodeToRange(document, child))) {
      collectAncestors(document, child, position, path)
      return
    }
  }
}

function elementContentRange(document: TextDocument, node: Node): Range | null {
  if (!isHTMLElementNode(node)) return null
  if (!node.open_tag || !node.close_tag) return null

  return Range.create(documentPosition(document, node.open_tag.location.end), documentPosition(document, node.close_tag.location.start))
}

function sameRange(a: Range, b: Range): boolean {
  return a.start.line === b.start.line
    && a.start.character === b.start.character
    && a.end.line === b.end.line
    && a.end.character === b.end.character
}

function enclosesRange(outer: Range, inner: Range): boolean {
  return isPositionInRange(inner.start, outer) && isPositionInRange(inner.end, outer)
}

function buildSelectionRange(document: TextDocument, node: Node, position: Position): SelectionRange {
  const path: Node[] = []
  collectAncestors(document, node, position, path)

  const ranges: Range[] = []

  for (const ancestor of path) {
    ranges.push(nodeToRange(document, ancestor))

    const content = elementContentRange(document, ancestor)

    if (content && isPositionInRange(position, content)) ranges.push(content)
  }

  const nested: Range[] = []

  for (let index = ranges.length - 1; index >= 0; index--) {
    const range = ranges[index]
    const inner = nested[nested.length - 1]

    if (inner && (sameRange(range, inner) || !enclosesRange(range, inner))) continue

    nested.push(range)
  }

  let current: SelectionRange | undefined

  for (let index = nested.length - 1; index >= 0; index--) {
    current = SelectionRange.create(nested[index], current)
  }

  return current!
}

export class SelectionRangeProvider {
  private parserService: ParserService

  constructor(parserService: ParserService) {
    this.parserService = parserService
  }

  getSelectionRanges(textDocument: TextDocument, positions: Position[]): SelectionRange[] {
    const parseResult = this.parserService.parseDocument(textDocument)

    return positions.map(position =>
      buildSelectionRange(textDocument, parseResult.document, position)
    )
  }
}
