import { STATE_EVENT } from "../shared/events"
import { DEPENDENCIES_SELECTOR } from "../grammar/attributes"

import { Seeds } from "./seeds"
import { Counts } from "./counts"
import { Refresh } from "./refresh"
import { Fragments } from "./fragments"
import { ServerState } from "./server"
import { BoundInputs } from "./bound-inputs"
import { ElementObserver } from "../shared/element-observer"

import { report } from "../shared/report"
import { printValue } from "./values"
import { connected, elementOf, hostOf } from "../markup/anchors"
import { armMutationRefresh } from "../shared/mutation-refresh"
import { armOf, evaluate, matches, mentions } from "./conditions"
import { steeringFor, steeringNames } from "./refresh"
import { slotsRequest } from "../shared/slots-request"
import { TRANSITION_SELECTOR, transitionMutation } from "../shared/transitions"
import { collectionIn, scopeOf, scoped } from "./scopes"
import { declarationSpot, declared, declaredValue } from "./declarations"

import type { Slots } from "../slots/slots"
import type { Announcement, Conditional, StateBucket } from "./types"
import type { RefreshDelegate, RefreshReport } from "./refresh"
import type { StateKind, StateValue } from "./values"
import type { Built, Item, Payload, Region, Slot } from "../types"
import type { CountOptions, DeclaredState, DependencyMap, PlacedSlot, ResolvedState, ResolvedStateOptions, ScopeStore, ScopedSetOptions, SerializedState, StateChange, StateChangeDetail, StateListener, StateManifest, StateOptions, StateReport, StateScope, StateSlot, StateSnapshot, StateValues } from "./types"
import type { BindingEntry } from "../slots/manifests"

import type { SlotsDelegate } from "../types"
import type { SeedsDelegate } from "./seeds"
import type { CountsDelegate } from "./counts"
import type { BoundInputsDelegate } from "./bound-inputs"
import type { ElementObserverDelegate } from "../shared/element-observer"

const ALIAS_DEPTH = 8

export class State implements ElementObserverDelegate, SlotsDelegate, SeedsDelegate, BoundInputsDelegate, CountsDelegate {
  private readonly slots: Slots
  private readonly server: ServerState
  private readonly refetch: Refresh
  private readonly declared = new Map<string, StateManifest>()
  private readonly scoped: ScopeStore = new Map()
  private readonly announced = new WeakMap<StateScope, Map<string, Announcement>>()
  private readonly written = new WeakMap<StateBucket, Map<string, number>>()
  private readonly seeds: Seeds
  private readonly counts: Counts
  private readonly bound = new BoundInputs(this)
  private readonly options: ResolvedStateOptions
  private readonly fragments: Fragments

  private writes = 0
  private announcements = 0
  private elements: ElementObserver | null = null
  private unobserveElements: (() => void) | null = null
  private unsubscribe: (() => void) | null = null
  private disarmMutationRefresh: (() => void) | null = null

  private readonly steering: RefreshDelegate = {
    manifestFor: (region) => this.manifestFor(region),
    steeringValue: (region, name) => this.valueAt(name, scopeOf(region)),
  }

  constructor(slots: Slots, options: StateOptions = {}) {
    this.options = {
      transport: options.transport ?? ((request, signal) => this.server.fetch(request, signal)),
      debounce: options.debounce ?? 0,
      format: options.format ?? "slots",
      refetch: options.refetch ?? "auto",
      refetchDebounce: options.refetchDebounce ?? 150,
      refetchTransport: options.refetchTransport,
    }

    this.slots = slots
    this.seeds = new Seeds(this, slots)
    this.counts = new Counts(this, slots)
    this.server = new ServerState(slots, this.options)
    this.refetch = new Refresh(slots, this.steering, { transport: this.options.refetchTransport, format: this.options.format })
    this.fragments = new Fragments(slots, {
      manifestFor: (region) => this.manifestFor(region),
      placedSlots: (scope, index) => this.placedSlots(scope, index),
      writeInternal: (name, scope) => void this.setState({ [name]: true }, { scope }),
      requestBlock: (region, index) => this.fetchBlock(region, index),
      resettle: (slot) => this.settleBranch(slot),
    })
    this.disarmMutationRefresh = armMutationRefresh(() => this.refreshAfterMutation())
    this.unsubscribe = slots.subscribe(this)
  }

  refresh(): Promise<RefreshReport> {
    return this.refetch.flush()
  }

  refreshAfterMutation(): void {
    if (this.options.refetch === "off") {
      return
    }

    for (const region of this.slots.regions()) {
      const server = this.manifestFor(region)?.server

      if (!server) {
        continue
      }

      if (Object.keys(server.reads ?? {}).length > 0 || Object.keys(server.branches ?? {}).length > 0) {
        void this.refetch.request(0)

        return
      }
    }
  }

  set(key: string | SerializedState, value?: string): Promise<StateReport> {
    return this.server.set(key, value)
  }

  built(built: Built): void {
    this.settle(built)
    this.fragments.hydrated()
  }

  branchMaterial(slot: Slot): void {
    this.settleBranch(slot)
  }

  itemAdded(slot: Slot): void {
    this.counts.itemsChanged(slot)
  }

  keyedRebuilt(slot: Slot, key: string): void {
    const held = slot.items.get(key)

    if (held) {
      this.settleItem(slot, held)
    }
  }

  itemRemoved(slot: Slot): void {
    this.counts.itemsChanged(slot)
  }

