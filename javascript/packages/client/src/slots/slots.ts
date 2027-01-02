/**
 * An index over the slot markers `Herb::Engine::SlotVisitor` emits, so a client can find a
 * template's dynamic parts again after the page has rendered.
 *
 * Two properties of the markup drive the shape of this:
 *
 *   - A marker pair is not necessarily a pair of siblings. The HTML parser inserts a `<tbody>`
 *     into a `<table>` and moves the items into it, leaving the markers that preceded them
 *     behind, so an item's opening and closing marker can sit at different depths. Pairing is by
 *     index on a stack, never by walking siblings.
 *   - One template can be on the page many times, so a file maps to a list of regions rather
 *     than to one.
 *
 * Scanning is incremental. `scan` takes whatever subtree just arrived and adds what it finds,
 * attaching slots to an already-indexed region when the new markup landed inside one.
 *
 * The marker grammar lives in `markers.ts`, finding markers in a document in `anchors.ts`, and
 * filling or blanking a detached copy in `fragments.ts`.
 */

import { SLOT_EVENT } from "../shared/events"

import { Journal } from "./journal"
import { Statics } from "./statics"
import { Manifests } from "./manifests"
import { Collections } from "./collections"
import { RegionIndex } from "./region-index"
import { sameSlot, WHOLE_REGION, WriteQueue } from "./write-queue"
import { ElementObserver } from "../shared/element-observer"

import { applyPayload } from "./apply"

import { ancestorsOf, descendantsOf } from "./tree"
import { ITEM_STATICS, branchKey, branchOf, itemStaticsKey, keyedSlotMarker, slotOpenIndex } from "../markup/markers"
import { adoptedInto, unwrapForeign, blankSeeds, blankSlots, interpolateParts, valuesIn, withoutMarkers, fillSlots, regionsIn, regionsInValue, replaceProvisional, decodedText } from "../markup/fragments"
import { anchoredSlots, connected, currentHTML, currentText, elementOf, htmlOf, innerRange, rangeOf as rangeOfAnchor, slotOpeners } from "../markup/anchors"
import { keepPermanent, matchesAroundPermanent } from "../markup/permanent"

import type { StateManifest } from "../state/types"
import type { BindingEntry, TemplateManifest } from "./manifests"
import type { ElementObserverDelegate } from "../shared/element-observer"
import type { CollectionsDelegate } from "./collections"
import type { RegionIndexDelegate } from "./region-index"
import type { JournalDelegate } from "./journal"
import type { Place } from "./write-queue"

import type { AddItemOptions, AttributeParts, ApplyMode, BuildCause, Built, Inverse, SlotsDelegate, ApplyOptions, ApplyReport, Item, ItemMap, ItemPlan, ItemStep, Occurrence, Payload, Placement, Region, ScanContext, RenderMode, RevertToken, ScanResult, ShownKey, Slot, SlotAddress, SlotEventDetail, SlotMap, SlotOperation, SlotValue, SlotValues, StaticsIdentity, TransactionResult } from "../types"

export class Slots implements ElementObserverDelegate, JournalDelegate, CollectionsDelegate, RegionIndexDelegate {
  private journal = new Journal(this)
  private statics = new Statics()
  private manifests = new Manifests()
  private index = new RegionIndex(this, this.statics, this.manifests)
  private collections = new Collections(this, this.journal, this.statics, this.manifests)
  private cause: BuildCause = "client"
  private built: Built | null = null
  private wrote = false
  private leaving = new Set<Item>()
  private unsaved = new WeakSet<Item>()
  private writing = new Set<Slot>()
  private queue = new WriteQueue()
  private restored: Set<Region> | null = null
  private delegates = new Set<SlotsDelegate>()
  private elements: ElementObserver | null = null
  private unobserve: (() => void) | null = null

  claim(slot: Slot): void {
    slot.claimed = true

    this.afterPending(slot, (live) => {
      live.claimed = true
    })
  }

  observe(root: Node = document.documentElement, elements?: ElementObserver): ScanResult {
    this.unobserve?.()

    this.elements = elements ?? new ElementObserver()
    this.unobserve = this.elements.add(this)

    this.elements.observe(root)

    return this.scan(root)
  }

  nodesAdded(nodes: Node[]): void {
    this.scan(nodes)
  }

  nodesRemoved(): void {
    this.prune()
  }

  disconnect(): void {
    this.unobserve?.()
    this.unobserve = null
    this.elements = null
  }

  adoptManifests(manifests: Record<string, TemplateManifest>, options: { replace?: boolean } = {}): number {
    const decoded = Object.fromEntries(Object.entries(manifests).map(([identity, manifest]) => [identity, this.decodedParts(manifest)]))

    if (!options.replace) {
      return this.manifests.hold(decoded)
    }

    let held = 0

    for (const [identity, manifest] of Object.entries(decoded)) {
      this.manifests.push(identity, manifest)
      held += 1
    }

    return held
  }

  private decodedParts(manifest: TemplateManifest): TemplateManifest {
    if (!manifest.parts) {
      return manifest
    }

    const parts = Object.fromEntries(Object.entries(manifest.parts).map(([index, pieces]) => [index, pieces.map((piece) => decodedText(piece))]))

    return { ...manifest, parts }
  }

