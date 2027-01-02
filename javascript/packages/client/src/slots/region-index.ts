import { ancestorsOf, descendantsOf, link, unlinkAll } from "./tree"
import { asList, last, popMatching } from "../shared/arrays"
import { numericBranch, parseMarker } from "../markup/markers"
import { anchorEntries, anchorKind, anchorNodeOf, connected, encloses, holdsContent, markers, nests, withinBounds, withinRegion, withinRegionRange } from "../markup/anchors"

import type { Statics } from "./statics"
import type { Manifests } from "./manifests"
import type { Item, ItemMap, Occurrence, OpenSlot, ParseState, Placement, Region, RegionRange, ReleasedSlots, ScanContext, ScanResult, Slot, SlotAddress, SlotMap } from "../types"
import type { BranchMarker, ItemCloseMarker, ItemOpenMarker, MarkerData, RegionCloseMarker, RegionOpenMarker, SeedsMarker, SlotCloseMarker, SlotOpenMarker } from "../markup/markers"

function depth(state: ParseState): string {
  return `${state.openRegions.length}:${state.openSlots.length}:${state.openItems.length}`
}

function rangeAround(region: Region, node: Node): RegionRange | null {
  return region.ranges.find((range) => withinRegionRange(range, node)) ?? null
}

type Holder = Pick<Slot, "region" | "item">

export interface RegionIndexDelegate {
  pruneItems(slot: Slot): void
}

export class RegionIndex {
  private delegate: RegionIndexDelegate
  private statics: Statics
  private manifests: Manifests
  private held: Region[] = []
  private visited = new WeakSet<Node>()

  constructor(delegate: RegionIndexDelegate, statics: Statics, manifests: Manifests) {
    this.delegate = delegate
    this.statics = statics
    this.manifests = manifests
  }

  scan(roots: Node | Node[], context?: ScanContext): ScanResult {
    const result: ScanResult = { regions: [], slots: [] }
    const released: ReleasedSlots = { kept: new Map(), removed: [] }
    const list = asList(roots)

    let state: ParseState | null = null
    let seeded = ""
    let holder: Slot | null = null

    for (const root of list) {
      if (state) {
        this.leaveElements(state, root)
      }

      if (!state || depth(state) === seeded || (holder && left(holder, root))) {
        const start: ScanContext = context ?? this.relocate(root) ?? {}

        state = this.seed(start, released)
        seeded = depth(state)
        holder = start.slot ?? null
      }

      this.scanMarkers(root, result, state)
    }

    this.forgetAll(released.removed)

    for (const root of list) {
      this.manifests.adopt(root)
      this.statics.adopt(root)
    }

    return result
  }

  locate(node: Node): Placement | null {
    return this.placements(node)[0] ?? null
  }

  private relocate(node: Node): Placement | null {
    const placement = this.locate(node)

    for (let slot = placement?.slot ?? null; slot; slot = slot.parent) {
      this.relink(slot)
    }

    return placement
  }

  placements(node: Node): Placement[] {
    const found: Placement[] = []

    for (const region of this.held) {
      if (!withinRegion(region, node)) {
        continue
      }

      found.push(this.placementIn(region, node))
    }

    return found.sort((left, right) => {
      const leftStart = rangeAround(left.region, node)!.start
      const rightStart = rangeAround(right.region, node)!.start

      if (leftStart === rightStart) {
        return 0
      }

      if (leftStart.compareDocumentPosition(rightStart) & Node.DOCUMENT_POSITION_FOLLOWING) {
        return 1
      }

      return -1
    })
  }

  private seed(context: ScanContext, released: ReleasedSlots): ParseState {
    const state: ParseState = { openRegions: [], openSlots: [], openItems: [], released }
    const region = context.region ?? context.slot?.region ?? context.item?.collection.region ?? null

    if (region) {
      const range = context.slot ? rangeAround(region, context.slot.anchor.kind === "range" ? context.slot.anchor.start : context.slot.anchor.element) : region.ranges[0]

      state.openRegions.push({ region, range: range ?? region.ranges[0] })
    }

    if (context.item) {
      state.openItems.push({ slot: context.item.collection.index, item: context.item })
    }

    if (context.slot) {
      state.openSlots.push({ index: context.slot.index, slot: context.slot })
    }

    return state
  }

  regionsFor(file: string): Region[] {
    return this.held.filter((region) => region.file === file)
  }

  regions(): Region[] {
    return [...this.held]
  }

  files(): string[] {
    return [...new Set(this.held.map((region) => region.file))]
  }

