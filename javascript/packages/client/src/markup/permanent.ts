import { HERB_ATTRIBUTES } from "../grammar/attributes"
import { hostOf, rangeOf } from "./anchors"

import type { SlotAnchor } from "../types"

export const PERMANENT_SELECTOR = `[${HERB_ATTRIBUTES.permanent}][id]`

export function withinPermanent(anchor: SlotAnchor): boolean {
  return Boolean(hostOf(anchor)?.closest(PERMANENT_SELECTOR))
}

function permanentElements(anchor: SlotAnchor): Map<string, Element> {
  const range = rangeOf(anchor)
  const elements = new Map<string, Element>()

  for (const element of hostOf(anchor)?.querySelectorAll(PERMANENT_SELECTOR) ?? []) {
    if (range.intersectsNode(element)) {
      elements.set(element.id, element)
    }
  }

  return elements
}

export function matchesAroundPermanent(anchor: SlotAnchor, html: string, normalize = (markup: string) => markup): boolean {
  const live = permanentElements(anchor)

  if (live.size === 0) {
    return false
  }

  const range = rangeOf(anchor)
  const incoming = range.createContextualFragment(html)
  const current = range.cloneContents()

  for (const element of incoming.querySelectorAll(PERMANENT_SELECTOR)) {
    if (!live.has(element.id)) {
      continue
    }

    const copy = current.getElementById(element.id)

    if (copy?.matches(PERMANENT_SELECTOR)) {
      copy.replaceWith(element.cloneNode(true))
    }
  }

  const holder = document.createElement("template")

  holder.content.append(incoming)

  return normalize(serialized(current)) === normalize(holder.innerHTML)
}

function serialized(fragment: DocumentFragment): string {
  const holder = document.createElement("div")

  holder.append(fragment)

  return holder.innerHTML
}

export interface KeptPermanent {
  focused: HTMLElement | null
  kept: Element[]
}

export function keepPermanent(anchor: SlotAnchor, fragment: DocumentFragment, current: () => boolean = () => true): KeptPermanent {
  const incoming = fragment.querySelectorAll(PERMANENT_SELECTOR)
  const kept: Element[] = []

  if (incoming.length === 0) {
    return { focused: null, kept }
  }

  const live = permanentElements(anchor)
  const active = document.activeElement

  let focused: HTMLElement | null = null

  for (const placeholder of incoming) {
    if (!current()) {
      break
    }

    const element = live.get(placeholder.id)

    if (!element || !fragment.contains(placeholder)) {
      continue
    }

    if (active instanceof HTMLElement && element.contains(active)) {
      focused = active
    }

    placeholder.replaceWith(element)
    kept.push(element)
  }

  return { focused, kept }
}
