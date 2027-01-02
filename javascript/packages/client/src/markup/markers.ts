import type { Occurrence, Seeds, SlotType, StaticsIdentity } from "../types"

const REGION_OPEN = /^herb-region:(.*):([0-9a-f]+):([A-Za-z0-9_%.-]+)$/
const FALLBACK_SCOPE = ".fallback."
const COPY = /-(\d+)$/
const REGION_CLOSE = /^\/herb-region:(.*)$/
const SLOT_OPEN = /^herb-slot:(\d+)(?::([a-z_]+)(?::([\s\S]*))?)?$/
const SLOT_CLOSE = /^\/herb-slot:(\d+)$/
const ITEM_OPEN = /^herb-item:(\d+):([\s\S]*)$/
const ITEM_CLOSE = /^\/herb-item:(\d+)$/
const BRANCH = /^herb-branch:(\d+):(\w+)(?::(provisional))?$/
const SEEDS = /^herb-seeds:([\s\S]*)$/
const MARKER = /^\/?herb-(region|slot|item|branch|seeds):/
const STATICS_REGION = /^(.*):([0-9a-f]+)$/
const NUMERIC = /^\d+$/

export const ITEM_STATICS = "item"
export const PARTS_STATICS = "parts"
export const PART_MARKER = "herb-part"
export const DEFAULT_SLOT_TYPE: SlotType = "child"
export const CONTENT_SLOT_TYPES: SlotType[] = ["child", "raw_text", "raw_text_interpolation"]
export const INTERPOLATED_SLOT_TYPES: SlotType[] = ["attribute_interpolation", "raw_text_interpolation"]

export interface RegionOpenMarker {
  kind: "region-open"
  file: string
  version: string
  occurrence: Occurrence
}

export interface RegionCloseMarker {
  kind: "region-close"
  file: string
}

export interface SlotOpenMarker {
  kind: "slot-open"
  index: number
  type: SlotType
  key?: string
}

export interface SlotCloseMarker {
  kind: "slot-close"
  index: number
}

export interface ItemOpenMarker {
  kind: "item-open"
  index: number
  key: string
}

export interface ItemCloseMarker {
  kind: "item-close"
  index: number
}

export interface SeedsMarker {
  kind: "seeds"
  seeds: Seeds
}

export interface BranchMarker {
  kind: "branch"
  index: number
  branch: string
  provisional?: true
}

export type MarkerData =
  | RegionOpenMarker
  | RegionCloseMarker
  | SlotOpenMarker
  | SlotCloseMarker
  | ItemOpenMarker
  | ItemCloseMarker
  | SeedsMarker
  | BranchMarker

export function isMarker(data: string): boolean {
  return MARKER.test(data)
}

export function parseMarker(data: string): MarkerData | null {
  const regionOpen = REGION_OPEN.exec(data)

  if (regionOpen) {
    return { kind: "region-open", file: regionOpen[1], version: regionOpen[2], occurrence: parseOccurrence(regionOpen[3]) }
  }

  const regionClose = REGION_CLOSE.exec(data)

  if (regionClose) {
    return { kind: "region-close", file: regionClose[1] }
  }

  const slotOpen = SLOT_OPEN.exec(data)

  if (slotOpen) {
    const marker: SlotOpenMarker = { kind: "slot-open", index: Number(slotOpen[1]), type: (slotOpen[2] as SlotType) ?? DEFAULT_SLOT_TYPE }

    if (slotOpen[3] !== undefined) {
      marker.key = slotOpen[3]
    }

    return marker
  }

  const slotClose = SLOT_CLOSE.exec(data)

  if (slotClose) {
    return { kind: "slot-close", index: Number(slotClose[1]) }
  }

  const itemOpen = ITEM_OPEN.exec(data)

  if (itemOpen) {
    return { kind: "item-open", index: Number(itemOpen[1]), key: itemOpen[2] }
  }

  const itemClose = ITEM_CLOSE.exec(data)

  if (itemClose) {
    return { kind: "item-close", index: Number(itemClose[1]) }
  }

  const seeds = SEEDS.exec(data)

  if (seeds) {
    return { kind: "seeds", seeds: parseSeeds(seeds[1]) }
  }

  return branchOf(data)
}

