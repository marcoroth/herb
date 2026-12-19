import { Token, HTMLElementNode, HTMLOpenTagNode, isNode } from "@herb-tools/core"

import type { Node } from "@herb-tools/core"
import type { CollectedHerbDisable } from "./herb-disable-collector.js"

export interface OutputPosition {
  line: number
  column: number
}

export interface CapturedPosition extends OutputPosition {
  target: Node | Token
}

interface CaptureFrame {
  positions: CapturedPosition[]
  unplaced: (Node | Token)[]
}

/**
 * HerbDisablePositions records where each herb:disable anchor's output ends
 * while printing, so the collected comments can be spliced back onto their
 * own anchor's line afterwards.
 *
 * Output rendered inside `capture()` only reaches the printed lines once the
 * captured string is written. Marks made while capturing keep their line and
 * column within the captured lines, so a caller that writes the captured lines
 * one by one can place them exactly with `place()`. Any mark left unplaced when
 * its capture ends is recorded at the next write.
 */
export class HerbDisablePositions {
  private targets = new Set<Node | Token>()
  private positions = new Map<Node | Token, OutputPosition>()
  private pending: (Node | Token)[] = []
  private frames: CaptureFrame[] = []
  private visitedOpenTags = new WeakSet<Node>()

  constructor(collected: CollectedHerbDisable[] = []) {
    for (const entry of collected) {
      if (entry.anchor) this.targets.add(entry.anchor)

      this.targets.add(entry.parentNode)
    }
  }

  enterCapture(): void {
    this.frames.push({ positions: [], unplaced: [] })
  }

  exitCapture(): CapturedPosition[] {
    const frame = this.frames.pop()

    if (!frame) return []

    this.unplaced.push(...frame.positions.map(position => position.target), ...frame.unplaced)

    return frame.positions
  }

  mark(target: Node | Token, lines: string[]): void {
    if (!(target instanceof Token) && isNode(target, HTMLOpenTagNode)) this.visitedOpenTags.add(target)

    const covered = [target, ...this.unrecordedDescendants(target)].filter(item => this.targets.has(item))

    if (covered.length === 0) return

    const frame = this.currentFrame

    if (frame) {
      frame.positions.push(...covered.map(item => ({ target: item, ...this.endOf(lines) })))
    } else {
      covered.forEach(item => this.positions.set(item, this.endOf(lines)))
    }
  }

  resolvePending(lines: string[]): void {
    const frame = this.currentFrame

    if (frame) {
      frame.positions.push(...frame.unplaced.map(target => ({ target, ...this.endOf(lines) })))
      frame.unplaced = []
    } else {
      this.pending.forEach(target => this.positions.set(target, this.endOf(lines)))
      this.pending = []
    }
  }

  /**
   * Place marks from a capture whose lines are written starting at `startLine`. The first captured line is
   * appended to that line, so its columns move by `firstLineShift`. The remaining lines follow unchanged.
   */
  place(captured: CapturedPosition[], startLine: number, firstLineShift: number): void {
    const placed = new Set(captured.map(position => position.target))
    const mapped = captured.map(position => ({
      target: position.target,
      line: startLine + position.line,
      column: position.line === 0 ? position.column + firstLineShift : position.column,
    }))

    const frame = this.currentFrame

    if (frame) {
      frame.unplaced = frame.unplaced.filter(target => !placed.has(target))
      frame.positions.push(...mapped)
    } else {
      this.pending = this.pending.filter(target => !placed.has(target))
      mapped.forEach(({ target, line, column }) => this.positions.set(target, { line, column }))
    }
  }

  /**
   * Shift positions at or after `index` down by one line, within the current capture when there is one.
   */
  /**
   * Run `callback` and return every anchor marked while it ran, without recording any of them. A caller that
   * renders output before writing it records these itself once their output is written.
   */
  collect<T>(callback: () => T): { result: T, targets: (Node | Token)[] } {
    this.frames.push({ positions: [], unplaced: [] })

    let result: T
    let frame: CaptureFrame | undefined

    try {
      result = callback()
    } finally {
      frame = this.frames.pop()
    }

    const targets = frame ? [...frame.positions.map(position => position.target), ...frame.unplaced] : []

    return { result, targets }
  }

  /**
   * Record collected anchors at the next write, for anchors a caller of `collect()` could not attach to output.
   */
  defer(targets: (Node | Token)[]): void {
    this.unplaced.push(...targets)
  }

  shiftFrom(index: number): void {
    const positions = this.currentFrame?.positions ?? this.positions.values()

    for (const position of positions) {
      if (position.line >= index) position.line++
    }
  }

  positionFor(entry: CollectedHerbDisable): OutputPosition | undefined {
    return (entry.anchor && this.positions.get(entry.anchor)) || this.positions.get(entry.parentNode)
  }

  private get currentFrame(): CaptureFrame | undefined {
    return this.frames[this.frames.length - 1]
  }

  private get unplaced(): (Node | Token)[] {
    return this.currentFrame?.unplaced ?? this.pending
  }

  private isRecorded(target: Node | Token): boolean {
    return this.positions.has(target) ||
      this.pending.includes(target) ||
      this.frames.some(frame => frame.unplaced.includes(target) || frame.positions.some(position => position.target === target))
  }

  private endOf(lines: string[]): OutputPosition {
    const line = Math.max(lines.length - 1, 0)

    return { line, column: lines[line]?.length ?? 0 }
  }

  /**
   * An element rendered as a string never visits its opening tag or its children, so every anchor inside it
   * without a position of its own takes the element's position.
   */
  private unrecordedDescendants(target: Node | Token): (Node | Token)[] {
    if (target instanceof Token || !isNode(target, HTMLElementNode)) return []
    if (target.open_tag && this.visitedOpenTags.has(target.open_tag)) return []

    return [...this.targets].filter(candidate =>
      candidate !== target && contains(target, candidate) && !this.isRecorded(candidate)
    )
  }
}

export function contains(outer: Node | Token, inner: Node | Token): boolean {
  const { start, end } = inner.location
  const startsInside = start.line > outer.location.start.line || (start.line === outer.location.start.line && start.column >= outer.location.start.column)
  const endsInside = end.line < outer.location.end.line || (end.line === outer.location.end.line && end.column <= outer.location.end.column)

  return startsInside && endsInside
}