  statesFor(file: string, version: string): StateManifest | null {
    return this.manifests.statesOf(file, version)
  }

  bindingsFor(region: Region): BindingEntry | null {
    if (!region.parent || !region.slot) {
      return null
    }

    return this.manifests.bindingsOf(region.parent.file, region.parent.version, region.slot.index)
  }

  holdStatics(identity: StaticsIdentity, statics: Record<string, string>): number {
    let parked = 0

    for (const [key, markup] of Object.entries(statics)) {
      const template = document.createElement("template")

      template.innerHTML = markup

      this.statics.push(identity, key, unwrapForeign(template.content))
      parked += 1
    }

    return parked
  }

  evictManifests(file: string, keepVersion: string): number {
    return this.manifests.evict(file, keepVersion)
  }

  rangeOf(target: Slot | Item): Range {
    return "anchor" in target ? rangeOfAnchor(target.anchor) : innerRange(target)
  }

  descendantsOf(slot: Slot): Slot[] {
    return descendantsOf(slot)
  }

  ancestorsOf(slot: Slot): Slot[] {
    return ancestorsOf(slot)
  }

  apply(payload: Payload, options: ApplyOptions = {}): ApplyReport {
    return this.building("apply", () => this.queue.hold(() => applyPayload(this, payload, options.items ?? "replace")))
  }

  scan(roots: Node | Node[], context?: ScanContext): ScanResult {
    return this.index.scan(roots, context)
  }

  scanWritten(nodes: Node[], context?: ScanContext): ScanResult {
    const result = this.scan(nodes, context)

    for (const region of result.regions) {
      this.restored?.add(region)
    }

    return result
  }

  locate(node: Node): Placement | null {
    return this.index.locate(node)
  }

  placements(node: Node): Placement[] {
    return this.index.placements(node)
  }

  regionsFor(file: string): Region[] {
    return this.index.regionsFor(file)
  }

  regions(): Region[] {
    return this.index.regions()
  }

  files(): string[] {
    return this.index.files()
  }

  parkedRoots(): DocumentFragment[] {
    const roots = this.statics.all()

    for (const region of this.regions()) {
      for (const slot of region.slots.values()) {
        this.capturedIn(slot, roots)
      }
    }

    return roots
  }

  private switchedAwayRegions(): StaticsIdentity[] {
    const found: StaticsIdentity[] = []

    const walk = (slots: SlotMap): void => {
      for (const slot of slots.values()) {
        for (const [branch, values] of slot.shown ?? []) {
          if (branch !== slot.branch) {
            found.push(...Object.values(values).flatMap((value) => regionsInValue(value)))
          }
        }

        for (const [branch, fragment] of slot.captured ?? []) {
          if (branch !== slot.branch) {
            found.push(...regionsIn(fragment))
          }
        }

        for (const item of slot.items.values()) {
          walk(item.slots)
        }
      }
    }

    for (const region of this.regions()) {
      walk(region.slots)
    }

    return found
  }

  private capturedIn(slot: Slot, roots: DocumentFragment[]): void {
    for (const fragment of slot.captured?.values() ?? []) {
      roots.push(fragment)
    }

    for (const item of slot.items.values()) {
      for (const inner of item.slots.values()) {
        this.capturedIn(inner, roots)
      }
    }
  }

  slotsFor(file: string, index: number): Slot[] {
    return this.index.slotsFor(file, index)
  }

  region(file: string, occurrence: Occurrence = 0): Region | null {
    return this.index.region(file, occurrence)
  }

  slot(file: string, index: number | string, occurrence: Occurrence = 0): Slot | null {
    return this.index.slot(file, index, occurrence)
  }

  itemsFor(file: string, index: number | string, occurrence: Occurrence = 0): ItemMap {
    return this.index.itemsFor(file, index, occurrence)
  }

  slotInItem(file: string, collection: number | string, key: string, index: number | string, occurrence: Occurrence = 0): Slot | null {
    return this.index.slotInItem(file, collection, key, index, occurrence)
  }

  regionOf(slot: Slot): Region {
    return this.index.regionOf(slot)
  }

  slotAt(address: SlotAddress): Slot | null {
    return this.index.slotAt(address)
  }

  surrounding(slot: Slot): Slot[] {
    return this.index.surrounding(slot)
  }

  get size(): number {
    return this.index.size
  }

  prune(): number {
    const pruned = this.index.prune()

    this.dropUnusedStatics()

    return pruned
  }

  private dropUnusedStatics(): void {
    let unused = this.statics.superseded()

    if (unused.length === 0) {
      return
    }

    const latest = this.statics.current().flatMap((identity) => this.statics.fragments(identity))
    const used: StaticsIdentity[] = [...this.regions(), ...this.switchedAwayRegions(), ...latest.flatMap((root) => regionsIn(root))]

    for (const region of used) {
      const kept = unused.find((identity) => identity.file === region.file && identity.version === region.version)

      if (kept) {
        unused = unused.filter((identity) => identity !== kept)
        used.push(...this.statics.fragments(kept).flatMap((root) => regionsIn(root)))
      }
    }

    for (const identity of unused) {
      this.statics.drop(identity)
    }
  }

  pruneItems(slot: Slot): void {
    this.collections.pruneItems(slot)
  }

  clear(): void {
    this.index.clear()
  }