  slotsFor(file: string, index: number): Slot[] {
    return this.regionsFor(file).map((region) => region.slots.get(index)).filter((slot): slot is Slot => slot !== undefined)
  }

  region(file: string, occurrence: Occurrence = 0): Region | null {
    return this.regionsFor(file).find((region) => region.occurrence === occurrence) ?? null
  }

  slot(file: string, index: number | string, occurrence: Occurrence = 0): Slot | null {
    const region = this.region(file, occurrence)

    if (!region) {
      return null
    }

    const resolved = this.slotIndex(region, index, null)

    if (resolved === null) {
      return null
    }

    return region.slots.get(resolved) ?? null
  }

  itemsFor(file: string, index: number | string, occurrence: Occurrence = 0): ItemMap {
    return this.slot(file, index, occurrence)?.items ?? new Map()
  }

  slotInItem(file: string, collection: number | string, key: string, index: number | string, occurrence: Occurrence = 0): Slot | null {
    const region = this.region(file, occurrence)
    const item = this.itemsFor(file, collection, occurrence).get(key)

    if (!region || !item) {
      return null
    }

    const resolved = this.slotIndex(region, index, item)

    if (resolved === null) {
      return null
    }

    return item.slots.get(resolved) ?? null
  }

  private slotIndex(region: Region, index: number | string, item: Item | null): number | null {
    if (typeof index === "number") {
      return index
    }

    const named = this.manifests.nameOf(region.file, region.version, index)

    if (named !== null) {
      return named
    }

    const owner = item?.slots ?? region.slots

    for (const slot of owner.values()) {
      if (slot.attribute === index) {
        return slot.index
      }
    }

    return null
  }

  regionOf(slot: Slot): Region {
    return slot.region
  }

  slotAt(address: SlotAddress): Slot | null {
    let owner = address.region.slots

    for (const step of address.path) {
      const items = owner.get(step.collection)?.items.get(step.key)

      if (!items) {
        return null
      }

      owner = items.slots
    }

    return owner.get(address.index) ?? null
  }

  follow(address: SlotAddress): Slot | null {
    let owner = this.rendering(address.region).slots

    for (const step of address.path) {
      const item = this.slotIn(owner, step.collection)?.items.get(step.key)

      if (!item) {
        return null
      }

      owner = item.slots
    }

    return this.slotIn(owner, address.index)
  }

  private slotIn(owner: SlotMap, index: number): Slot | null {
    const own = owner.get(index)

    if (own) {
      return own
    }

    for (const slot of owner.values()) {
      if (slot.type !== "keyed") {
        continue
      }

      for (const item of slot.items.values()) {
        const found = this.slotIn(item.slots, index)

        if (found) {
          return found
        }
      }
    }

    return null
  }

  rendering(region: Region): Region {
    if (this.shown(region)) {
      return region
    }

    return this.held.find((candidate) => sameRendering(candidate, region) && this.shown(candidate)) ?? region
  }

  shown(region: Region): boolean {
    return region.ranges.some((range) => range.start.isConnected)
  }

  surrounding(slot: Slot): Slot[] {
    const found = new Set([...ancestorsOf(slot), ...this.holdersOf(this.placementsOf(slot))])

    found.delete(slot)

    return [...found]
  }

  keyedAround(slot: Slot): Pick<Item, "collection" | "key">[] {
    const around = this.surrounding(slot)

    return this.keyedAmong(around, [slot, ...around, ...this.placementsOf(slot)])
  }

  surroundingRegion(region: Region): Slot[] {
    return [...new Set(this.holdersOf(this.placementsAround(region)))]
  }

  keyedAroundRegion(region: Region): Pick<Item, "collection" | "key">[] {
    const around = this.surroundingRegion(region)

    return this.keyedAmong(around, [...around, ...this.placementsAround(region)])
  }

  private placementsOf(slot: Slot): Placement[] {
    return this.outwards(anchorNodeOf(slot), slot.region, slot.item)
  }

  private placementsAround(region: Region): Placement[] {
    return region.ranges.flatMap(({ start, parent, item }) => this.outwards(start, parent, item))
  }

  private outwards(node: Node, region: Region | null, item: Item | null): Placement[] {
    const range = region && rangeAround(region, node)

    if (!region || !range) {
      return []
    }

    return [this.placementIn(region, node, item), ...this.outwards(range.start, range.parent, range.item)]
  }

  private holdersOf(placements: Placement[]): Slot[] {
    return placements.flatMap(({ slot }) => (slot ? [slot, ...ancestorsOf(slot)] : []))
  }

