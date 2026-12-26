import { slotsRequest } from "@herb-tools/client"
import { rebuildRegion, stateOwnedIndices } from "./rebuild"

import type { ApplyReport, Payload, PayloadSlots, Runtime, SeededSlots, TemplateManifest } from "@herb-tools/client"
import type { SchemaEnvelope, SlotsResponse } from "@herb-tools/client"

export interface RefreshRebuild {
  version: string
  staticMarkup: string
  changedStatics?: Set<string>
  staticsUnsupported?: boolean
  remap?: Record<string, number | null> | null
  stateOwned?: Set<number>
  always?: boolean
}

export interface RefreshOptions {
  needSchema?: boolean
  nodePath?: number[]
  signal?: AbortSignal
  rebuild?: RefreshRebuild
}

export interface RefreshReport extends ApplyReport {
  missed: boolean
}

function itemSlots(item: SeededSlots): PayloadSlots {
  const { seeds: _seeds, ...slots } = item

  return slots
}

function payloadsIn(slots: PayloadSlots): Payload[] {
  return Object.values(slots).flatMap((value) => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return []
    }

    if ("template" in value) {
      return [value, ...payloadsIn(value.slots)]
    }

    if ("items" in value) {
      return Object.values(value.items).flatMap((item) => payloadsIn(itemSlots(item)))
    }

    return payloadsIn(value.slots ?? {})
  })
}

function missesRegion(runtime: Runtime, response: SlotsResponse, report: ApplyReport, file: string): boolean {
  const absent = report.deferred.filter((deferral) => deferral.reason === "no-region")
  const payloads = [response, ...payloadsIn(response.slots)]

  const missed = payloads
    .filter((payload) => absent.some((deferral) => deferral.file === payload.template && deferral.occurrence === payload.occurrence))
    .flatMap((payload) => [payload, ...payloadsIn(payload.slots)])

  if (!missed.some((payload) => payload.template === file)) {
    return false
  }

  const reached = payloads.filter((payload) => payload.template === file && !missed.includes(payload))

  return runtime.slots.regionsFor(file).some((region) => !reached.some((payload) => payload.occurrence === region.occurrence))
}

function adoptEnvelope(runtime: Runtime, envelope: SchemaEnvelope, file: string): void {
  const manifest = envelope.manifest as TemplateManifest | null

  if (manifest) {
    runtime.slots.adoptManifests({ [`${manifest.file}:${manifest.version}`]: manifest }, { replace: true })
  }

  if (envelope.statics) {
    runtime.slots.holdStatics({ file, version: envelope.version }, envelope.statics)
  }
}

function rebuildDirective(options: RefreshOptions, response: SlotsResponse): RefreshRebuild | null {
  if (options.rebuild) {
    return options.rebuild
  }

  const envelope = response.schema

  if (!envelope?.static_markup) {
    return null
  }

  return {
    version: response.version,
    staticMarkup: envelope.static_markup,
    remap: null,
    stateOwned: stateOwnedIndices((envelope.manifest as TemplateManifest | null)?.states ?? null),
  }
}

function rebuildRegions(runtime: Runtime, file: string, rebuild: RefreshRebuild): void {
  for (const region of runtime.slots.regionsFor(file)) {
    if (!rebuild.always && region.version === rebuild.version) {
      continue
    }

    rebuildRegion(runtime, {
      region,
      version: rebuild.version,
      staticMarkup: rebuild.staticMarkup,
      changedStatics: rebuild.changedStatics,
      staticsUnsupported: rebuild.staticsUnsupported,
      remap: rebuild.remap ?? null,
      stateOwned: rebuild.stateOwned,
    })
  }
}

export async function refresh(runtime: Runtime, file: string, options: RefreshOptions = {}): Promise<RefreshReport> {
  const response = await slotsRequest(window.location.href, {
    schema: options.needSchema,
    nodePath: options.nodePath,
    signal: options.signal,
    report: false,
  })

  if (response.schema && typeof runtime.slots.holdStatics === "function") {
    adoptEnvelope(runtime, response.schema, file)
  }

  const rebuild = rebuildDirective(options, response)

  if (rebuild) {
    rebuildRegions(runtime, file, rebuild)
  }

  const report = runtime.slots.apply(response)

  if (rebuild && typeof runtime.state.resettle === "function") {
    for (const region of runtime.slots.regionsFor(file)) {
      if (region.version === rebuild.version) {
        runtime.state.resettle(region)
      }
    }
  }

  return { ...report, missed: missesRegion(runtime, response, report, file) }
}
