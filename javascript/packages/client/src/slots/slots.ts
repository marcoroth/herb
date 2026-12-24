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
import { ElementObserver } from "../shared/element-observer"

import { applyPayload } from "./apply"

import { ancestorsOf, descendantsOf } from "./tree"
import { DEFAULT_SLOT_TYPE, ITEM_STATICS, REGION_STATICS, branchKey, branchOf, itemStaticsKey, keyedSlotMarker, parseMarker, regionOpenMarker, slotOpenIndex } from "../markup/markers"
import { adoptedInto, unwrapForeign, blankSeeds, blankSlots, unkeySlots, interpolateParts, valuesIn, withoutMarkers, fillSlots, replaceProvisional, decodedText } from "../markup/fragments"
import { anchoredSlots, connected, currentHTML, currentText, elementOf, htmlOf, innerRange, markers, outerRange, rangeOf as rangeOfAnchor, slotOpeners, withinBounds } from "../markup/anchors"
import { keepPermanent, matchesAroundPermanent, withinPermanent } from "../markup/permanent"

import type { StateManifest } from "../state/types"
import type { BindingEntry, TemplateManifest } from "./manifests"
import type { ElementObserverDelegate } from "../shared/element-observer"
import type { CollectionsDelegate } from "./collections"
import type { RegionIndexDelegate } from "./region-index"
import type { JournalDelegate } from "./journal"