  private keyedAmong(around: Slot[], holders: Holder[]): Pick<Item, "collection" | "key">[] {
    const held = holders.map((holder) => holder.item)
    const items = new Set<Item>()

    for (const start of held) {
      for (let item = start; item; item = item.collection.item) {
        if (item.collection.type !== "keyed") {
          items.add(item)
        }
      }
    }

    const keyed = around.filter((outer) => outer.type === "keyed").map((outer) => ({ collection: outer, key: outer.key ?? "" }))

    return [...keyed, ...items]
  }

  private owner(slot: Slot): SlotMap {
    return slot.item?.slots ?? slot.region.slots
  }

  prune(): number {
    const before = this.held.length

    this.held = this.held.filter((region) => this.regionConnected(region))

    for (const region of this.held) {
      for (const [index, slot] of region.slots) {
        if (this.slotConnected(slot)) {
          this.delegate.pruneItems(slot)
        } else {
          region.slots.delete(index)
        }
      }
    }

    return before - this.held.length
  }

  clear(): void {
    this.held = []
    this.visited = new WeakSet()
    this.statics.clear()
    this.manifests.clear()
  }

  get size(): number {
    return this.held.reduce((total, region) => total + region.slots.size, 0)
  }

  private scanMarkers(root: Node, result: ScanResult, state: ParseState): void {
    for (const marker of markers(root)) {
      this.leaveElements(state, marker)

      if (marker.nodeType === Node.ELEMENT_NODE) {
        const element = marker as Element

        if (this.visited.has(element)) {
          this.enterElement(element, state)

          continue
        }

        this.visited.add(element)

        this.anchorSlots(element, result, state)

        continue
      }

      const comment = marker as Comment
      const parsed = parseMarker(comment.data.trim())

      if (!parsed) {
        continue
      }

      if (this.visited.has(comment)) {
        this.replay(parsed, comment, state)

        continue
      }

      this.visited.add(comment)

      switch (parsed.kind) {
        case "region-open": {
          this.openRegion(parsed, comment, result, state)

          break
        }

        case "region-close": {
          this.closeRegion(parsed, comment, state)

          break
        }

        case "slot-open": {
          this.openSlot(parsed, comment, result, state)

          break
        }

        case "slot-close": {
          this.closeSlot(parsed, comment, state)

          break
        }

        case "item-open": {
          this.openItem(parsed, comment, state)

          break
        }

        case "item-close": {
          this.closeItem(parsed, comment, state)

          break
        }

        case "seeds": {
          this.sowSeeds(parsed, state)

          break
        }

        case "branch": {
          this.markBranch(parsed, state)

          break
        }
      }
    }
  }

  private replay(marker: MarkerData, comment: Comment, state: ParseState): void {
    switch (marker.kind) {
      case "region-open": {
        const region = this.held.find((candidate) => candidate.file === marker.file && candidate.occurrence === marker.occurrence && candidate.version === marker.version)
        const range = region?.ranges.find((candidate) => candidate.start === comment)

        if (region && range) {
          this.placeRange(region, range, state)
          state.openRegions.push({ region, range })
        }

        break
      }

      case "region-close": {
        popMatching(state.openRegions, (candidate) => candidate.region.file === marker.file)
        break
      }

      case "slot-open": {
        const slot = this.slotAnchoredAt(comment, marker.index, state)

        if (slot?.anchor.kind === "range") {
          link(this.slotOpenIn(state, slot.region), slot)
          state.openSlots.push({ index: slot.index, slot })

          if (slot.type === "keyed") {
            const held = slot.items.values().next().value as Item | undefined

            if (held) {
              state.openItems.push({ slot: slot.index, item: held })
            }
          }
        }

        break
      }

      case "slot-close": {
        const open = this.popRange(state, marker.index)

        if (open?.slot.type === "keyed") {
          popMatching(state.openItems, (candidate) => candidate.slot === marker.index)
        }

        break
      }

      case "item-open": {
        const collection = this.collectionAt(state, marker.index)
        const item = collection?.items.get(marker.key)

        if (item && item.start === comment) {
          state.openItems.push({ slot: marker.index, item })
        }

        break
      }

      case "item-close": {
        popMatching(state.openItems, (candidate) => candidate.slot === marker.index)

        break
      }

      case "seeds": {
        break
      }

      case "branch": {
        break
      }
    }
  }