  subscribe(delegate: SlotsDelegate): () => void {
    this.delegates.add(delegate)

    return () => {
      this.delegates.delete(delegate)
    }
  }

  building<T>(cause: BuildCause, work: () => T): T {
    if (this.built) {
      return work()
    }

    const built: Built = { branches: [], items: [] }
    const previous = this.cause

    this.built = built
    this.cause = cause
    this.wrote = false

    try {
      return work()
    } finally {
      this.built = null
      this.cause = previous

      if (built.branches.length > 0 || built.items.length > 0) {
        this.announceBuilt(built, cause)
      }

      if (this.wrote) {
        this.wrote = false

        for (const delegate of [...this.delegates]) {
          delegate.settled?.()
        }
      }
    }
  }

  transaction<T>(work: () => T): TransactionResult<T> {
    return this.journal.transaction(work)
  }

  revert(token: RevertToken): boolean {
    return this.journal.revert(token)
  }

  addressOf(slot: Slot): SlotAddress {
    const path: ItemStep[] = []

    let item = slot.item

    while (item) {
      path.unshift({ collection: item.collection.index, key: item.key })

      item = item.collection.item
    }

    return { region: slot.region, path, index: slot.index }
  }

  private swapBranch(slot: Slot, branch: number | null, dynamics: SlotValues): boolean {
    this.journal.record(slot, () => {
      const before = this.current(slot)
      const previous = slot.branch
      const provisional = slot.provisional

      return (live) => {
        try {
          this.writeContent(live, before)
        } finally {
          live.branch = previous
          live.provisional = provisional
        }
      }
    })

    this.capture(slot)

    if (branch === null) {
      this.replaceContent(slot, "")

      slot.branch = null
      slot.provisional = false

      return true
    }

    const markup = this.branchMarkup(slot, branch, dynamics)

    if (!markup) {
      return false
    }

    slot.provisional = false

    const focused = this.writeFragment(slot, markup)

    slot.branch = branch

    try {
      this.announce(slot, "branch", (delegate) => delegate.branchSwitched?.(slot))

      if (this.built && !this.built.branches.includes(slot)) {
        this.built.branches.push(slot)
      }
    } finally {
      this.restoreFocus(slot, focused)
    }

    return true
  }

  private branchMarkup(slot: Slot, branch: number, dynamics: SlotValues): DocumentFragment | null {
    const markup = this.rememberedMarkup(slot, branch, dynamics)

    if (markup) {
      replaceProvisional(
        markup,
        slot.region,
        (identity, key) => (this.statics.evaluated(identity, key) ? this.materialize(identity.file, key, {}, identity.version) : null),
        (identity) => (index) => this.manifests.partsOf(identity.file, identity.version, index),
        dynamics,
      )
    }

    return markup
  }

  private rememberedMarkup(slot: Slot, branch: number, dynamics: SlotValues): DocumentFragment | null {
    const captured = slot.captured?.get(branch)

    if (captured) {
      const copy = captured.cloneNode(true) as DocumentFragment

      fillSlots(copy, { ...(slot.shown?.get(branch) ?? {}), ...dynamics }, false, (index) => this.partsFor(slot.region, index))

      return copy
    }

    return this.materialize(slot.region.file, branchKey(slot.index, branch), { ...(slot.shown?.get(branch) ?? {}), ...dynamics }, slot.region.version)
  }

  private restoreFocus(slot: Slot, focused: HTMLElement | null): void {
    if (focused) {
      focused.focus()
    } else {
      this.focusAutofocus(slot)
    }
  }

  private focusAutofocus(slot: Slot): void {
    if (typeof document === "undefined") {
      return
    }

    if (slot.anchor.kind !== "range" || !slot.anchor.start.isConnected) {
      return
    }

    const range = this.rangeOf(slot)
    const holder = range.commonAncestorContainer
    const root = holder instanceof Element ? holder : holder.parentElement

    const target = root?.querySelector<HTMLElement>("[autofocus]")

    if (target && range.intersectsNode(target) && document.activeElement !== target) {
      target.focus()
    }
  }

  private partsFor(region: Region, index: number): AttributeParts | null {
    return this.manifests.partsOf(region.file, region.version, index)
  }

  private keepingPermanent<T>(slot: Slot, replacement: DocumentFragment, write: () => T): { result: T; focused: HTMLElement | null } {
    const { focused, kept } = keepPermanent(slot.anchor, replacement)
    const retained = new Set(this.index.slotsWithin(kept))

    this.index.forgetChildren(slot, retained)

    const result = write()

    this.relink(retained, kept)

    return { result, focused }
  }

  private relink(retained: Set<Slot>, kept: Element[]): void {
    for (const slot of retained) {
      this.index.relink(slot)
    }

    for (const region of this.regions()) {
      if (region.ranges.some((range) => kept.some((element) => element.contains(range.start)))) {
        this.index.relinkRegion(region)
      }
    }
  }

  private rewrite(range: Range, source: DocumentFragment, context: ScanContext): ScanResult {
    return this.insert(range, adoptedInto(source, range.startContainer), context)
  }

  private insert(range: Range, adopted: DocumentFragment, context: ScanContext): ScanResult {
    const added = [...adopted.childNodes]

    range.deleteContents()
    range.insertNode(adopted)

    return this.scanWritten(added, context)
  }

