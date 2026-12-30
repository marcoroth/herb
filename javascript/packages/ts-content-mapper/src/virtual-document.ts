import { SourceOffsets } from "@herb-tools/core"
import { SpanMapKind } from "./protocol.js"

import type { Location, Position } from "@herb-tools/core"
import type { SpanMapping } from "./protocol.js"

export class VirtualDocument {
  readonly mappings: SpanMapping[] = []

  private readonly source: string
  private readonly offsets: SourceOffsets
  private content = ""

  constructor(source: string) {
    this.source = source
    this.offsets = new SourceOffsets(source)
  }

  get text(): string {
    return this.content
  }

  offsetAt(position: Position): number {
    return this.offsets.stringIndexFromCharacterPosition(position) ?? this.source.length
  }

  sourceAt(location: Location): string {
    return this.source.slice(this.offsetAt(location.start), this.offsetAt(location.end))
  }

  write(text: string): void {
    this.content += text
  }

  /**
   * Writes a piece of the template unchanged, so that edits like renames and
   * completions can be applied back to it.
   */
  copy(start: number, end: number): void {
    this.mappings.push([this.content.length, end - start, start, end - start, SpanMapKind.Verbatim])
    this.content += this.source.slice(start, end)
  }

  /**
   * Writes text that stands in for a piece of the template as a whole.
   */
  replace(text: string, start: number, end: number): void {
    this.mappings.push([this.content.length, text.length, start, end - start, SpanMapKind.Atom])
    this.content += text
  }
}