  get(key: string): string | undefined {
    return this.server.get(key)
  }

  all(): SerializedState {
    return this.server.all()
  }

  names(): string[] {
    return this.server.names()
  }

  slotsFor(key: string): StateSlot[] {
    return this.server.slotsFor(key)
  }

  migrateRegion(from: Region, to: Region, options: { except?: string[] } = {}): void {
    const values = this.scoped.get(from)

    if (values) {
      this.scoped.delete(from)
      this.scoped.set(to, values)
    }

    this.seeds.migrateRegion(from, to)
    this.counts.migrateRegion(from, to)

    for (const name of options.except ?? []) {
      if (values) {
        for (const bucket of values.values()) {
          bucket.delete(name)
        }
      }

      this.seeds.forget(to, name)
    }
  }

  resettle(region: Region): void {
    const manifest = this.manifestFor(region)

    if (manifest) {
      for (const indices of Object.values(manifest.reads)) {
        for (const index of indices) {
          const slot = region.slots.get(index)

          if (slot) {
            this.slots.claim(slot)
          }
        }
      }
    }

    for (const slot of region.slots.values()) {
      this.settleBranch(slot)

      for (const item of slot.items.values()) {
        this.settleItem(slot, item)
      }
    }
  }

  settle(built: Built): void {
    for (const slot of built.branches) {
      this.settleBranch(slot)
    }

    for (const { slot, item } of built.items) {
      this.settleItem(slot, item)
    }
  }

  adopt(root: ParentNode = document): number {
    const templates = [...root.querySelectorAll<HTMLTemplateElement>(DEPENDENCIES_SELECTOR)]

    for (const template of templates) {
      this.merge(template.content.textContent ?? template.textContent ?? "")
      template.remove()
    }

    if (templates.length > 0) {
      this.fragments.hydrated()
    }

    return templates.length
  }

  observe(root: Node = document.documentElement, elements?: ElementObserver): void {
    if (typeof document === "undefined") {
      return
    }

    this.unsubscribe ??= this.slots.subscribe(this)

    this.bound.observe()

    this.unobserveElements?.()

    this.elements = elements ?? new ElementObserver()
    this.unobserveElements = this.elements.add(this)

    this.elements.observe(root)
  }

  nodesAdded(nodes: Node[]): void {
    for (const node of nodes) {
      if (!(node instanceof Element)) {
        continue
      }

      if (node.matches(DEPENDENCIES_SELECTOR) || node.querySelector(DEPENDENCIES_SELECTOR)) {
        this.adopt()

        return
      }
    }
  }

  disconnect(): void {
    this.unobserveElements?.()
    this.unobserveElements = null
    this.elements = null

    this.unsubscribe?.()
    this.unsubscribe = null

    this.disarmMutationRefresh?.()
    this.disarmMutationRefresh = null
    this.refetch.stop()
    this.fragments.disconnect()

    if (typeof document === "undefined") {
      return
    }

    this.bound.disconnect()
  }

  private write(slot: Slot, value: string): boolean {
    if (elementOf(slot.anchor) && slot.attribute) {
      return this.slots.setAttribute(slot, value)
    }

    return this.slots.setText(slot, value)
  }

  private merge(json: string): void {
    if (!json.trim()) {
      return
    }

    let map: DependencyMap

    try {
      map = JSON.parse(json) as DependencyMap
    } catch {
      return
    }

    this.server.adopt(map)

    for (const [file, manifest] of Object.entries(map.states ?? {})) {
      this.declared.set(file, manifest)
    }
  }

  refusedRegion(element: Element): Region | null {
    for (const placement of this.slots.placements(element)) {
      if (!this.manifestFor(placement.region)) {
        return placement.region
      }
    }

    return null
  }

  manifestFor(region: Region): StateManifest | null {
    const manifest = this.slots.statesFor(region.file, region.version) ?? this.declared.get(region.file)

    if (!manifest || manifest.version !== region.version) {
      return null
    }

    return manifest
  }

  scopeFor(target: Element | StateScope, name?: string): StateScope | null {
    if (!(target instanceof Element)) {
      if (!name || !target.item) {
        return target
      }

      const manifest = this.manifestFor(target.region)

      if (!manifest) {
        return target
      }

      const collection = target.item.collection.index

      let declaration: DeclaredState | null = null

      if (collection !== null) {
        declaration = declared(manifest, name, collection)
      }

      if (declaration !== null && declaration.scope === collection) {
        return target
      }

      if (declared(manifest, name, null) !== null) {
        return { region: target.region, item: null }
      }

      return target
    }

    const placed = new Map(this.slots.placements(target).map((placement) => [placement.region, placement]))
    const enclosing = this.slots.regions().filter((region) => placed.has(region))
    const ordered = enclosing.some((region) => this.slots.bindingsFor(region) !== null) ? [...enclosing].reverse() : enclosing

    for (const region of ordered) {
      const placement = placed.get(region)

      if (!placement) {
        continue
      }

      const manifest = this.manifestFor(region)

      if (!manifest) {
        continue
      }

      let item = placement.item

      while (item) {
        if (!name || declared(manifest, name, item.collection.index) !== null) {
          return scopeOf(region, item)
        }

        item = item.collection.item
      }

      if (!name || declared(manifest, name, null) !== null) {
        return scopeOf(region)
      }
    }

    return null
  }

