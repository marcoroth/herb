import { HERB_ATTRIBUTES } from "../grammar/attributes"

import { report } from "../shared/report"
import { scopeOf } from "../state/scopes"
import { slotsRequest } from "../shared/slots-request"
import { transitionMutation } from "../shared/transitions"
import { hostOf } from "../markup/anchors"

import type { Slots } from "../slots/slots"
import type { State } from "../state/state"
import type { StateValues } from "../state/types"
import type { Collected, Item, Payload, PayloadValue, Placement, Region, Slot } from "../types"
import type { HeaderMap, MutationFields, MutationRequest, MutationResult, MutationStatus, MutationTarget, MutationTransport, OutboxOptions, Sending, SubmitOptions } from "./types"

export class Outbox {
  private readonly slots: Slots
  private readonly state: State
  private readonly options: OutboxOptions
  private readonly records = new Map<string, Sending>()

  private observed: Document | Element | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private controller = new AbortController()
  private minted = 0

  constructor(slots: Slots, state: State, options: OutboxOptions = {}) {
    this.slots = slots
    this.state = state
    this.options = options
  }

  submit(options: SubmitOptions): Promise<MutationResult> {
    const key = options.key ?? `herb-pending-${(this.minted += 1)}`
    const collections = this.collections(options.into)
    const slot = collections.length === 1 ? collections[0] : null
    const record: Sending = { options, key, slot: null, targeted: collections.length > 0 }

    let inserted = false

    const insertInto = (slot: Slot) => {
      const item = this.slots.addItem(slot, key, { values: options.values, text: true })

      if (this.records.get(key) !== record) {
        this.slots.dismissItem(slot, key)

        return
      }

      if (item) {
        this.slots.markUnsaved(item)
        this.setStates(slot, item, { pending: true, failed: false })

        record.slot = slot
      }
    }

    const insert = () => {
      inserted = true

      if (!slot) {
        return
      }

      const later = (live: Slot) => {
        if (this.records.get(key) === record) {
          insertInto(live)
        }
      }

      if (!this.slots.afterPending(slot, later)) {
        insertInto(slot)
      }
    }

    this.records.set(key, record)

    const pending = transitionMutation(insert, (slot && hostOf(slot.anchor)) || document)

    record.inserted = inserted ? undefined : pending

    return this.enqueue(record)
  }

  retry(target: string | Element): Promise<MutationResult> | null {
    const key = this.keyOf(target)
    const record = key === null ? undefined : this.records.get(key)

    if (key === null || !record) {
      this.reportUnsent("retry", target, key)

      return null
    }

    const item = record.slot?.items.get(key) ?? null

    if (record.slot && item) {
      this.setStates(record.slot, item, { pending: true, failed: false })
    }

    return this.enqueue(record)
  }

  discard(target: string | Element): boolean {
    const key = this.keyOf(target)
    const record = key === null ? undefined : this.records.get(key)

    if (key === null || !record) {
      this.reportUnsent("discard", target, key)

      return false
    }

    this.records.delete(key)

    if (record.slot) {
      return this.slots.dismissItem(record.slot, key)
    }

    return true
  }

  observe(root: Document | Element = document): void {
    if (typeof document === "undefined") {
      return
    }

    this.observed?.removeEventListener("submit", this.onSubmit, true)
    this.observed = root

    root.addEventListener("submit", this.onSubmit, true)
  }

  unobserve(): void {
    this.observed?.removeEventListener("submit", this.onSubmit, true)
    this.observed = null
  }

  submitForm(form: HTMLFormElement): Promise<MutationResult> | null {
    const target = this.targetOf(form)

    if (!target) {
      return null
    }

    return this.sendForm(form, target)
  }

  private sendForm(form: HTMLFormElement, { name, region }: { name: string; region: Region }): Promise<MutationResult> {
    const body = new FormData(form)
    const values: MutationFields = {}

    for (const [key, value] of body.entries()) {
      if (typeof value === "string") {
        values[valueName(key)] = value
      }
    }

    const result = this.submit({
      url: form.getAttribute("action") ?? form.action,
      method: (form.getAttribute("method") ?? "post").toUpperCase(),
      body,
      into: { file: region.file, name, occurrence: region.occurrence },
      values,
    })

    form.reset()
    this.state.resetBound(form)

    return result
  }

  private onSubmit = (event: Event): void => {
    const form = event.target

    if (!(form instanceof HTMLFormElement)) {
      return
    }

    const target = this.targetOf(form)

    if (!target) {
      return
    }

    event.preventDefault()
    event.stopPropagation()

    this.sendForm(form, target)
  }

