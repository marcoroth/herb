/**
 * What a template parked for markup the page has not rendered yet.
 *
 * A template compiled in client mode ships the branches a conditional did not take and the shape
 * of a row a collection has none of, keyed by the slot they belong to. The store holds one set per
 * template, replaced whenever a newer version of that template arrives, and hands back a copy
 * filled with whatever values it is given. The render mode it reports comes only from what the
 * template itself shipped, so a branch the client captured or a payload sent along never makes a
 * server-rendered template look client-rendered.
 *
 * Every copy it hands back renames the regions a parked fallback numbered, because one fallback
 * serves every rendering of its template and a region has to belong to one of them. A partial with
 * its own `herb:region` key keeps its occurrence, since a payload names it. The copies a page already
 * shows are reserved as they are indexed, so a client that restarts on it numbers new ones after them.
 */

import { HERB_ATTRIBUTES } from "../grammar/attributes"

import { blankSlots, fillSlots, parkedBranches, renameFallbackRegions } from "../markup/fragments"
import { copyOf, parseStaticsKey } from "../markup/markers"
import { staticsElements } from "../markup/anchors"
import { parseStaticsIdentity } from "../markup/markers"

import type { Occurrence, FragmentMap, PartsResolver, RenderMode, SlotValues, StaticsIdentity } from "../types"

interface Parked {
  version: string
  fragments: FragmentMap
  provisional: Set<string>
  sent: Set<string>
}

export class Statics {
  private held = new Map<string, Parked>()
  private copies = 0

  park(identity: StaticsIdentity, key: string, fragment: DocumentFragment, provisional = false): boolean {
    const { file, version } = identity
    const held = this.held.get(file)

    let parked: Parked = { version, fragments: new Map(), provisional: new Set(), sent: new Set() }

    if (held && held.version === version) {
      parked = held
    }

    this.held.set(file, parked)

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
    const { file, version } = identity
    const held = this.held.get(file)

    let parked: Parked = { version, fragments: new Map(), provisional: new Set(), sent: new Set() }

    if (held && held.version === version) {
      parked = held
    }

    this.held.set(file, parked)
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
        this.held.get(identity.file)?.sent.add(key)
      }

      element.remove()
    }
  }

  evaluated(identity: StaticsIdentity, key: string): boolean {
    const held = this.held.get(identity.file)

    return held !== undefined && held.version === identity.version && held.fragments.has(key) && !held.provisional.has(key)
  }

  parked(file: string, key: string): DocumentFragment | null {
    return this.held.get(file)?.fragments.get(key) ?? null
  }

  all(): DocumentFragment[] {
    return [...this.held.values()].flatMap((parked) => [...parked.fragments.values()])
  }

  keys(file: string): string[] {
    return [...(this.held.get(file)?.fragments.keys() ?? [])]
  }

  branches(file: string, slot: number): number[] {
    return this.keys(file)
      .map((key) => parseStaticsKey(key))
      .filter((parsed): parsed is { kind: "branch"; index: number; branch: number } => parsed?.kind === "branch" && parsed.index === slot)
      .map((parsed) => parsed.branch)
      .sort((left, right) => left - right)
  }

  mode(file: string, slot?: number): RenderMode {
    const sent = [...(this.held.get(file)?.sent ?? [])]

    if (slot === undefined) {
      return sent.length > 0 ? "client" : "server"
    }

    const parked = sent.some((key) => {
      const parsed = parseStaticsKey(key)

      return parsed?.kind === "branch" && parsed.index === slot
    })

    return parked ? "client" : "server"
  }

  materialize(file: string, key: string, dynamics: SlotValues = {}, parts?: PartsResolver): DocumentFragment | null {
    const parked = this.parked(file, key)

    if (!parked) {
      return null
    }

    const copy = parked.cloneNode(true) as DocumentFragment

    renameFallbackRegions(copy, (this.copies += 1))
    fillSlots(copy, dynamics, false, parts)

    return copy
  }

  reserve(occurrence: Occurrence): void {
    this.copies = Math.max(this.copies, copyOf(occurrence))
  }

  blanked(fragment: DocumentFragment, identity?: StaticsIdentity, parts?: (identity: StaticsIdentity) => PartsResolver): DocumentFragment {
    blankSlots(fragment, false, identity, parts)

    return fragment
  }

  clear(): void {
    this.held = new Map()
  }
}
