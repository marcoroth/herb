import { Visitor } from "@herb-tools/core"

import type { HTMLAttributeValueNode, HTMLOpenTagNode, LexResult, Location, ParseResult, Position } from "@herb-tools/core"

interface TagRange {
  start: Position
  end: Position
}

class MultiLineRangeCollector extends Visitor {
  public readonly openTags: TagRange[] = []
  public readonly attributeValues: TagRange[] = []

  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    const { start, end } = node.location

    if (start.line < end.line) this.openTags.push({ start, end })

    this.visitChildNodes(node)
  }

  visitHTMLAttributeValueNode(node: HTMLAttributeValueNode): void {
    const { start, end } = node.location

    if (start.line < end.line) this.attributeValues.push({ start, end })

    this.visitChildNodes(node)
  }
}

function innermostRange(ranges: TagRange[], position: Position): TagRange | null {
  let innermost: TagRange | null = null

  for (const range of ranges) {
    if (range.start.compare(position) > 0 || range.end.compare(position) <= 0) continue
    if (innermost && innermost.start.compare(range.start) > 0) continue

    innermost = range
  }

  return innermost
}

/**
 * The multi-line ERB tags and HTML open tags of a template.
 *
 * A comment can't be written on a line inside a multi-line ERB tag, so a `herb:disable` comment
 * also applies when it is on the first or last line of the tag around an offense.
 */
export class EnclosingTags {
  private readonly erbTags: TagRange[] = []
  private readonly openTags: TagRange[]
  private readonly attributeValues: TagRange[]
  private readonly unclosedERBTagLine: number | null

  constructor(parseResult: ParseResult, lexResult: LexResult) {
    const collector = new MultiLineRangeCollector()
    collector.visit(parseResult.value)

    this.openTags = collector.openTags
    this.attributeValues = collector.attributeValues

    let opening: Location | null = null

    for (const token of lexResult.value) {
      if (token.type === "TOKEN_ERB_START") {
        opening = token.location
      } else if (opening && token.type === "TOKEN_ERB_END") {
        if (opening.start.line < token.location.end.line) {
          this.erbTags.push({ start: opening.start, end: token.location.end })
        }

        opening = null
      }
    }

    this.unclosedERBTagLine = opening?.start.line ?? null
  }

  /**
   * The lines a `herb:disable` comment can be on to apply to an offense starting at `position`,
   * from the most to the least specific.
   */
  disableLinesFor(position: Position): number[] {
    const lines = new Set([position.line])

    for (const ranges of [this.erbTags, this.openTags]) {
      const range = innermostRange(ranges, position)
      if (!range) continue

      lines.add(range.end.line)
      lines.add(range.start.line)
    }

    return [...lines]
  }

  /**
   * Whether a comment can be added at the end of a line. Inside an ERB tag it would break the
   * template, and inside an attribute value it would add whitespace to the value.
   */
  allowsCommentAfter(line: number): boolean {
    if (this.unclosedERBTagLine !== null && line >= this.unclosedERBTagLine) return false

    return ![...this.erbTags, ...this.attributeValues].some(({ start, end }) => start.line <= line && line < end.line)
  }
}