  private targetOf(form: HTMLFormElement): { name: string; region: Region } | null {
    const name = form.getAttribute(HERB_ATTRIBUTES.into)

    if (name === null || name === "") {
      return null
    }

    const placements = this.slots.placements(form)

    if (placements.length === 0) {
      return null
    }

    const slotIn = ({ region }: Placement) => this.slots.slot(region.file, name, region.occurrence)
    const { region } = placements.find((placement) => slotIn(placement)?.type === "collection") ?? placements.find(slotIn) ?? placements[0]
    const collection = this.slots.slot(region.file, name, region.occurrence)

    if (collection?.type === "collection") {
      return { name, region }
    }

    let message = `\`${HERB_ATTRIBUTES.into}="${name}"\` names nothing in this template.`

    if (collection) {
      message = `\`${HERB_ATTRIBUTES.into}="${name}"\` names a ${collection.type} slot, and a send needs a collection.`
    }

    report({
      template: region.file,
      message,
      code: "herb-unknown-collection",
      severity: "error",
      suggestion: `name a keyed collection, the element carrying \`data-herb-name\` around the loop`,
      value: name,
    })

    return null
  }

  private reportUnsent(operation: string, target: string | Element, key: string | null): void {
    const element = target instanceof Element ? target : null
    const scope = element ? this.state.scopeFor(element) : null
    const named = key === null ? "names no row this outbox holds" : `names the row \`${key}\`, which this outbox never sent`

    report({
      template: scope?.region.file ?? "",
      element,
      message: `\`outbox.${operation}\` ${named}, so nothing happened.`,
      code: "herb-unsent-mutation",
      severity: "warning",
      suggestion: "send the write through `outbox.submit` so the outbox can retry it, or handle the failure where the request was made",
    })
  }

  private keyOf(target: string | Element): string | null {
    if (typeof target === "string") {
      return target
    }

    return this.state.scopeFor(target)?.item?.key ?? null
  }

  abort(): void {
    this.controller.abort()
    this.controller = new AbortController()
  }

  private enqueue(record: Sending): Promise<MutationResult> {
    const result = this.queue.then(() => this.send(record))

    this.queue = result.catch(() => undefined)

    return result
  }

  private async send(record: Sending): Promise<MutationResult> {
    if (record.inserted) {
      await record.inserted
    }

    const { options, key } = record
    let payload: Payload | null = null

    try {
      payload = await this.transport()(this.request(options), this.controller.signal)
    } catch (error) {
      this.fail(record)

      return { status: statusOf(record.slot, "failed"), key, error: error as Error }
    }

    return await this.confirm(record, payload)
  }

  private async confirm(record: Sending, payload: Payload | null): Promise<MutationResult> {
    const { options, key } = record
    const slot = record.slot

    if (!payload) {
      this.settle(record)

      return { status: statusOf(slot, "confirmed"), key }
    }

    let confirmed = key
    let narrowed = payload
    let rejection: { error: unknown } | null = null

    if (record.targeted) {
      const index = this.respondingIndex(record, payload)

      narrowed = this.narrow(payload, index)

      let real: string | null = null

      try {
        real = options.confirmKey ? options.confirmKey(payload, key) : this.realKey(payload, index, key)
      } catch (error) {
        rejection = { error }
      }

      if (real && real !== key) {
        if (!slot || this.slots.rekeyItem(slot, key, real)) {
          confirmed = real
        } else {
          this.slots.removeItem(slot, key)
        }
      }
    }

    let report!: ReturnType<Slots["apply"]>

    await transitionMutation(() => {
      report = this.slots.apply(narrowed, { items: "merge" })
    }, (record.slot && hostOf(record.slot.anchor)) || document)

    this.settle(record, confirmed)
    this.records.delete(key)

    if (rejection) {
      throw rejection.error
    }

    if (report.applied === 0 && report.deferred.some((deferred) => deferred.reason === "stale-version")) {
      return { status: "stale", key: confirmed, report }
    }

    return { status: statusOf(slot, "confirmed"), key: confirmed, report }
  }

  private settle(record: Sending, confirmed?: string): void {
    const slot = record.slot
    const item = slot?.items.get(confirmed ?? record.key) ?? null

    if (slot && item) {
      this.slots.markSaved(item)
      this.setStates(slot, item, { pending: false, failed: false })
    }
  }

  private fail(record: Sending): void {
    const slot = record.slot
    const item = slot?.items.get(record.key) ?? null

    if (slot && item) {
      this.setStates(slot, item, { pending: false, failed: true })
    }
  }

  private setStates(slot: Slot, item: Item, values: StateValues): void {
    const region = this.slots.regionOf(slot)

    if (!region) {
      return
    }

    const scope = scopeOf(region, item)
    const declared = Object.fromEntries(Object.entries(values).filter(([name]) => this.state.declares(scope, name)))

    if (Object.keys(declared).length === 0) {
      return
    }

    this.state.setState(declared, { scope })
  }