  private writeFragment(slot: Slot, fragment: DocumentFragment): HTMLElement | null {
    const range = this.rangeOf(slot)
    const adopted = adoptedInto(fragment, range.startContainer)

    const { focused } = this.keepingPermanent(slot, adopted, () => this.insert(range, adopted, { region: slot.region, slot, item: slot.item }))

    return focused
  }

  currentText(slot: Slot): string {
    return this.attributeValue(slot) ?? currentText(slot.anchor)
  }

  setText(slot: Slot, text: SlotValue): boolean {
    if (slot.anchor.kind === "element") {
      return false
    }

    let written = text

    if (slot.type === "raw_text_interpolation") {
      const whole = this.interpolate(slot, text)

      if (whole === null) {
        return false
      }

      written = whole
    }

    if (Array.isArray(written)) {
      return false
    }

    const content = written

    return this.ordered(slot, (live) => this.setText(live, text), true, () => this.writeText(slot, content))
  }

  private writeText(slot: Slot, written: string): boolean {
    if (slot.anchor.kind === "element") {
      return false
    }

    if (this.currentText(slot) === written) {
      return false
    }

    this.journal.record(slot, () => {
      const before = this.current(slot)

      return (live) => {
        this.writeContent(live, before)
      }
    })

    this.index.forgetChildren(slot)

    if (slot.anchor.kind === "content") {
      slot.anchor.element.textContent = written
    } else {
      const fragment = document.createDocumentFragment()

      fragment.append(document.createTextNode(written))

      this.rewrite(this.rangeOf(slot), fragment, { region: slot.region, slot, item: slot.item })
    }

    this.announce(slot, "value", (delegate) => delegate.valueWritten?.(slot))

    return true
  }

  private attributeValue(slot: Slot): string | null {
    const element = elementOf(slot.anchor)

    if (!element || !slot.attribute) {
      return null
    }

    return element.getAttribute(slot.attribute) ?? ""
  }

  private current(slot: Slot): string {
    return currentHTML(slot.anchor)
  }

  covers(slot: Slot, value: SlotValue): boolean {
    if (Array.isArray(value)) {
      return false
    }

    return withoutMarkers(this.current(slot)) === withoutMarkers(value) || matchesAroundPermanent(slot.anchor, value, withoutMarkers)
  }

  holds(slot: Slot, value: SlotValue | null): boolean {
    if (slot.type === "attribute_interpolation") {
      const whole = this.interpolate(slot, value)

      if (whole === null) {
        return false
      }

      return this.attributeValue(slot) === whole
    }

    if (slot.type === "raw_text_interpolation") {
      const whole = this.interpolate(slot, value)

      if (whole === null) {
        return false
      }

      return this.currentText(slot) === whole
    }

    if (Array.isArray(value)) {
      return false
    }

    const element = elementOf(slot.anchor)

    if (element && slot.attribute) {
      return element.getAttribute(slot.attribute) === value
    }

    if (value === null) {
      return false
    }

    return this.current(slot) === value || matchesAroundPermanent(slot.anchor, value)
  }

  private announce(slot: Slot, operation: SlotOperation, tell: (delegate: SlotsDelegate) => void, { key = null, item = null, previousKey = null }: { key?: string | null; item?: Item | null; previousKey?: string | null } = {}): void {
    const region = slot.region ?? null

    this.wrote = true

    for (const delegate of [...this.delegates]) {
      tell(delegate)
    }

    this.dispatch({
      file: region?.file ?? "",
      occurrence: region?.occurrence ?? 0,
      index: slot.index,
      operation,
      key,
      previousKey,
      slot,
      item,
      cause: this.cause,
    })
  }

  private announceBuilt(built: Built, cause: BuildCause): void {
    const [slot] = built.branches.length > 0 ? built.branches : built.items.map((entry) => entry.slot)
    const region = slot?.region ?? null

    for (const delegate of [...this.delegates]) {
      delegate.built?.(built)
    }

    this.dispatch({
      file: region?.file ?? "",
      occurrence: region?.occurrence ?? 0,
      index: slot?.index ?? 0,
      operation: "built",
      key: null,
      previousKey: null,
      slot: null,
      item: null,
      cause,
      built,
    })
  }

  private dispatch(detail: SlotEventDetail): void {
    if (typeof document === "undefined") {
      return
    }

    document.dispatchEvent(new CustomEvent<SlotEventDetail>(SLOT_EVENT, { detail }))
  }

  update(slot: Slot, html: string): ScanResult {
    if (this.afterWrite(slot, (live) => this.update(live, html))) {
      return { regions: [], slots: [] }
    }

    return this.outside(() => this.writeContent(slot, html))
  }

  afterWrite(slot: Slot, write: (live: Slot) => void, dropped?: () => void): boolean {
    if (this.afterPending(slot, write, dropped)) {
      return true
    }

    if (!this.busy(slot)) {
      return false
    }

    const deferred = this.journal.deferred(this.built ? this.withinBuild(write) : write)

    this.queue.add({
      places: [{ address: this.positionOf(slot), within: [] }],
      follows: false,
      ready: () => this.ready(slot),
      write: () => {
        if (connected(slot.anchor)) {
          deferred(slot)
        } else {
          dropped?.()
        }
      },
    })

    return true
  }