  private openRegion(marker: RegionOpenMarker, comment: Comment, result: ScanResult, state: ParseState): void {
    const range: RegionRange = { start: comment, end: null, parent: null, item: null }
    const existing = this.held.find((candidate) => candidate.file === marker.file && candidate.occurrence === marker.occurrence && candidate.version === marker.version)

    if (existing && existing.ranges.some((candidate) => candidate.start.isConnected)) {
      existing.ranges.push(range)
      this.placeRange(existing, range, state)
      state.openRegions.push({ region: existing, range })

      return
    }

    if (existing) {
      this.held = this.held.filter((candidate) => candidate !== existing)
    }

    const region: Region = {
      file: marker.file,
      version: marker.version,
      occurrence: marker.occurrence,
      ranges: [range],
      slots: new Map(),
      parent: null,
      slot: null,
      item: null,
    }

    this.placeRange(region, range, state)
    state.openRegions.push({ region, range })

    this.held.push(region)
    result.regions.push(region)
  }

  private placeRange(region: Region, range: RegionRange, state: ParseState): void {
    const parent = this.regionAt(state)

    range.parent = parent
    range.item = parent && this.itemAt(state, parent)

    const discarded = region.item !== null && !region.item.start.isConnected

    if (parent && (region.parent === null || discarded)) {
      const enclosing = this.slotOpenIn(state, parent)

      region.parent = parent
      region.slot = enclosing?.type === "child" ? enclosing : null
      region.item = range.item
    }
  }

  private closeRegion(marker: RegionCloseMarker, comment: Comment, state: ParseState): void {
    const open = popMatching(state.openRegions, (candidate) => candidate.region.file === marker.file)

    if (!open) {
      return
    }

    open.range.end = comment
  }

  private openSlot(marker: SlotOpenMarker, comment: Comment, result: ScanResult, state: ParseState): void {
    const region = this.regionAt(state)

    if (!region) {
      return
    }

    const item = this.itemAt(state, region)

    const scanned: Slot = {
      index: marker.index,
      type: marker.type,
      attribute: null,
      anchor: { kind: "range", start: comment, end: comment },
      items: new Map(),
      key: marker.key ?? null,
      branch: null,
      parent: null,
      children: [],
      region,
      item,
      claimed: false,
      shown: null,
      captured: null,
      provisional: false,
    }

    const slot = this.attach(region, scanned, result, state)

    state.openSlots.push({ index: slot.index, slot })

    if (slot.type === "keyed") {
      slot.items.clear()

      const held: Item = { key: slot.key ?? "", start: comment, end: comment, slots: new Map(), collection: slot }

      slot.items.set(held.key, held)

      state.openItems.push({ slot: slot.index, item: held })
    }
  }

  private closeSlot(marker: SlotCloseMarker, comment: Comment, state: ParseState): void {
    const open = this.popRange(state, marker.index)

    if (open?.slot.anchor.kind === "range") {
      open.slot.anchor.end = comment
    }

    if (open?.slot.type === "keyed") {
      const held = popMatching(state.openItems, (candidate) => candidate.slot === marker.index)

      if (held) {
        held.item.end = comment
      }
    }
  }

  private openItem(marker: ItemOpenMarker, comment: Comment, state: ParseState): void {
    const collection = this.collectionAt(state, marker.index)

    if (!collection) {
      return
    }

    const item: Item = { key: marker.key, start: comment, end: comment, slots: new Map(), collection }
    const replaced = collection.items.get(item.key)

    if (replaced) {
      this.releaseItem(replaced, state)
    }

    collection.items.set(item.key, item)

    state.openItems.push({ slot: marker.index, item })
  }

  private closeItem(marker: ItemCloseMarker, comment: Comment, state: ParseState): void {
    const open = popMatching(state.openItems, (candidate) => candidate.slot === marker.index)

    if (open) {
      open.item.end = comment
    }
  }

  private sowSeeds(marker: SeedsMarker, state: ParseState): void {
    const holder = this.holderAt(state)

    if (!holder) {
      return
    }

    holder.seeds = { ...(holder.seeds ?? {}), ...marker.seeds }
  }

  private markBranch(marker: BranchMarker, state: ParseState): void {
    const region = this.regionAt(state)
    const branch = numericBranch(marker.branch)

    if (branch === null || !region) {
      return
    }

    const stacked = state.openSlots.find((candidate) => candidate.index === marker.index && candidate.slot.region === region)?.slot
    const slot = stacked ?? this.holderAt(state)?.slots.get(marker.index)

    if (slot) {
      slot.branch = branch
      slot.provisional = marker.provisional === true
    }
  }