  private collections(target: MutationTarget): Slot[] {
    const index = target.name ?? target.index

    if (index === undefined) {
      return []
    }

    if (target.occurrence !== undefined) {
      const slot = this.slots.slot(target.file, index, target.occurrence)

      return slot?.type === "collection" ? [slot] : []
    }

    const collections = this.slots
      .regionsFor(target.file)
      .map((region) => this.slots.slot(target.file, index, region.occurrence))
      .filter((slot): slot is Slot => slot?.type === "collection")

    if (collections.length > 1) {
      report({
        template: target.file,
        message: `\`outbox.submit\` named a collection that appears in ${collections.length} copies of this template and passed no \`occurrence\`, so the optimistic row is left out until the server confirms.`,
        code: "herb-ambiguous-mutation-target",
        severity: "warning",
        suggestion: "pass the region's `occurrence` in `into`, the value a form with `data-herb-into` sends",
        value: String(index),
      })
    }

    return collections
  }

  private respondingIndex(record: Sending, payload: Payload): number | null {
    const region = this.slots.region(payload.template, payload.occurrence)

    if (!region || !this.sentTo(record, region)) {
      return null
    }

    if (region.version !== payload.version) {
      return record.slot ? this.onlyCollection(payload) : null
    }

    if (record.slot && region.slots.get(record.slot.index) === record.slot) {
      return record.slot.index
    }

    const index = record.options.into.name ?? record.options.into.index

    if (index === undefined) {
      return null
    }

    const collection = this.slots.slot(region.file, index, region.occurrence)

    return collection?.type === "collection" ? collection.index : null
  }

  private sentTo({ slot, options }: Sending, region: Region): boolean {
    const { file, occurrence } = slot ? this.slots.regionOf(slot) : options.into

    return region.file === file && (occurrence === undefined || region.occurrence === occurrence)
  }

  private onlyCollection(payload: Payload): number | null {
    const indexes = Object.keys(payload.slots).filter((index) => isCollected(payload.slots[index]))

    return indexes.length === 1 ? Number(indexes[0]) : null
  }

  private realKey(payload: Payload, index: number | null, temp: string): string | null {
    const value = index === null ? undefined : payload.slots[index]

    if (!isCollected(value)) {
      return null
    }

    const keys = Object.keys(value.items).filter((key) => key !== temp)

    if (keys.length === 1) {
      return keys[0]
    }

    if (keys.length > 1) {
      report({
        template: payload.template,
        message: `A confirm carried ${keys.length} rows, so the optimistic row cannot tell which one it became and keeps its temporary key.`,
        code: "herb-ambiguous-confirm",
        severity: "warning",
        suggestion: `render only the created row in the confirm response, or pass \`confirmKey\` to \`submit\``,
      })
    }

    return null
  }

  private narrow(payload: Payload, index: number | null): Payload {
    const value = index === null ? undefined : payload.slots[index]

    if (index === null || value === undefined) {
      return payload
    }

    return { ...payload, slots: { [index]: value } }
  }

  private request(options: SubmitOptions): MutationRequest {
    const headers: HeaderMap = {
      Accept: "application/vnd.herb.slots+json",
      ...this.options.headers?.(),
    }

    const token = typeof document === "undefined" ? null : document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content

    if (token && !headers["X-CSRF-Token"]) {
      headers["X-CSRF-Token"] = token
    }

    return {
      url: options.url,
      method: (options.method ?? "post").toUpperCase(),
      body: options.body,
      headers,
    }
  }

  private transport(): MutationTransport {
    return this.options.transport ?? defaultTransport(this.options.format ?? "slots")
  }
}

function isCollected(value: PayloadValue | undefined): value is Collected {
  return typeof value === "object" && value !== null && "items" in value
}

function defaultTransport(format: string): MutationTransport {
  return async (request, signal) => {
    let body: FormData | URLSearchParams | undefined

    if (request.body instanceof FormData) {
      body = request.body
    } else if (request.body) {
      body = new URLSearchParams(request.body)
    }

    return await slotsRequest(request.url, {
      method: request.method,
      body,
      headers: request.headers,
      format,
      signal,
    })
  }
}

function statusOf(slot: Slot | null, attached: MutationStatus): MutationStatus {
  if (!slot) {
    return "detached"
  }

  return attached
}

function valueName(key: string): string {
  const segments = [...key.matchAll(/\[([^\[\]]+)\]/g)]

  if (segments.length === 0) {
    return key
  }

  return segments[segments.length - 1][1]
}