  afterPending(slot: Slot, write: (live: Slot) => void, dropped?: () => void): boolean {
    if (this.queue.empty) {
      return false
    }

    const place = this.placeOf(slot)

    if (!this.queue.blocks(place)) {
      return false
    }

    const keys = this.keysAround(slot)
    const deferred = this.journal.deferred(this.built ? this.withinBuild(write) : write)
    const find = () => this.index.follow(place.address)

    this.queue.add({
      places: [place],
      follows: true,
      ready: () => {
        const live = find()

        return live ? this.ready(live) : this.writing.size === 0
      },
      write: () => {
        const live = find()

        if (live && connected(live.anchor) && this.shows(live, keys)) {
          deferred(live)
        } else {
          dropped?.()
        }
      },
    })

    return true
  }

  afterRendering(region: Region, item: Item | null, write: (live: Region, item: Item | null) => void): void {
    if (this.queue.empty) {
      return
    }

    const place: Place = {
      address: { region, path: [], index: WHOLE_REGION },
      within: this.index.surroundingRegion(region).map((outer) => this.positionOf(outer)),
    }

    if (!this.queue.blocks(place)) {
      return
    }

    const keys = this.addressed(this.index.keyedAroundRegion(region))
    const itemKeys = item ? this.keysAround(item.collection) : []
    const deferred = this.journal.deferred(write)

    this.queue.add({
      places: [place],
      follows: true,
      ready: () => this.writing.size === 0 || this.index.shown(this.index.rendering(region)),
      write: () => {
        const live = this.index.rendering(region)

        if (live === region || !this.showsAll(keys, this.addressed(this.index.keyedAroundRegion(live)))) {
          return
        }

        const collection = item ? this.index.follow({ ...this.positionOf(item.collection), region: live }) : null
        const kept = (item && collection?.items.get(item.key)) ?? null

        if (!item || (collection && kept && this.shows(collection, itemKeys))) {
          deferred(live, kept)
        }
      },
    })
  }

  mustWait(inverse: Inverse): boolean {
    return this.isBusy(inverse.address) || (!this.queue.empty && this.queue.blocks(this.placeOfInverse(inverse)))
  }

  restorer(): (inverse: Inverse) => void {
    const restored = new Set<Region>()

    return ({ address, keys, restore }) => {
      const region = this.index.rendering(address.region)

      if (region !== address.region && !restored.has(region)) {
        return
      }

      const live = this.slotAt({ ...address, region })

      if (live && connected(live.anchor) && this.shows(live, keys)) {
        this.restoring(restored, () => restore(live))
      }
    }
  }

  private outside<T>(work: () => T): T {
    return this.restoring(null, () => this.queue.outside(work))
  }

  private restoring<T>(restored: Set<Region> | null, work: () => T): T {
    const previous = this.restored

    this.restored = restored

    try {
      return work()
    } finally {
      this.restored = previous
    }
  }

  afterWrites(inverses: Inverse[], write: () => void): void {
    this.queue.add({
      places: inverses.map((inverse) => this.placeOfInverse(inverse)),
      follows: true,
      ready: () => !inverses.some((inverse) => this.isBusy(inverse.address)),
      write: () => this.outside(write),
    })
  }

  keysAround(slot: Slot): ShownKey[] {
    return this.addressed(this.index.keyedAround(slot))
  }

  private addressed(keyed: Pick<Item, "collection" | "key">[]): ShownKey[] {
    return keyed.map(({ collection, key }) => ({ address: this.positionOf(collection), key }))
  }

  private shows(slot: Slot, keys: ShownKey[]): boolean {
    return this.showsAll(keys, this.keysAround(slot))
  }

  private showsAll(keys: ShownKey[], shown: ShownKey[]): boolean {
    return keys.every(({ address, key }) => shown.some((live) => live.key === key && sameSlot(live.address, address)))
  }

  private withinBuild(write: (live: Slot) => void): (live: Slot) => void {
    const cause = this.cause

    return (live) => this.building(cause, () => write(live))
  }

  private placeOf(slot: Slot): Place {
    return { address: this.positionOf(slot), within: this.index.surrounding(slot).map((outer) => this.positionOf(outer)) }
  }

  private placeOfInverse(inverse: Inverse): Place {
    const slot = this.slotAt(inverse.address)

    return slot ? this.placeOf(slot) : { address: inverse.address, within: inverse.within }
  }

  private positionOf(slot: Slot): SlotAddress {
    const path: ItemStep[] = []

    for (let item = slot.item; item; item = item.collection.item) {
      if (item.collection.type !== "keyed") {
        path.unshift({ collection: item.collection.index, key: item.key })
      }
    }

    return { region: slot.region, path, index: slot.index }
  }

  private ordered<T>(slot: Slot, later: (live: Slot) => void, queued: T, write: () => T): T {
    if (this.afterPending(slot, later)) {
      return queued
    }

    return this.outside(write)
  }

  private isBusy(address: SlotAddress): boolean {
    const slot = this.slotAt(address)

    return slot !== null && this.busy(slot)
  }

  private ready(slot: Slot): boolean {
    return !this.busy(slot) && (this.writing.size === 0 || connected(slot.anchor))
  }