  declaredStates(scope: StateScope): DeclaredState[] {
    const manifest = this.manifestFor(scope.region)
    if (!manifest) {
      return []
    }

    const collection = collectionIn(scope)

    return manifest.declarations.filter((declaration) =>
      declaration.scope === "region" || (collection !== null && declaration.scope === collection),
    )
  }

  getState(name: string, options: ScopedSetOptions = {}): StateValue {
    const resolved = this.scope(options.scope, name)
    if (!resolved) {
      return null
    }

    return this.valueAt(name, resolved)
  }

  setState(values: StateValues, options: ScopedSetOptions = {}): boolean {
    return this.setStateAt((this.writes += 1), values, options)
  }

  private setStateAt(order: number, values: StateValues, options: ScopedSetOptions): boolean {
    return this.slots.building("client", () => this.writeState(order, values, options))
  }

  private writeState(order: number, values: StateValues, options: ScopedSetOptions): boolean {
    const names = Object.keys(values)
    if (names.length === 0) {
      return false
    }

    const resolved = this.scope(options.scope, names[0])

    if (!resolved) {
      this.reportUnknown(names[0], null)

      return false
    }

    const manifest = this.manifestFor(resolved.region)

    if (!manifest) {
      report({
        template: resolved.region.file,
        message: `the page was rendered by a different version of \`${resolved.region.file}\`, so its states cannot be resolved`,
        code: "herb-stale-version",
        severity: "warning",
        suggestion: "reload the page",
      })

      return false
    }

    const forwarded = new Map<StateScope, StateValues>()
    const writes: StateValues = {}

    for (const name of names) {
      const alias = this.resolveState(this.scopeFor(resolved, name) ?? resolved, name)

      if (alias.scope.region === resolved.region) {
        writes[name] = values[name]

        continue
      }

      const bucket = forwarded.get(alias.scope) ?? {}

      bucket[alias.name] = values[name]
      forwarded.set(alias.scope, bucket)
    }

    let outcome = true

    for (const [scope, bucket] of forwarded) {
      outcome = this.setStateAt(order, bucket, { scope }) && outcome
    }

    const own = Object.keys(writes)

    if (own.length === 0) {
      return outcome
    }

    const previous = new Map<string, StateValue>()
    const scopes = new Map<string, StateScope>()
    const groups = new Map<StateScope, string[]>()

    for (const name of own) {
      const target = this.scopeFor(resolved, name) ?? resolved
      const declaration = this.declaration(manifest, target, name)

      if (declaration === null) {
        this.reportUnknown(name, resolved)

        return false
      }

      if (declaration.derived) {
        report({
          template: resolved.region.file,
          message: `\`${name}\` is derived from \`${declaration.default}\`, so it cannot be written. Write the states it reads.`,
          code: "herb-state-derived",
          severity: "error",
          value: name,
        })

        return false
      }

      if (declaration.count) {
        report({
          template: resolved.region.file,
          message: `\`${name}\` is counted from the template's loop, so it cannot be written. Write the item states its condition reads.`,
          code: "herb-state-counted",
          severity: "error",
          value: name,
        })

        return false
      }

      groups.set(target, [...(groups.get(target) ?? []), name])
      scopes.set(name, target)
      previous.set(name, this.valueAt(name, target))
    }

    const dependents = new Map<StateScope, StateSnapshot[]>()

    for (const [scope, grouped] of groups) {
      dependents.set(scope, this.derivedDependents(manifest, scope, grouped).map((name) => ({ name, previous: this.valueAt(name, scope) })))
    }

    const regionScope = scopeOf(resolved.region)
    const counted = this.counts.declarationsIn(manifest).map((declaration) => ({ name: declaration.name, previous: this.valueAt(declaration.name, regionScope) }))
    const countDependents = this.derivedDependents(manifest, regionScope, counted.map((entry) => entry.name)).map((name) => ({ name, previous: this.valueAt(name, regionScope) }))

    const began = this.announcements
    const snapshots = this.snapshotBound([...groups.keys(), regionScope])

    for (const [scope, grouped] of groups) {
      this.carry(order, scope, Object.fromEntries(grouped.map((name) => [name, writes[name]])))
    }

    for (const [name, value] of Object.entries(writes)) {
      const target = scopes.get(name) ?? resolved

      if (this.overtaken(order, target, name)) {
        continue
      }

      this.store(order, target, name, value)
      this.writeValueSlots(manifest, target, name)
    }

    const recomputedBy = new Map<StateScope, string[]>()

    for (const [scope, grouped] of groups) {
      const recomputed: string[] = []

      recomputedBy.set(scope, recomputed)

      for (const dependent of dependents.get(scope) ?? []) {
        const value = this.valueAt(dependent.name, scope)

        if (value === dependent.previous) {
          continue
        }

        recomputed.push(dependent.name)
        this.writeValueSlots(manifest, scope, dependent.name)
      }

      const changed = [...grouped, ...recomputed]

      this.invalidateStaleReads(manifest, scope, changed)
      this.writeConditionals(manifest, scope, changed)
      this.writePresence(manifest, scope, changed)
      this.writeComputed(manifest, scope, changed)
    }

    const recounted: string[] = []

    for (const entry of [...counted, ...countDependents]) {
      const value = this.valueAt(entry.name, regionScope)

      if (value === entry.previous) {
        continue
      }

      recounted.push(entry.name)
      this.writeValueSlots(manifest, regionScope, entry.name)
    }

    if (recounted.length > 0) {
      this.invalidateStaleReads(manifest, regionScope, recounted)
      this.writeConditionals(manifest, regionScope, recounted)
      this.writePresence(manifest, regionScope, recounted)
      this.writeComputed(manifest, regionScope, recounted)
    }

    for (const [name, value] of Object.entries(writes)) {
      const target = scopes.get(name) ?? resolved

      if (!this.overtaken(order, target, name)) {
        this.announceState(target, name, value, previous.get(name) ?? null)
      }
    }

    for (const [scope, list] of dependents) {
      for (const dependent of list) {
        this.announceChange(began, scope, dependent.name, dependent.previous)
      }
    }

    for (const entry of [...counted, ...countDependents]) {
      this.announceChange(began, regionScope, entry.name, entry.previous)
    }

    const changed = own.filter((name) => {
      const value = this.valueAt(name, scopes.get(name) ?? resolved)

      return value !== (previous.get(name) ?? null)
    })

    for (const [scope, grouped] of groups) {
      this.propagateToBound(scope, [...grouped, ...(recomputedBy.get(scope) ?? [])], snapshots, began)
    }

    if (recounted.length > 0) {
      this.propagateToBound(regionScope, recounted, snapshots, began)
    }

    if (changed.length > 0) {
      this.requestReadRefetch(manifest, regionScope, changed)
    }

    return outcome
  }