  private regionAt(state: ParseState): Region | null {
    return last(state.openRegions)?.region ?? null
  }

  private holderAt(state: ParseState): Region | Item | null {
    const region = this.regionAt(state)

    if (!region) {
      return null
    }

    return this.itemAt(state, region) ?? region
  }

  private collectionAt(state: ParseState, index: number): Slot | null {
    const region = this.regionAt(state)

    if (!region) {
      return null
    }

    const stacked = state.openSlots.find((candidate) => candidate.index === index && candidate.slot.region === region)?.slot

    if (stacked) {
      return stacked
    }

    return this.holderAt(state)?.slots.get(index) ?? null
  }

  private slotOpenIn(state: ParseState, region: Region): Slot | null {
    const stacked = last(state.openSlots)?.slot ?? null

    if (stacked && stacked.region === region) {
      return stacked
    }

    return null
  }

  private itemAt(state: ParseState, region: Region): Item | null {
    const opened = last(state.openItems)?.item ?? null

    if (opened && opened.collection.region === region) {
      return opened
    }

    return null
  }

  private anchorSlots(element: Element, result: ScanResult, state: ParseState): void {
    const region = this.regionAt(state)

    if (!region) {
      return
    }

    const item = this.itemAt(state, region)

    for (const entry of anchorEntries(element)) {
      const slot: Slot = {
        index: entry.index,
        type: entry.type,
        attribute: entry.attribute,
        key: null,
        anchor: { kind: anchorKind(entry.type), element },
        items: new Map(),
        branch: null,
        parent: null,
        children: [],
        region,
        item,
        claimed: false,
        shown: null,
        captured: null,
        provisional: false,
      }

      this.attach(region, slot, result, state)
    }

    this.enterElement(element, state)
  }

  private slotsOn(element: Element, state: ParseState): Slot[] {
    return anchorEntries(element).map(({ index }) => this.slotAnchoredAt(element, index, state)).filter((slot) => slot !== null)
  }

  private slotAnchoredAt(node: Node, index: number, state: ParseState): Slot | null {
    const slot = this.holderAt(state)?.slots.get(index)

    if (!slot) {
      return this.reclaim(node, index, state)
    }

    return anchorNodeOf(slot) === node ? slot : null
  }

  private reclaim(node: Node, index: number, state: ParseState): Slot | null {
    const region = this.regionAt(state)
    const slot = state.released.kept.get(node)?.find((candidate) => candidate.index === index && candidate.region === region)

    if (!region || !slot) {
      return null
    }

    this.owner(slot).delete(index)
    slot.item = this.itemAt(state, region)
    this.owner(slot).set(index, slot)

    return slot
  }

  private enterElement(element: Element, state: ParseState): void {
    const slots = this.slotsOn(element, state).sort((slot, other) => Number(nests(other, slot)) - Number(nests(slot, other)))

    for (const slot of slots.filter((candidate) => !holdsContent(candidate))) {
      link(this.slotOpenIn(state, slot.region), slot)
    }

    for (const slot of slots.filter(holdsContent)) {
      link(this.slotOpenIn(state, slot.region), slot)
      state.openSlots.push({ index: slot.index, slot })
    }
  }

  private leaveElements(state: ParseState, node: Node): void {
    state.openSlots = state.openSlots.filter(({ slot }) => !left(slot, node))
  }

  private popRange(state: ParseState, index: number): OpenSlot | null {
    return popMatching(state.openSlots, (candidate) => candidate.index === index && candidate.slot.anchor.kind === "range")
  }

  private attach(region: Region, slot: Slot, result: ScanResult, state: ParseState): Slot {
    const parent = this.slotOpenIn(state, region)
    const target = this.owner(slot)
    const existing = target.get(slot.index)

    if (existing) {
      this.releaseItems(existing, state)

      existing.anchor = slot.anchor
      existing.type = slot.type
      existing.key = slot.key

      link(parent, existing)

      return existing
    }

    link(parent, slot)

    target.set(slot.index, slot)

    result.slots.push(slot)

    return slot
  }

  forget(slot: Slot): void {
    this.forgetAll([slot])
  }

  private forgetAll(slots: Slot[]): void {
    for (const slot of slots) {
      const owner = this.owner(slot)

      if (owner.get(slot.index) === slot) {
        owner.delete(slot.index)
      }
    }

    unlinkAll(slots)
  }