  private busy(slot: Slot): boolean {
    for (const written of this.writing) {
      for (let current: Slot | null = written; current; current = current.parent) {
        if (current === slot) {
          return true
        }
      }
    }

    return false
  }

  private exclusively<T>(slot: Slot, write: () => T): T {
    this.writing.add(slot)

    try {
      return write()
    } finally {
      this.writing.delete(slot)
      this.queue.flush()
    }
  }

  private writeContent(slot: Slot, html: string): ScanResult {
    return this.exclusively(slot, () => this.replaceContent(slot, html))
  }

  private replaceContent(slot: Slot, html: string): ScanResult {
    if (this.current(slot) === html) {
      return { regions: [], slots: [] }
    }

    this.journal.record(slot, () => {
      const before = this.current(slot)

      return (live) => {
        this.writeContent(live, before)
      }
    })

    const range = this.rangeOf(slot)
    const parsed = range.createContextualFragment(html)
    const replacement = slot.anchor.kind === "element" ? parsed : adoptedInto(parsed, range.startContainer)

    if (slot.anchor.kind === "element") {
      const element = slot.anchor.element
      const parent = element.parentNode

      const { result, focused } = this.keepingPermanent(slot, replacement, () => {
        element.replaceWith(replacement)
        this.index.forget(slot)

        return parent ? this.scanWritten([...parent.childNodes], { region: slot.region, slot: slot.parent, item: slot.item }) : this.scan([])
      })

      focused?.focus()

      return result
    }

    const { result, focused } = this.keepingPermanent(slot, replacement, () => this.insert(range, replacement, { region: slot.region, slot, item: slot.item }))

    try {
      this.announce(slot, "value", (delegate) => delegate.valueWritten?.(slot))
    } finally {
      focused?.focus()
    }

    return result
  }

  updateItem(slot: Slot, key: string, html: string): ScanResult | null {
    return this.ordered(slot, (live) => this.updateItem(live, key, html), { regions: [], slots: [] }, () => this.writeItem(slot, key, html))
  }

  private writeItem(slot: Slot, key: string, html: string): ScanResult | null {
    const item = slot.items.get(key)

    if (!item) {
      return null
    }

    if (htmlOf(this.rangeOf(item)) === html) {
      return { regions: [], slots: [] }
    }

    this.journal.record(slot, () => {
      const before = htmlOf(this.rangeOf(item))

      return (live) => {
        this.writeItem(live, key, before)
      }
    })

    const range = this.rangeOf(item)
    const result = this.rewrite(range, range.createContextualFragment(html), { region: slot.region, slot, item })

    this.announce(slot, "item-updated", (delegate) => delegate.itemUpdated?.(slot, key, slot.items.get(key) ?? null), {
      key,
      item: slot.items.get(key) ?? null,
    })

    return result
  }

  setAttribute(slot: Slot, value: SlotValue | null, name = slot.attribute): boolean {
    if (!elementOf(slot.anchor) || name === null) {
      return false
    }

    let written: SlotValue | null = value

    if (slot.type === "attribute_interpolation") {
      written = this.interpolate(slot, value)

      if (written === null) {
        return false
      }
    }

    if (Array.isArray(written)) {
      return false
    }

    const attribute = written

    return this.ordered(slot, (live) => this.setAttribute(live, value, name), true, () => this.writeAttribute(slot, attribute, name))
  }

  private writeAttribute(slot: Slot, value: string | null, name: string): boolean {
    const element = elementOf(slot.anchor)

    if (!element) {
      return false
    }

    if (element.getAttribute(name) === value) {
      return true
    }

    this.journal.record(slot, () => {
      const before = element.getAttribute(name)

      return (live) => {
        this.writeAttribute(live, before, name)
      }
    })

    if (value === null) {
      element.removeAttribute(name)
    } else {
      element.setAttribute(name, value)
    }

    this.announce(slot, "attribute", (delegate) => delegate.attributeWritten?.(slot))

    return true
  }

  setBooleanAttribute(slot: Slot, present: boolean, name = slot.attribute): boolean {
    const element = elementOf(slot.anchor)

    if (!element || name === null) {
      return false
    }

    if (slot.type !== "boolean_attribute") {
      return false
    }

    return this.ordered(slot, (live) => this.setBooleanAttribute(live, present, name), true, () => this.writeBooleanAttribute(slot, present, name))
  }

  private writeBooleanAttribute(slot: Slot, present: boolean, name: string): boolean {
    const element = elementOf(slot.anchor)

    if (!element) {
      return false
    }

    if (element.hasAttribute(name) === present) {
      return true
    }

    this.journal.record(slot, () => {
      const before = element.hasAttribute(name)

      return (live) => {
        this.writeBooleanAttribute(live, before, name)
      }
    })

    element.toggleAttribute(name, present)

    if (name in element) {
      ;(element as unknown as Record<string, unknown>)[name] = present
    }

    this.announce(slot, "attribute", (delegate) => delegate.attributeWritten?.(slot))

    return true
  }

  private interpolate(slot: Slot, value: SlotValue | null): string | null {
    if (value === null) {
      return null
    }

    return interpolateParts(this.partsFor(slot.region, slot.index), value)
  }

