import type { Location as HerbLocation, Position as HerbPosition, SourceOffsets } from "@herb-tools/core"

export interface OffsetRange {
  start: number
  end: number
}

export function positionToOffset(position: HerbPosition, sourceOffsets: SourceOffsets): number {
  return sourceOffsets.stringIndexFromCharacterPosition(position) ?? 0
}

export function locationToOffsets(location: HerbLocation, sourceOffsets: SourceOffsets): OffsetRange {
  return {
    start: positionToOffset(location.start, sourceOffsets),
    end: positionToOffset(location.end, sourceOffsets),
  }
}