  resolveState(at: StateScope, name: string): ResolvedState {
    let scope = this.scopeFor(at, name) ?? at
    let key = name

    for (let depth = 0; depth < ALIAS_DEPTH; depth += 1) {
      if (scope.item !== null) {
        break
      }

      const region = scope.region
      const parent = region.parent
      const target = this.slots.bindingsFor(region)?.states[key]

      if (!parent || !target || !this.manifestFor(parent)) {
        break
      }

      const above = scopeOf(parent, region.item)

      scope = this.scopeFor(above, target) ?? above
      key = target
    }

    return { scope, name: key }
  }

  private boundChildren(scope: StateScope): Array<{ region: Region; binding: BindingEntry }> {
    const found: Array<{ region: Region; binding: BindingEntry }> = []

    for (const region of this.slots.regions()) {
      if (region.parent !== scope.region) {
        continue
      }

      if (scope.item !== null && region.item !== scope.item) {
        continue
      }

      const binding = this.slots.bindingsFor(region)

      if (binding) {
        found.push({ region, binding })
      }
    }

    return found
  }

  private snapshotBound(scopes: Iterable<StateScope>): Map<Region, Map<string, StateValue>> {
    const snapshots = new Map<Region, Map<string, StateValue>>()

    const visit = (scope: StateScope): void => {
      for (const { region, binding } of this.boundChildren(scope)) {
        if (snapshots.has(region)) {
          continue
        }

        const manifest = this.manifestFor(region)

        if (!manifest) {
          continue
        }

        const childScope = scopeOf(region)
        const names = Object.keys(binding.states)
        const held = new Map<string, StateValue>()

        for (const name of [...names, ...this.derivedDependents(manifest, childScope, names)]) {
          held.set(name, this.valueAt(name, childScope))
        }

        snapshots.set(region, held)
        visit(childScope)
      }
    }

    for (const scope of scopes) {
      visit(scope)
    }

    return snapshots
  }

  private propagateToBound(scope: StateScope, changed: string[], snapshots: Map<Region, Map<string, StateValue>>, began: number): void {
    for (const { region, binding } of this.boundChildren(scope)) {
      const names = Object.entries(binding.states)
        .filter(([, parent]) => changed.includes(parent))
        .map(([child]) => child)

      if (names.length === 0) {
        continue
      }

      const manifest = this.manifestFor(region)

      if (!manifest) {
        continue
      }

      const childScope = scopeOf(region)
      const before = snapshots.get(region) ?? new Map<string, StateValue>()
      const recomputed: string[] = []

      for (const name of names) {
        this.writeValueSlots(manifest, childScope, name)
      }

      for (const dependent of this.derivedDependents(manifest, childScope, names)) {
        const value = this.valueAt(dependent, childScope)

        if (value === before.get(dependent)) {
          continue
        }

        recomputed.push(dependent)
        this.writeValueSlots(manifest, childScope, dependent)
      }

      const all = [...names, ...recomputed]

      this.invalidateStaleReads(manifest, childScope, all)
      this.writeConditionals(manifest, childScope, all)
      this.writePresence(manifest, childScope, all)
      this.writeComputed(manifest, childScope, all)

      for (const name of all) {
        if (this.announcedSince(began, childScope, name)) {
          this.announceChange(began, childScope, name, null)
        } else {
          this.announceState(childScope, name, this.valueAt(name, childScope), before.get(name) ?? null)
        }
      }

      this.propagateToBound(childScope, all, snapshots, began)
      this.requestReadRefetch(manifest, childScope, all)
    }
  }

  private async fetchBlock(region: Region, index: number): Promise<RefreshReport> {
    const steering = this.blockSteering(region)
    const address = { template: region.file, index }

    let payload: Payload | null

    try {
      if (this.options.refetchTransport) {
        payload = await this.options.refetchTransport(steering, new AbortController().signal, address)
      } else {
        payload = await slotsRequest(window.location.href, { format: this.options.format, state: steering, block: index })
      }
    } catch {
      return { applied: 0, deferred: 0, stale: false, failed: true }
    }

    if (!payload) {
      return { applied: 0, deferred: 0, stale: false, failed: true }
    }

    let report!: ReturnType<Slots["apply"]>

    const slot = region.slots.get(index)
    const root = (slot && hostOf(slot.anchor)) || document

    await transitionMutation(() => {
      report = this.slots.apply(payload)
    }, root)

    return { applied: report.applied, deferred: report.deferred.length, stale: false, failed: false }
  }

