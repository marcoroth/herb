/**
 * What a template parked for markup the page has not rendered yet.
 *
 * A template compiled in client mode ships the branches a conditional did not take and the shape
 * of a row a collection has none of, keyed by the slot they belong to. The store holds one set per
 * template and version, because a page can show two versions of a template at once, and hands back
 * a copy filled with whatever values it is given. Asked without a version, it answers for the one
 * the server delivered last, which a branch the client captured from another version never changes. The render mode it reports comes only from what the template itself shipped, so
 * a branch the client captured or a payload sent along never makes a server-rendered template look
 * client-rendered.
 */

import { HERB_ATTRIBUTES } from "../grammar/attributes"

import { blankSlots, fillSlots, parkedBranches } from "../markup/fragments"
import { parseStaticsKey } from "../markup/markers"
import { staticsElements } from "../markup/anchors"
import { parseStaticsIdentity } from "../markup/markers"

import type { FragmentMap, PartsResolver, RenderMode, SlotValues, StaticsIdentity } from "../types"

interface Parked {
  fragments: FragmentMap
  provisional: Set<string>
  sent: Set<string>
}

export class Statics {
  private held = new Map<string, Map<string, Parked>>()
  private delivered = new Map<string, string>()

  park(identity: StaticsIdentity, key: string, fragment: DocumentFragment, provisional = false): boolean {
    const parked = this.hold(identity)

    if (parked.fragments.has(key) && (provisional || !parked.provisional.has(key))) {
      return false
    }

    parked.fragments.set(key, fragment)

    if (provisional) {
      parked.provisional.add(key)
    } else {
      parked.provisional.delete(key)
    }

    return true
  }

  push(identity: StaticsIdentity, key: string, fragment: DocumentFragment): void {
    const parked = this.hold(identity)

    this.delivered.set(identity.file, identity.version)
    parked.fragments.set(key, fragment)
    parked.provisional.delete(key)
  }

  adopt(root: Node): void {
    for (const element of staticsElements(root)) {
      const identity = parseStaticsIdentity(element.getAttribute(HERB_ATTRIBUTES.region) ?? "")

      if (!identity) {
        continue
      }

      for (const { key, fragment, provisional } of parkedBranches(element)) {
        this.park(identity, key, fragment, provisional)
        this.delivered.set(identity.file, identity.version)
        this.of(identity.file, identity.version)?.sent.add(key)
      }

      element.remove()
    }
  }

  evaluated(identity: StaticsIdentity, key: string): boolean {
    const held = this.of(identity.file, identity.version)

    return held !== null && held.fragments.has(key) && !held.provisional.has(key)
  }

  parked(file: string, key: string, version?: string): DocumentFragment | null {
    return this.of(file, version)?.fragments.get(key) ?? null
  }

  all(): DocumentFragment[] {
    return [...this.held.values()].flatMap((versions) => [...versions.values()]).flatMap((parked) => [...parked.fragments.values()])
  }

  keys(file: string): string[] {
    return [...(this.of(file)?.fragments.keys() ?? [])]
  }

  branches(file: string, slot: number): number[] {
    return this.keys(file)
      .map((key) => parseStaticsKey(key))
      .filter((parsed): parsed is { kind: "branch"; index: number; branch: number } => parsed?.kind === "branch" && parsed.index === slot)
      .map((parsed) => parsed.branch)
      .sort((left, right) => left - right)
  }

  mode(file: string, slot?: number, version?: string): RenderMode {
    const sent = [...(this.of(file, version)?.sent ?? [])]

    if (slot === undefined) {
      return sent.length > 0 ? "client" : "server"
    }

    const parked = sent.some((key) => {
      const parsed = parseStaticsKey(key)

      return parsed?.kind === "branch" && parsed.index === slot
    })

    return parked ? "client" : "server"
  }

  materialize(file: string, key: string, dynamics: SlotValues = {}, parts?: PartsResolver, version?: string): DocumentFragment | null {
    const parked = this.parked(file, key, version)

    if (!parked) {
      return null
    }

    const copy = parked.cloneNode(true) as DocumentFragment

    fillSlots(copy, dynamics, false, parts)

    return copy
  }

  blanked(fragment: DocumentFragment, identity?: StaticsIdentity, parts?: (identity: StaticsIdentity) => PartsResolver): DocumentFragment {
    blankSlots(fragment, false, identity, parts)

    return fragment
  }

  fragments(identity: StaticsIdentity): DocumentFragment[] {
    return [...(this.of(identity.file, identity.version)?.fragments.values() ?? [])]
  }

  version(file: string): string | null {
    return this.delivered.get(file) ?? [...(this.held.get(file)?.keys() ?? [])].pop() ?? null
  }

  current(): StaticsIdentity[] {
    return this.identities().filter(({ file, version }) => version === this.version(file))
  }

  superseded(): StaticsIdentity[] {
    return this.identities().filter(({ file, version }) => version !== this.version(file))
  }

  drop(identity: StaticsIdentity): void {
    this.held.get(identity.file)?.delete(identity.version)
  }

  clear(): void {
    this.held = new Map()
    this.delivered = new Map()
  }

  private identities(): StaticsIdentity[] {
    return [...this.held].flatMap(([file, versions]) => [...versions.keys()].map((version) => ({ file, version })))
  }

  private of(file: string, version = this.version(file)): Parked | null {
    return version === null ? null : (this.held.get(file)?.get(version) ?? null)
  }

  private hold(identity: StaticsIdentity): Parked {
    const versions = this.held.get(identity.file) ?? new Map<string, Parked>()
    const parked = versions.get(identity.version) ?? { fragments: new Map(), provisional: new Set(), sent: new Set() }

    versions.delete(identity.version)
    versions.set(identity.version, parked)

    this.held.set(identity.file, versions)

    return parked
  }
}