  capture(slot: Slot): boolean {
    if (slot.branch === null) {
      return false
    }

    const key = branchKey(slot.index, slot.branch)
    const contents = this.rangeOf(slot).cloneContents()
    const captured = slot.captured ?? new Map<number, DocumentFragment>()

    captured.set(slot.branch, contents.cloneNode(true) as DocumentFragment)
    slot.captured = captured

    for (const child of descendantsOf(slot)) {
      if (child.type === "collection") {
        this.collections.keepRow(child)
      }
    }

    this.remember(slot, slot.branch, valuesIn(contents))

    return this.statics.park(slot.region, key, this.statics.blanked(contents, slot.region, (identity) => (index) => this.manifests.partsOf(identity.file, identity.version, index)), slot.provisional)
  }

  private remember(slot: Slot, branch: number, values: SlotValues): void {
    const shown = slot.shown ?? new Map<number, SlotValues>()

    shown.set(branch, values)

    slot.shown = shown
  }

  parked(file: string, key: string): DocumentFragment | null {
    return this.statics.parked(file, key)
  }

  parkedKeys(file: string): string[] {
    return this.statics.keys(file)
  }

  branchesFor(file: string, slot: number): number[] {
    return this.statics.branches(file, slot)
  }

  renderModeFor(file: string, slot?: number, version?: string): RenderMode {
    return this.statics.mode(file, slot, version)
  }

  materialize(file: string, key: string, dynamics: SlotValues = {}, version = this.statics.version(file)): DocumentFragment | null {
    if (version === null) {
      return null
    }

    return this.statics.materialize(file, key, dynamics, (index) => this.manifests.partsOf(file, version, index), version)
  }

  holdBranch(slot: Slot, branch: number | null): Promise<void> | null {
    return this.held((delegate) => delegate.holdBranch?.(slot, branch))
  }

  holdItem(slot: Slot, item: Item): Promise<void> | null {
    return this.held((delegate) => delegate.holdItem?.(slot, item))
  }

  private held(ask: (delegate: SlotsDelegate) => Promise<void> | void): Promise<void> | null {
    const holds: Promise<void>[] = []

    for (const delegate of [...this.delegates]) {
      const held = ask(delegate)

      if (held) {
        holds.push(held)
      }
    }

    if (holds.length === 0) {
      return null
    }

    return Promise.allSettled(holds).then(() => undefined)
  }

  dismissItem(slot: Slot, key: string): boolean {
    return this.ordered(slot, (live) => this.dismissItem(live, key), true, () => this.dismiss(slot, key))
  }

  private dismiss(slot: Slot, key: string): boolean {
    const item = slot.items.get(key)

    if (!item) {
      return false
    }

    const held = this.holdItem(slot, item)

    if (!held) {
      return this.removeItem(slot, key)
    }

    this.leaving.add(item)

    void held.then(() => {
      if (!this.leaving.delete(item)) {
        return
      }

      if (slot.items.get(key) === item) {
        this.removeItem(slot, key)
      }
    })

    return true
  }

  keepItem(slot: Slot, key: string): void {
    const item = slot.items.get(key)

    if (item) {
      this.leaving.delete(item)
    }

    this.afterPending(slot, (live) => this.keepItem(live, key))
  }

  isLeaving(item: Item): boolean {
    return this.leaving.has(item)
  }

  markUnsaved(item: Item): void {
    this.unsaved.add(item)
  }

  markSaved(item: Item): void {
    this.unsaved.delete(item)
  }

  isUnsaved(item: Item): boolean {
    return this.unsaved.has(item)
  }

  itemsInOrder(slot: Slot): Item[] {
    return this.collections.itemsInDocumentOrder(slot)
  }

  announceItemsMoving(slot: Slot, items: Item[]): void {
    for (const delegate of [...this.delegates]) {
      delegate.itemsMoving?.(slot, items)
    }
  }

  announceItemsMoved(slot: Slot, items: Item[]): void {
    for (const delegate of [...this.delegates]) {
      delegate.itemsMoved?.(slot, items)
    }
  }

  switchBranch(slot: Slot, branch: number | null, dynamics: SlotValues = {}): boolean {
    if (this.afterWrite(slot, (live) => this.switchBranch(live, branch, dynamics))) {
      return true
    }

    if (branch === slot.branch) {
      return false
    }

    return this.outside(() => this.building("client", () => this.exclusively(slot, () => this.swapBranch(slot, branch, dynamics))))
  }

  rebuildKeyed(slot: Slot, key: string, dynamics: SlotValues = {}): boolean {
    if (slot.type !== "keyed" || slot.anchor.kind !== "range") {
      return false
    }

    if (this.afterWrite(slot, (live) => this.rebuildKeyed(live, key, dynamics))) {
      return true
    }

    if (key === slot.key) {
      return false
    }

    return this.outside(() => this.building("client", () => this.exclusively(slot, () => this.swapKeyed(slot, key, dynamics))))
  }