  private blockSteering(region: Region): Record<string, Record<string, unknown>> {
    return steeringFor(this.slots.regionsFor(region.file), this.steering)
  }

  private invalidateStaleReads(manifest: StateManifest, scope: StateScope, names: string[]): void {
    const reads = manifest.server?.reads ?? {}
    const stale = new Set(names.flatMap((name) => (reads[name] ?? []).map((read) => read.index)))

    if (stale.size > 0) {
      this.slots.invalidateStale(scope.region, stale)
    }
  }

  private requestReadRefetch(manifest: StateManifest, scope: StateScope, names: string[]): void {
    if (this.options.refetch !== "auto") {
      return
    }

    const reads = manifest.server?.reads ?? {}
    const stale = new Set(names.flatMap((name) => (reads[name] ?? []).map((read) => read.index)))

    const branches = manifest.server?.branches ?? {}

    for (const [conditionalKey, entries] of Object.entries(branches)) {
      const conditional = manifest.conditionals[conditionalKey]

      if (!conditional) {
        continue
      }

      const placements = this.placedSlots(scope, Number(conditionalKey))

      if (placements.length === 0 || placements.some((placed) => this.targetBranch(conditional, placed.scope) === 0)) {
        continue
      }

      for (const entry of entries) {
        stale.delete(entry.index)
      }
    }

    if (stale.size === 0) {
      if (this.steersServer(manifest, scope, names)) {
        void this.refetch.request(this.options.refetchDebounce).then((outcome) => this.fragments.settle(outcome))
      }

      return
    }

    this.fragments.showFallbacks(manifest, scope, stale, names)

    void this.refetch.request(this.options.refetchDebounce).then((outcome) => this.fragments.settle(outcome))
  }

  private steersServer(manifest: StateManifest, scope: StateScope, names: string[]): boolean {
    if (scope.item !== null || this.slots.renderModeFor(scope.region.file, undefined, scope.region.version) !== "server") {
      return false
    }

    const steering = steeringNames(manifest)
    const internal = new Set(Object.values(manifest.fragments ?? {}).map((fragment) => fragment.state))
    const steered = names.filter((name) => steering.has(name) && !internal.has(name))

    if (steered.length === 0) {
      return false
    }

    return Object.values(manifest.conditionals).some((conditional) => conditional.arms.some((arm) => mentions(armOf(arm).condition, steered)))
  }

  toggle(name: string, options: ScopedSetOptions = {}): boolean {
    this.requireKind(name, options, "boolean", "toggle")

    const current = this.getState(name, options)

    return this.setState({ [name]: current !== true }, options)
  }

  increment(name: string, options: CountOptions = {}): boolean {
    this.requireKind(name, options, "integer", "increment")

    const current = this.getState(name, options)

    let base = 0

    if (typeof current === "number") {
      base = current
    }

    return this.setState({ [name]: base + (options.by ?? 1) }, options)
  }

  decrement(name: string, options: CountOptions = {}): boolean {
    return this.increment(name, { ...options, by: -(options.by ?? 1) })
  }

  reset(name: string, options: ScopedSetOptions = {}): boolean {
    const resolved = this.scope(options.scope, name)
    if (!resolved) {
      return false
    }

    const seeded = this.seeds.held(resolved, name)

    return this.setState({ [name]: seeded ?? this.defaultOf(name, resolved) }, options)
  }

  on(name: string, listener: StateListener, options: ScopedSetOptions = {}): () => void {
    let scope: StateScope | null = null

    if (options.scope) {
      scope = this.scope(options.scope, name)
    }

    const handler = (event: Event): void => {
      const detail = (event as CustomEvent<StateChangeDetail>).detail
      if (detail.name !== name) {
        return
      }

      if (scope) {
        if (detail.file !== scope.region.file || detail.occurrence !== scope.region.occurrence) {
          return
        }

        if ((scope.item?.key ?? null) !== detail.key) {
          return
        }
      }

      listener(detail.value, detail.previous)
    }

    document.addEventListener(STATE_EVENT, handler)

    return () => document.removeEventListener(STATE_EVENT, handler)
  }

  private reportUnknown(name: string, scope: StateScope | null): void {
    let known: string[] = []

    if (scope) {
      known = this.declaredStates(scope).map((declaration) => declaration.name)
    }

    let listed = "no scope on this page declares it"

    if (known.length > 0) {
      listed = `the states in scope are ${known.join(", ")}`
    }

    report({
      template: scope?.region.file ?? this.slots.regions()[0]?.file ?? "",
      message: `nothing here declares the state \`${name}\`; ${listed}`,
      code: "herb-unknown-state",
      severity: "error",
      value: name,
    })
  }

  private scope(scope: StateScope | Element | undefined, name: string): StateScope | null {
    if (scope) {
      return this.scopeFor(scope, name)
    }

    for (const region of this.slots.regions()) {
      const manifest = this.manifestFor(region)

      if (manifest && declared(manifest, name, null) !== null) {
        return scopeOf(region)
      }
    }

    for (const region of this.slots.regions()) {
      if (this.declared.has(region.file) && !this.manifestFor(region)) {
        return scopeOf(region)
      }
    }

    return null
  }