import type { AddItemOptions, AttributeParts, ApplyMode, Bounds, BuildCause, Built, SlotsDelegate, ApplyOptions, ApplyReport, Item, ItemMap, ItemPlan, ItemStep, Payload, PartsResolver, Placement, Region, ScanContext, RenderMode, RevertToken, ScanResult, Slot, SlotAddress, SlotEventDetail, SlotMap, SlotOperation, SlotValue, SlotValues, StaticsIdentity, TransactionResult } from "../types"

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
  private delegates = new Set<SlotsDelegate>()
  private elements: ElementObserver | null = null
  private unobserve: (() => void) | null = null

  claim(slot: Slot): void {
    slot.claimed = true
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
    return this.building("apply", () => applyPayload(this, payload, options.items ?? "replace"))
  }

  scan(roots: Node | Node[], context?: ScanContext): ScanResult {
    return this.index.scan(roots, context)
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

  region(file: string, occurrence = 0): Region | null {
    return this.index.region(file, occurrence)
  }

  slot(file: string, index: number | string, occurrence = 0): Slot | null {
    return this.index.slot(file, index, occurrence)
  }

  regionHeldBy(holder: Slot, payload: Payload): Region | null {
    const held = this.regionsFor(payload.template).filter((region) => region.ranges.some((range) => this.contains(holder, range.start)))

    if (held.length > 0) {
      return held.find((region) => region.slot === holder) ?? held.find((region) => region.occurrence === payload.occurrence) ?? held[0]
    }

    if (holder.type !== DEFAULT_SLOT_TYPE || holder.attribute !== null || !connected(holder.anchor)) {
      return this.region(payload.template, payload.occurrence)
    }

    if (withinPermanent(holder.anchor)) {
      return null
    }

    return this.buildRegion(holder, payload)
  }

  keepRegions(bounds: Bounds): void {
    for (const region of this.regions()) {
      if (this.keeps(region) && region.ranges.some((range) => withinBounds(bounds, range.start))) {
        this.keepRegion(region)
      }
    }
  }

  renumber(fragment: DocumentFragment, replaced: Bounds | null = null): void {
    const openers = [...markers(fragment)].flatMap((marker) => {
      const parsed = marker.nodeType === Node.COMMENT_NODE ? parseMarker((marker as Comment).data.trim()) : null

      return parsed?.kind === "region-open" ? [{ comment: marker as Comment, ...parsed }] : []
    })

    const present = openers.map((opener) => opener.occurrence)
    const renumbered = new Map<string, number>()

    for (const { comment, file, version, occurrence } of openers) {
      const taken = this.takenOccurrences(file, version, replaced)

      if (!taken.includes(occurrence)) {
        continue
      }

      const identity = regionOpenMarker(file, version, occurrence)
      const free = renumbered.get(identity) ?? Math.max(...taken, ...present, ...renumbered.values()) + 1

      renumbered.set(identity, free)
      comment.data = regionOpenMarker(file, version, free)
    }
  }

  private keeps(region: Region): boolean {
    if (this.shadowed(region)) {
      return false
    }

    if (!this.parkedAt(region.file, region.version)) {
      return true
    }

    return this.unkept(region).length > 0
  }

  private unkept(region: Region): Slot[] {
    return this.slotsWithin(region.slots).filter((slot) => {
      if (!connected(slot.anchor)) {
        return false
      }

      if (slot.type === "conditional" && slot.branch !== null) {
        const key = branchKey(slot.index, slot.branch)

        return slot.provisional ? this.statics.parked(region.file, key) === null : !this.statics.evaluated(region, key)
      }

      if ((slot.type === "collection" || slot.type === "keyed") && slot.items.size > 0) {
        return this.statics.parked(region.file, itemStaticsKey(slot.index)) === null
      }

      return false
    })
  }

  private slotsWithin(slots: SlotMap): Slot[] {
    return [...slots.values()].flatMap((slot) => [slot, ...[...slot.items.values()].flatMap((item) => this.slotsWithin(item.slots))])
  }

  private contains(holder: Slot, node: Node): boolean {
    if (!node.isConnected) {
      return false
    }

    if (holder.anchor.kind === "range") {
      return withinBounds(holder.anchor, node)
    }

    return holder.anchor.element.contains(node)
  }

  private buildRegion(holder: Slot, payload: Payload): Region | null {
    const skeleton = this.regionSkeleton(payload.template, payload.version)

    if (!skeleton) {
      return null
    }

    (skeleton.firstChild as Comment).data = regionOpenMarker(payload.template, payload.version, this.freeOccurrence(payload))

    const markup = document.createElement("template")

    markup.content.append(skeleton)

    if (holder.anchor.kind === "range") {
      this.keepRegions(holder.anchor)
    }

    const result = this.update(holder, markup.innerHTML)

    return result.regions.find((region) => region.file === payload.template) ?? null
  }

  private regionSkeleton(file: string, version: string): DocumentFragment | null {
    const live = this.regionsFor(file).find((region) => region.version === version && region.ranges.length === 1 && region.ranges[0].start.isConnected)

    if (live) {
      this.keepRegion(live)
    }

    const parked = this.statics.parked(file, REGION_STATICS)

    if (!parked || !this.parkedAt(file, version)) {
      return null
    }

    return parked.cloneNode(true) as DocumentFragment
  }

  private parkedAt(file: string, version: string): boolean {
    const parked = this.statics.parked(file, REGION_STATICS)
    const open = parked?.firstChild

    if (!open || open.nodeType !== Node.COMMENT_NODE) {
      return false
    }

    const marker = parseMarker((open as Comment).data.trim())

    return marker?.kind === "region-open" && marker.version === version
  }

  private keepRegion(region: Region): void {
    const [range] = region.ranges

    if (region.ranges.length !== 1 || !range.end || !range.start.isConnected || range.start.parentNode !== range.end.parentNode) {
      return
    }

    if (!this.parkedAt(region.file, region.version)) {
      const skeleton = outerRange({ start: range.start, end: range.end }).cloneContents()

      blankSlots(skeleton, false, region, (identity) => this.partsWithin(identity))
      blankSeeds(skeleton)
      unkeySlots(skeleton)

      this.statics.push(region, REGION_STATICS, skeleton)
    }

    for (const slot of this.unkept(region)) {
      if (slot.type === "collection") {
        this.collections.keepRow(slot)
      } else if (slot.type === "keyed") {
        this.statics.park(region, itemStaticsKey(slot.index), this.blankedContents(slot))
      } else if (slot.branch !== null) {
        this.statics.park(region, branchKey(slot.index, slot.branch), this.blankedContents(slot), slot.provisional)
      }
    }
  }

  private blankedContents(slot: Slot): DocumentFragment {
    return this.statics.blanked(this.rangeOf(slot).cloneContents(), slot.region, (identity) => this.partsWithin(identity))
  }

  private partsWithin(identity: StaticsIdentity): PartsResolver {
    return (index) => this.manifests.partsOf(identity.file, identity.version, index)
  }

  private shadowed(region: Region): boolean {
    const version = this.statics.version(region.file)

    return version !== null && version !== region.version && this.takenOccurrences(region.file, version).length > 0
  }

  private takenOccurrences(file: string, version: string, replaced: Bounds | null = null): number[] {
    return this.regionsFor(file)
      .filter((region) => region.version === version)
      .filter((region) => region.ranges.some((range) => range.start.isConnected && !(replaced && withinBounds(replaced, range.start))))
      .map((region) => region.occurrence)
  }

  private freeOccurrence(payload: Payload): number {
    const taken = this.takenOccurrences(payload.template, payload.version)

    if (!taken.includes(payload.occurrence)) {
      return payload.occurrence
    }

    return Math.max(...taken) + 1
  }

  itemsFor(file: string, index: number | string, occurrence = 0): ItemMap {
    return this.index.itemsFor(file, index, occurrence)
  }

  slotInItem(file: string, collection: number | string, key: string, index: number | string, occurrence = 0): Slot | null {
    return this.index.slotInItem(file, collection, key, index, occurrence)
  }

  regionOf(slot: Slot): Region {
    return this.index.regionOf(slot)
  }

  slotAt(address: SlotAddress): Slot | null {
    return this.index.slotAt(address)
  }

  get size(): number {
    return this.index.size
  }

  prune(): number {
    return this.index.prune()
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
        this.update(live, before)

        live.branch = previous
        live.provisional = provisional
      }
    })

    this.capture(slot)

    if (branch === null) {
      this.update(slot, "")

      slot.branch = null
      slot.provisional = false

      return true
    }

    const markup = this.branchMarkup(slot, branch, dynamics)

    if (!markup) {
      return false
    }

    slot.provisional = false

    this.writeFragment(slot, markup)

    slot.branch = branch

    this.built?.branches.push(slot)
    this.focusAutofocus(slot)

    return true
  }

  private branchMarkup(slot: Slot, branch: number, dynamics: SlotValues): DocumentFragment | null {
    const markup = this.rememberedMarkup(slot, branch, dynamics)

    if (markup) {
      replaceProvisional(
        markup,
        slot.region,
        (identity, key) => (this.statics.evaluated(identity, key) ? this.materialize(identity.file, key) : null),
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

      fillSlots(copy, { ...(slot.shown?.get(branch) ?? {}), ...dynamics }, false, (index) => this.manifests.partsForFile(slot.region.file, index))

      return copy
    }

    return this.materialize(slot.region.file, branchKey(slot.index, branch), { ...(slot.shown?.get(branch) ?? {}), ...dynamics })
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

    return this.scan(added, context)
  }

  private writeFragment(slot: Slot, fragment: DocumentFragment): void {
    this.index.forgetChildren(slot)
    this.renumber(fragment, slot.anchor.kind === "range" ? slot.anchor : null)
    this.rewrite(this.rangeOf(slot), fragment, { region: slot.region, slot, item: slot.item })
    this.announce(slot, "branch", (delegate) => delegate.branchSwitched?.(slot))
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

    if (this.currentText(slot) === written) {
      return false
    }

    this.journal.record(slot, () => {
      const before = this.current(slot)

      return (live) => {
        this.update(live, before)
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
    if (this.current(slot) === html) {
      return { regions: [], slots: [] }
    }

    this.journal.record(slot, () => {
      const before = this.current(slot)

      return (live) => {
        this.update(live, before)
      }
    })

    const range = this.rangeOf(slot)
    const parsed = range.createContextualFragment(html)
    const replacement = slot.anchor.kind === "element" ? parsed : adoptedInto(parsed, range.startContainer)
    const { focused, kept } = keepPermanent(slot.anchor, replacement)
    const retained = new Set(this.index.slotsWithin(kept))

    this.index.forgetChildren(slot, retained)

    if (slot.anchor.kind === "element") {
      const element = slot.anchor.element
      const parent = element.parentNode

      element.replaceWith(replacement)
      focused?.focus()
      this.index.forget(slot)

      const result = parent ? this.scan([...parent.childNodes], { region: slot.region, slot: slot.parent, item: slot.item }) : this.scan([])

      this.relink(retained, kept)

      return result
    }

    const result = this.insert(range, replacement, { region: slot.region, slot, item: slot.item })

    this.relink(retained, kept)
    focused?.focus()
    this.announce(slot, "value", (delegate) => delegate.valueWritten?.(slot))

    return result
  }

  updateItem(slot: Slot, key: string, html: string): ScanResult | null {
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
        this.updateItem(live, key, before)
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

    return this.writeAttribute(slot, written, name)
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

    if (element.hasAttribute(name) === present) {
      return true
    }

    this.journal.record(slot, () => {
      const before = element.hasAttribute(name)

      return (live) => {
        this.setBooleanAttribute(live, before, name)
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

    if (slot.anchor.kind === "range") {
      this.keepRegions(slot.anchor)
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

  renderModeFor(file: string, slot?: number): RenderMode {
    return this.statics.mode(file, slot)
  }

  materialize(file: string, key: string, dynamics: SlotValues = {}): DocumentFragment | null {
    return this.statics.materialize(file, key, dynamics, (index) => this.manifests.partsForFile(file, index))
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
    if (branch === slot.branch) {
      return false
    }

    return this.building("client", () => this.swapBranch(slot, branch, dynamics))
  }

  rebuildKeyed(slot: Slot, key: string, dynamics: SlotValues = {}): boolean {
    if (slot.type !== "keyed" || slot.anchor.kind !== "range" || key === slot.key) {
      return false
    }

    return this.building("client", () => this.swapKeyed(slot, key, dynamics))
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
          live.anchor.start.data = keyedSlotMarker(live.index, previous)
        }

        live.key = previous

        this.update(live, before)
      }
    })

    const previous = slot.key
    const held: Item = { key, start: slot.anchor.start, end: slot.anchor.end, slots: new Map(), collection: slot }

    this.index.forgetChildren(slot)

    slot.items.clear()
    slot.items.set(key, held)

    this.rewrite(this.rangeOf(slot), fragment, { region: slot.region, slot, item: held })

    slot.anchor.start.data = keyedSlotMarker(slot.index, key)
    slot.key = key

    this.focusAutofocus(slot)
    this.announce(slot, "keyed", (delegate) => delegate.keyedRebuilt?.(slot, key, previous), { key, previousKey: previous })

    return true
  }

  private keyedMarkup(slot: Slot, dynamics: SlotValues): DocumentFragment | null {
    const parked = this.materialize(slot.region.file, itemStaticsKey(slot.index), dynamics)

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
    unkeySlots(fragment, true)
    fillSlots(fragment, dynamics, false, (index) => this.manifests.partsForFile(slot.region.file, index))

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
    this.announce(slot, "branch-material", (delegate) => delegate.branchMaterial?.(slot), {})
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
    return this.collections.reconcileItems(slot, wanted, mode)
  }

  addItem(slot: Slot, key: string, options: AddItemOptions = {}): Item | null {
    return this.collections.addItem(slot, key, options)
  }

  removeItem(slot: Slot, key: string): boolean {
    return this.collections.removeItem(slot, key)
  }

  rekeyItem(slot: Slot, from: string, to: string): boolean {
    return this.collections.rekeyItem(slot, from, to)
  }
}