export function isItemOpen(data: string): boolean {
  return ITEM_OPEN.test(data)
}

export function isItemClose(data: string): boolean {
  return ITEM_CLOSE.test(data)
}

export function branchOf(data: string): BranchMarker | null {
  const branch = BRANCH.exec(data)

  if (!branch) {
    return null
  }

  if (branch[3]) {
    return { kind: "branch", index: Number(branch[1]), branch: branch[2], provisional: true }
  }

  return { kind: "branch", index: Number(branch[1]), branch: branch[2] }
}

export function slotOpenIndex(data: string): number | null {
  const open = SLOT_OPEN.exec(data)

  if (!open) {
    return null
  }

  return Number(open[1])
}

export function numericBranch(branch: string): number | null {
  if (!NUMERIC.test(branch)) {
    return null
  }

  return Number(branch)
}

export function parseOccurrence(occurrence: string): Occurrence {
  return /^\d+$/.test(occurrence) ? Number(occurrence) : occurrence
}

export function inFallbackScope(occurrence: Occurrence): boolean {
  return String(occurrence).includes(FALLBACK_SCOPE)
}

export function copiedOccurrence(occurrence: Occurrence, copy: number): string {
  return `${occurrence}-${copy}`
}

export function copyOf(occurrence: Occurrence): number {
  if (!inFallbackScope(occurrence)) {
    return 0
  }

  return Number(String(occurrence).match(COPY)?.[1] ?? 0)
}

export function regionOpenMarker(file: string, version: string, occurrence: Occurrence): string {
  return `herb-region:${file}:${version}:${occurrence}`
}

export function regionCloseMarker(file: string): string {
  return `/herb-region:${file}`
}

export function itemMarker(index: number, key: string): string {
  return `herb-item:${index}:${key}`
}

export function branchMarker(index: number, branch: number | string): string {
  return `herb-branch:${index}:${branch}`
}

export function keyedSlotMarker(index: number, key: string): string {
  return `herb-slot:${index}:keyed:${key}`
}

export function slotCloseMarker(index: number): string {
  return `/herb-slot:${index}`
}

export function branchKey(index: number, branch: number | string): string {
  return `${index}:${branch}`
}

export type StaticsKey =
  | { kind: "item"; index: number }
  | { kind: "parts"; index: number }
  | { kind: "branch"; index: number; branch: number }

export function parseStaticsKey(key: string): StaticsKey | null {
  const separator = key.indexOf(":")

  if (separator === -1) {
    return null
  }

  const head = key.slice(0, separator)
  const tail = key.slice(separator + 1)

  if (!NUMERIC.test(head)) {
    return null
  }

  const index = Number(head)

  if (tail === ITEM_STATICS) {
    return { kind: "item", index }
  }

  if (tail === PARTS_STATICS) {
    return { kind: "parts", index }
  }

  if (NUMERIC.test(tail)) {
    return { kind: "branch", index, branch: Number(tail) }
  }

  return null
}

export function itemStaticsKey(index: number): string {
  return branchKey(index, ITEM_STATICS)
}

export function partsKey(index: number): string {
  return branchKey(index, PARTS_STATICS)
}

export function parseStaticsIdentity(named: string): StaticsIdentity | null {
  const match = STATICS_REGION.exec(named)

  if (!match) {
    return null
  }

  return { file: match[1], version: match[2] }
}

export function parseSeeds(json: string): Seeds {
  try {
    const parsed = JSON.parse(json) as unknown

    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {}
    }

    return parsed as Seeds
  } catch {
    return {}
  }
}