  declarationFor(manifest: StateManifest, scope: StateScope, name: string): DeclaredState | null {
    return this.declaration(manifest, scope, name)
  }

  private declaration(manifest: StateManifest, scope: StateScope, name: string): DeclaredState | null {
    const collection = collectionIn(scope)

    return declared(manifest, name, collection)
  }

  private requireKind(name: string, options: ScopedSetOptions, kind: StateKind, operation: string): void {
    const resolved = this.scope(options.scope, name)

    if (!resolved) {
      return
    }

    const declaration = this.declarationIn(resolved, name)

    if (declaration && declaration.kind !== kind && declaration.kind !== "seeded") {
      let suggestion = `use set with a ${kind} value`

      if (kind === "boolean") {
        suggestion = "set a value instead, or declare a boolean flag"
      }

      report({
        template: resolved.region.file,
        message: `${operation} on \`${name}\` did nothing, because \`${name}\` is a ${declaration.kind} and ${operation} needs a ${kind}`,
        code: "herb-state-type",
        severity: "error",
        value: name,
        suggestion,
        ...declarationSpot(declaration),
      })
      throw new TypeError(`${operation} needs a ${kind} state, and \`${name}\` is declared as ${declaration.kind}`)
    }
  }

  valueAt(name: string, at: StateScope): StateValue {
    const { scope, name: key } = this.resolveState(at, name)
    const declaration = this.declarationIn(scope, key)

    if (declaration?.count) {
      return this.counts.countFor(declaration, scope)
    }

    if (declaration?.derived) {
      return this.deriveValue(declaration, scope)
    }

    const stored = this.scoped.get(scope.region)?.get(scope.item?.key ?? "")?.get(key)

    if (stored !== undefined) {
      return stored
    }

    const seeded = this.seeds.valueFor(key, scope)

    if (seeded !== undefined) {
      return seeded
    }

    return this.defaultOf(key, scope)
  }

  private deriveValue(declaration: DeclaredState, scope: StateScope): StateValue {
    const entry = declaration.derived

    if (entry === undefined || entry === null) {
      return null
    }

    if (declaration.kind !== "boolean" && Array.isArray(entry) && entry.length === 2 && entry[1] === null) {
      return this.valueAt(entry[0], scope)
    }

    return evaluate(entry, (name) => this.valueAt(name, scope))
  }

  derivedDependents(manifest: StateManifest, scope: StateScope, written: string[]): string[] {
    const collection = collectionIn(scope)
    const changed = new Set(written)
    const dependents: string[] = []

    for (const declaration of manifest.declarations) {
      if (!declaration.derived) {
        continue
      }

      let matches = declaration.scope === "region"

      if (collection !== null) {
        matches = declaration.scope === collection
      }

      if (!matches) {
        continue
      }

      if (!mentions(declaration.derived, [...changed])) {
        continue
      }

      dependents.push(declaration.name)
      changed.add(declaration.name)
    }

    return dependents
  }

  private defaultOf(name: string, scope: StateScope): StateValue {
    const declaration = this.declarationIn(scope, name)

    if (!declaration) {
      return null
    }

    const parsed = declaredValue(declaration)

    if (parsed === undefined) {
      return null
    }

    return parsed
  }

  declares(scope: StateScope, name: string): boolean {
    const resolved = this.resolveState(scope, name)

    return this.declarationIn(resolved.scope, resolved.name) !== null
  }

  private declarationIn(scope: StateScope, name: string): DeclaredState | null {
    const manifest = this.manifestFor(scope.region)

    if (!manifest) {
      return null
    }

    return this.declaration(manifest, scope, name)
  }

  private store(order: number, scope: StateScope, name: string, value: StateValue): void {
    this.seeds.valueFor(name, scope)

    const bucket = scoped(this.scoped, scope)
    const written = this.written.get(bucket) ?? new Map<string, number>()

    bucket.set(name, value)
    written.set(name, order)

    this.written.set(bucket, written)
  }

  private overtaken(order: number, scope: StateScope, name: string): boolean {
    return (this.written.get(scoped(this.scoped, scope))?.get(name) ?? 0) > order
  }

  private carry(order: number, scope: StateScope, values: StateValues): void {
    this.slots.afterRendering(scope.region, scope.item, (region, item) => {
      this.setStateAt(order, values, { scope: scopeOf(region, item) })
    })
  }

  private scopeAt(slot: Slot, scope: StateScope): StateScope {
    return scopeOf(slot.region, scope.item ? slot.item : null)
  }

  private whenPlaced(placed: PlacedSlot, write: (placed: PlacedSlot) => void): void {
    if (!this.slots.afterPending(placed.slot, (live) => write({ slot: live, scope: this.scopeAt(live, placed.scope) }))) {
      write(placed)
    }
  }

  private departing(placed: PlacedSlot, manifest: StateManifest): boolean {
    for (let ancestor = placed.slot.parent; ancestor; ancestor = ancestor.parent) {
      const conditional = manifest.conditionals[String(ancestor.index)]

      if (!conditional || ancestor.branch === null) {
        continue
      }

      if (this.targetBranch(conditional, placed.scope) !== ancestor.branch) {
        if (this.fragments.holding(ancestor)) {
          continue
        }

        return true
      }
    }

    return false
  }