  private swapKeyed(slot: Slot, key: string, dynamics: SlotValues): boolean {
    if (slot.anchor.kind !== "range") {
      return false
    }

    const fragment = this.keyedMarkup(slot, dynamics)

    if (!fragment) {
      return false
    }

    this.journal.record(slot, () => {
      const before = this.current(slot)
      const previous = slot.key

      return (live) => {
        if (live.anchor.kind === "range") {
          live.items.clear()
          live.items.set(previous ?? "", { key: previous ?? "", start: live.anchor.start, end: live.anchor.end, slots: new Map(), collection: live })
          live.anchor.start.data = keyedSlotMarker(live.index, previous ?? "")
        }

        live.key = previous

        this.writeContent(live, before)
      }
    })

    const previous = slot.key
    const held: Item = { key, start: slot.anchor.start, end: slot.anchor.end, slots: new Map(), collection: slot }
    const range = this.rangeOf(slot)
    const adopted = adoptedInto(fragment, range.startContainer)

    const { focused } = this.keepingPermanent(slot, adopted, () => {
      slot.items.clear()
      slot.items.set(key, held)

      return this.insert(range, adopted, { region: slot.region, slot, item: held })
    })

    slot.anchor.start.data = keyedSlotMarker(slot.index, key)
    slot.key = key

    try {
      this.announce(slot, "keyed", (delegate) => delegate.keyedRebuilt?.(slot, key, previous), { key, previousKey: previous })
    } finally {
      this.restoreFocus(slot, focused)
    }

    return true
  }

  private keyedMarkup(slot: Slot, dynamics: SlotValues): DocumentFragment | null {
    const parked = this.materialize(slot.region.file, itemStaticsKey(slot.index), dynamics, slot.region.version)

    if (parked) {
      for (const node of [...parked.childNodes]) {
        if (node.nodeType !== Node.COMMENT_NODE) {
          continue
        }

        const marker = branchOf((node as Comment).data.trim())

        if (marker && marker.branch === ITEM_STATICS) {
          node.remove()
        }
      }

      return parked
    }

    const fragment = document.createRange().createContextualFragment("")

    fragment.append(this.rangeOf(slot).cloneContents())

    blankSlots(fragment, true)
    blankSeeds(fragment)
    fillSlots(fragment, dynamics, false, (index) => this.partsFor(slot.region, index))

    return fragment
  }

  invalidateStale(region: Region, stale: Set<number>): void {
    const walk = (slots: SlotMap): void => {
      for (const slot of slots.values()) {
        if (slot.shown) {
          for (const values of slot.shown.values()) {
            for (const index of Object.keys(values)) {
              if (stale.has(Number(index)) || this.embedsStale(values[Number(index)], stale)) {
                delete values[Number(index)]
              }
            }
          }
        }

        if (slot.captured) {
          for (const [branch, fragment] of [...slot.captured]) {
            if (this.holdsAny(fragment, stale)) {
              slot.captured.delete(branch)
            }
          }
        }

        for (const item of slot.items.values()) {
          walk(item.slots)
        }
      }
    }

    walk(region.slots)
  }

  private embedsStale(value: SlotValue | null, stale: Set<number>): boolean {
    if (typeof value !== "string") {
      return false
    }

    for (const match of value.matchAll(/<!--\s*herb-slot:(\d+)/g)) {
      if (stale.has(Number(match[1]))) {
        return true
      }
    }

    return false
  }

  private holdsAny(fragment: DocumentFragment, stale: Set<number>): boolean {
    for (const open of slotOpeners(fragment)) {
      const index = slotOpenIndex(open.data.trim())

      if (index !== null && stale.has(index)) {
        return true
      }
    }

    for (const [, entry] of anchoredSlots(fragment)) {
      if (stale.has(entry.index)) {
        return true
      }
    }

    return false
  }

  recordBuilt(slot: Slot, item: Item): void {
    this.built?.items.push({ slot, item })
  }

  announceBranchMaterial(slot: Slot): void {
    this.outside(() => this.announce(slot, "branch-material", (delegate) => delegate.branchMaterial?.(slot), {}))
  }

  announceItemAdded(slot: Slot, key: string, item: Item | null): void {
    this.announce(slot, "item-added", (delegate) => delegate.itemAdded?.(slot, key, item), { key, item })
  }

  announceItemRemoved(slot: Slot, key: string, item: Item | null): void {
    this.announce(slot, "item-removed", (delegate) => delegate.itemRemoved?.(slot, key, item), { key, item })
  }

  announceItemRekeyed(slot: Slot, key: string, previousKey: string, item: Item | null): void {
    this.announce(slot, "item-rekeyed", (delegate) => delegate.itemRekeyed?.(slot, key, previousKey, item), { key, item, previousKey })
  }

  reconcile(slot: Slot, keys: string[]): ItemPlan {
    return this.collections.reconcile(slot, keys)
  }

  reconcileItems(slot: Slot, wanted: string[], mode: ApplyMode = "replace"): string[] {
    return this.ordered(slot, (live) => this.reconcileItems(live, wanted, mode), [], () => this.collections.reconcileItems(slot, wanted, mode))
  }

  addItem(slot: Slot, key: string, options: AddItemOptions = {}): Item | null {
    return this.ordered<Item | null>(slot, (live) => this.addItem(live, key, options), null, () => this.collections.addItem(slot, key, options))
  }

  removeItem(slot: Slot, key: string): boolean {
    return this.ordered(slot, (live) => this.removeItem(live, key), true, () => this.collections.removeItem(slot, key))
  }

  rekeyItem(slot: Slot, from: string, to: string): boolean {
    return this.ordered(slot, (live) => this.rekeyItem(live, from, to), true, () => this.collections.rekeyItem(slot, from, to))
  }
}