  forgetChildren(slot: Slot, retained: ReadonlySet<Slot> = new Set()): void {
    this.forgetAll(descendantsOf(slot).filter((descendant) => !retained.has(descendant)))

    slot.children = slot.children.filter((child) => retained.has(child))
  }

  private releaseItems(slot: Slot, state: ParseState): void {
    for (const item of [...slot.items.values()].filter(({ start }) => !start.isConnected)) {
      this.releaseItem(item, state)

      slot.items.delete(item.key)
    }
  }

  private releaseItem(item: Item, { released }: ParseState): void {
    const slots = new Set([...item.slots.values()].flatMap((slot) => [slot, ...descendantsOf(slot)]))

    for (const slot of slots) {
      if (!this.slotConnected(slot)) {
        released.removed.push(slot)

        continue
      }

      const node = anchorNodeOf(slot)

      released.kept.set(node, [...(released.kept.get(node) ?? []), slot])
    }
  }

  slotsWithin(elements: Element[]): Slot[] {
    if (elements.length === 0) {
      return []
    }

    const found: Slot[] = []
    const pending = this.held.map((region) => region.slots)

    while (pending.length > 0) {
      for (const slot of pending.pop()!.values()) {
        if (elements.some((element) => element.contains(anchorNodeOf(slot)))) {
          found.push(slot)
        }

        for (const item of slot.items.values()) {
          pending.push(item.slots)
        }
      }
    }

    return found
  }

  relink(slot: Slot): void {
    const node = anchorNodeOf(slot)
    const region = this.enclosingRegion(node) ?? slot.region

    if (!sameRendering(region, slot.region)) {
      return
    }

    const { slot: around, item } = this.placementIn(region, node)

    if (region !== slot.region || item !== slot.item) {
      const taken = (item?.slots ?? region.slots).get(slot.index)

      if (taken && taken !== slot) {
        return
      }

      const previous = this.owner(slot)

      if (previous.get(slot.index) === slot) {
        previous.delete(slot.index)
      }

      slot.region = region
      slot.item = item
      this.owner(slot).set(slot.index, slot)
    }

    const parent = [...this.owner(slot).values()].find((candidate) => anchorNodeOf(candidate) === node && nests(candidate, slot)) ?? around

    if (parent === slot.parent) {
      return
    }

    link(parent, slot)
  }

  relinkRegion(region: Region): void {
    const range = region.ranges.find((candidate) => candidate.start.isConnected)

    if (!range) {
      return
    }

    const parent = this.enclosingRegion(range.start, region)

    region.parent = parent

    if (!parent) {
      region.slot = null
      region.item = null

      return
    }

    const { slot, item } = this.placementIn(parent, range.start)

    region.slot = slot?.type === "child" ? slot : null
    region.item = item
  }

  private enclosingRegion(node: Node, excluded: Region | null = null): Region | null {
    let found: RegionRange | null = null
    let region: Region | null = null

    for (const candidate of this.held) {
      if (candidate === excluded) {
        continue
      }

      for (const range of candidate.ranges) {
        if (!range.start.isConnected || !withinRegionRange(range, node)) {
          continue
        }

        if (!found || withinRegionRange(found, range.start)) {
          found = range
          region = candidate
        }
      }
    }

    return region
  }

  private placementIn(region: Region, node: Node, within: Item | null = null): Placement {
    let item = within && within.collection.region === region && withinBounds(within, node) ? within : null
    let slot = item?.collection ?? null
    let slots = item?.slots ?? region.slots

    for (;;) {
      let inner: Slot | null = null
      let holder: Item | null = null

      for (const candidate of slots.values()) {
        if (!encloses(candidate, node)) {
          continue
        }

        if (!inner || nests(inner, candidate)) {
          inner = candidate
        }

        for (const held of candidate.items.values()) {
          if (!withinBounds(held, node)) {
            continue
          }

          if (!holder || withinBounds(holder, held.start)) {
            holder = held
          }
        }
      }

      if (inner) {
        slot = inner
      }

      if (!holder) {
        return { region, slot, item }
      }

      item = holder
      slots = holder.slots
    }
  }

  private regionConnected(region: Region): boolean {
    region.ranges = region.ranges.filter((range) => range.start.isConnected)

    return region.ranges.length > 0
  }

  private slotConnected(slot: Slot): boolean {
    return connected(slot.anchor)
  }
}

function left(slot: Slot, node: Node): boolean {
  return slot.anchor.kind !== "range" && !encloses(slot, node)
}

function sameRendering(region: Region, other: Region): boolean {
  return region.file === other.file && region.version === other.version && region.occurrence === other.occurrence
}