  private writeValueSlots(manifest: StateManifest, scope: StateScope, name: string): void {
    const computed = manifest.computed ?? {}

    for (const index of manifest.reads[name] ?? []) {
      if (computed[String(index)]) {
        continue
      }

      for (const found of this.placedSlots(scope, index)) {
        this.whenPlaced(found, (placed) => {
          if (placed.slot.type === "boolean_attribute" || this.departing(placed, manifest)) {
            return
          }

          this.write(placed.slot, printValue(this.valueAt(name, placed.scope)))
          this.slots.claim(placed.slot)
        })
      }
    }
  }

  private writePresence(manifest: StateManifest, scope: StateScope, changed: string[]): void {
    for (const [indexKey, entry] of Object.entries(manifest.presence ?? {})) {
      if (!mentions(entry, changed)) {
        continue
      }

      for (const found of this.placedSlots(scope, Number(indexKey))) {
        this.whenPlaced(found, (placed) => {
          if (this.departing(placed, manifest)) {
            return
          }

          const present = matches(entry, (name) => this.valueAt(name, placed.scope))

          this.slots.setBooleanAttribute(placed.slot, present)
          this.slots.claim(placed.slot)
        })
      }
    }
  }

  private writeComputed(manifest: StateManifest, scope: StateScope, changed: string[]): void {
    for (const [indexKey, entry] of Object.entries(manifest.computed ?? {})) {
      if (!mentions(entry, changed)) {
        continue
      }

      for (const found of this.placedSlots(scope, Number(indexKey))) {
        this.whenPlaced(found, (placed) => {
          if (this.departing(placed, manifest)) {
            return
          }

          this.write(placed.slot, printValue(evaluate(entry, (name) => this.valueAt(name, placed.scope))))
          this.slots.claim(placed.slot)
        })
      }
    }
  }

  private writeConditionals(manifest: StateManifest, scope: StateScope, changed: string[]): void {
    for (const [indexKey, conditional] of Object.entries(manifest.conditionals)) {
      if (!conditional.arms.some((arm) => mentions(armOf(arm).condition, changed))) {
        continue
      }

      for (const found of this.placedSlots(scope, Number(indexKey))) {
        this.whenPlaced(found, (placed) => this.showBranch(conditional, placed, scope.region.file))
      }
    }
  }

  private showBranch(conditional: Conditional, { slot, scope }: PlacedSlot, file: string): void {
    if (this.fragments.holding(slot)) {
      return
    }

    const resolve = (live: Slot) => this.targetBranch(conditional, this.scopeAt(live, scope))
    const target = resolve(slot)

    this.slots.claim(slot)

    if (slot.branch === target) {
      return
    }

    const held = this.slots.holdBranch(slot, target)

    if (held) {
      void held.then(() => {
        if (connected(slot.anchor)) {
          this.switchTo(slot, resolve, file)
        }
      })

      return
    }

    this.switchTo(slot, resolve, file)
  }

  private switchTo(slot: Slot, resolve: (slot: Slot) => number | null, file: string): void {
    if (this.slots.afterWrite(slot, (live) => this.switchTo(live, resolve, file))) {
      return
    }

    const target = resolve(slot)

    if (slot.branch === target) {
      return
    }

    const host = hostOf(slot.anchor)

    if (host?.querySelector(TRANSITION_SELECTOR)) {
      void transitionMutation(() => {
        const current = resolve(slot)

        if (slot.branch === current) {
          return
        }

        if (!this.slots.switchBranch(slot, current) && slot.branch !== current && this.options.refetch !== "off") {
          void this.refetch.request(this.options.refetchDebounce).then((outcome) => this.fragments.settle(outcome))
        }
      }, host)

      return
    }

    if (this.slots.switchBranch(slot, target) || slot.branch === target) {
      return
    }

    if (this.options.refetch !== "off") {
      void this.refetch.request(this.options.refetchDebounce).then((outcome) => this.fragments.settle(outcome))

      return
    }

    report({
      template: file,
      element: host,
      message: `branch ${target ?? "else"} of slot ${slot.index} was never parked, so it cannot be shown`,
      code: "herb-no-parked-branch",
      severity: "warning",
      suggestion: "the template renders in server mode; compile it with `herb:slots client`, or leave `refetch` on to pull the branch from the server",
    })
  }

  private targetBranch(conditional: Conditional, scope: StateScope): number | null {
    const valueOf = (name: string) => this.valueAt(name, scope)

    for (const entry of conditional.arms) {
      const arm = armOf(entry)

      if (matches(arm.condition, valueOf)) {
        return arm.branch
      }
    }

    return conditional.else
  }

  resetBound(form: HTMLFormElement): void {
    this.bound.resetForm(form)
  }

  attributeWritten(slot: Slot): void {
    this.bound.slotWritten(slot)
  }

  countsChanged(manifest: StateManifest, scope: StateScope, changes: StateChange[]): void {
    for (const entry of changes) {
      this.writeValueSlots(manifest, scope, entry.name)
    }

    const names = changes.map((entry) => entry.name)

    this.writeConditionals(manifest, scope, names)
    this.writePresence(manifest, scope, names)
    this.writeComputed(manifest, scope, names)

    for (const entry of changes) {
      this.announceState(scope, entry.name, entry.value, entry.previous)
    }
  }

  scopedSlots(scope: StateScope, index: number): Slot[] {
    return this.placedSlots(scope, index).map((placed) => placed.slot)
  }

