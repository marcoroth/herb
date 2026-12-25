import { Visitor } from "@herb-tools/core"

import type { HTMLOpenTagNode, LexResult, Location, ParseResult, Position } from "@herb-tools/core"

interface TagRange {
  start: Position
  end: Position
}

class MultiLineOpenTagCollector extends Visitor {
  public readonly ranges: TagRange[] = []

  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    const { start, end } = node.location

    if (start.line < end.line) this.ranges.push({ start, end })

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
  private readonly unclosedERBTagLine: number | null

  constructor(parseResult: ParseResult, lexResult: LexResult) {
    const collector = new MultiLineOpenTagCollector()
    collector.visit(parseResult.value)

    this.openTags = collector.ranges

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
   * Whether the end of a line is inside an ERB tag, where a comment would break the template.
   */
  endsInsideERBTag(line: number): boolean {
    if (this.unclosedERBTagLine !== null && line >= this.unclosedERBTagLine) return true

    return this.erbTags.some(({ start, end }) => start.line <= line && line < end.line)
  }
}