  private placedSlots(scope: StateScope, index: number): PlacedSlot[] {
    if (scope.item) {
      const slot = scope.item.slots.get(index)

      if (!slot) {
        return []
      }

      return [{ slot, scope }]
    }

    const region = scope.region.slots.get(index)

    if (region) {
      return [{ slot: region, scope }]
    }

    const found: PlacedSlot[] = []

    for (const candidate of scope.region.slots.values()) {
      if (candidate.type !== "collection") {
        continue
      }

      for (const item of candidate.items.values()) {
        const slot = item.slots.get(index)

        if (slot) {
          found.push({ slot, scope: { region: scope.region, item } })
        }
      }
    }

    return found
  }

  private announcedSince(began: number, scope: StateScope, name: string): Announcement | null {
    const last = this.announced.get(scopeOf(scope.region, scope.item))?.get(name)

    return last && last.position > began ? last : null
  }

  private announceChange(began: number, scope: StateScope, name: string, previous: StateValue): void {
    const announced = this.announcedSince(began, scope, name)
    const last = announced ? announced.value : previous
    const value = this.valueAt(name, scope)

    if (value !== last) {
      this.announceState(scope, name, value, last)
    }
  }

  private announceState(scope: StateScope, name: string, value: StateValue, previous: StateValue): void {
    const at = scopeOf(scope.region, scope.item)
    const announced = this.announced.get(at) ?? new Map<string, Announcement>()

    this.announcements += 1
    announced.set(name, { value, position: this.announcements })
    this.announced.set(at, announced)

    if (typeof document === "undefined") {
      return
    }

    document.dispatchEvent(
      new CustomEvent<StateChangeDetail>(STATE_EVENT, {
        detail: {
          name,
          value,
          previous,
          file: scope.region.file,
          occurrence: scope.region.occurrence,
          key: scope.item?.key ?? null,
        },
      }),
    )
  }

  itemRekeyed(slot: Slot, key: string, previousKey: string): void {
    const region = this.slots.regionOf(slot)

    if (!region) {
      return
    }

    const buckets = this.scoped.get(region)
    const bucket = buckets?.get(previousKey)

    if (buckets && bucket) {
      buckets.delete(previousKey)
      buckets.set(key, bucket)
    }

    this.seeds.migrate(region, previousKey, key)
  }

  private settleBranch(slot: Slot): void {
    const region = this.slots.regionOf(slot)

    if (!region) {
      return
    }

    const manifest = this.manifestFor(region)

    if (!manifest) {
      return
    }

    const at = scopeOf(region, slot.item)

    for (const [name, reads] of Object.entries(manifest.reads)) {
      if (reads.length === 0) {
        continue
      }

      const scope = this.scopeFor(at, name) ?? at
      const value = this.getState(name, { scope })

      if (value === undefined) {
        continue
      }

      this.writeValueSlots(manifest, scope, name)
    }

    const declared = manifest.declarations.map((declaration) => declaration.name)

    this.writePresence(manifest, at, declared)
    this.writeComputed(manifest, at, declared)
    this.writeConditionals(manifest, at, declared)

    this.requestBranchRefetch(manifest, slot)
  }

  private requestBranchRefetch(manifest: StateManifest, slot: Slot): void {
    if (this.options.refetch !== "auto" || slot.branch === null) {
      return
    }

    const reads = manifest.server?.branches?.[String(slot.index)] ?? []

    if (reads.length === 0) {
      return
    }

    const stash = slot.shown?.get(slot.branch) ?? {}
    const descendants = this.slots.descendantsOf(slot)

    const missing = reads.some((read) => {
      if (read.index in stash) {
        return false
      }

      const live = descendants.find((child) => child.index === read.index)

      return live !== undefined && !live.claimed && this.slots.currentText(live) === ""
    })

    if (missing) {
      void this.refetch.request(0)
    }
  }

  private settleItem(collection: Slot, item: Item): void {
    const region = this.slots.regionOf(collection)

    if (!region) {
      return
    }

    const manifest = this.manifestFor(region)

    if (!manifest) {
      return
    }

    const at = scopeOf(region, item)

    for (const [name, indices] of Object.entries(manifest.reads)) {
      const scope = this.scopeFor(at, name) ?? at

      if (this.getState(name, { scope }) === undefined) {
        continue
      }

      for (const index of indices) {
        const slot = item.slots.get(index)

        if (!slot || slot.type === "boolean_attribute" || manifest.computed?.[String(index)]) {
          continue
        }

        this.whenPlaced({ slot, scope }, (placed) => {
          this.write(placed.slot, printValue(this.valueAt(name, placed.scope)))
          this.slots.claim(placed.slot)
        })
      }
    }

    for (const [indexKey, entry] of Object.entries(manifest.presence ?? {})) {
      const slot = item.slots.get(Number(indexKey))

      if (!slot) {
        continue
      }

      this.whenPlaced({ slot, scope: at }, (placed) => {
        this.slots.setBooleanAttribute(placed.slot, matches(entry, (name) => this.valueAt(name, placed.scope)))
        this.slots.claim(placed.slot)
      })
    }

    for (const [indexKey, entry] of Object.entries(manifest.computed ?? {})) {
      const slot = item.slots.get(Number(indexKey))

      if (!slot) {
        continue
      }

      this.whenPlaced({ slot, scope: at }, (placed) => {
        this.write(placed.slot, printValue(evaluate(entry, (name) => this.valueAt(name, placed.scope))))
        this.slots.claim(placed.slot)
      })
    }
  }
}
