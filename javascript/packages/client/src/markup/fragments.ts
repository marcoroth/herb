import { asList } from "../shared/arrays"
import { HERB_ATTRIBUTES } from "../grammar/attributes"
import { branchKey, branchOf, isItemClose, isItemOpen, parseMarker, slotOpenIndex } from "./markers"
import { anchoredSlots, closingFor, markers, slotOpeners } from "./anchors"

import { DEFAULT_SLOT_TYPE, PART_MARKER } from "./markers"
import { ANCHOR_ATTRIBUTE, NAME_ATTRIBUTE } from "./anchors"

import type { AnchorEntry, AttributeParts, FragmentMap, NameMap, PartsResolver, SlotValue, SlotValues } from "../types"

const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml"

const HTML_ESCAPE_PATTERN = /[&<>"']/g
const HTML_ENTITY_PATTERN = /&(amp|lt|gt|quot|apos|#39|#x27);/g

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
}

const HTML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  "#39": "'",
  "#x27": "'",
}

function nestedInRegion(fragment: DocumentFragment): Set<Node> {
  const nested = new Set<Node>()

  let depth = 0

  for (const marker of markers(fragment)) {
    if (marker.nodeType === Node.COMMENT_NODE) {
      const kind = parseMarker((marker as Comment).data.trim())?.kind

      if (kind === "region-open") {
        depth += 1

        continue
      }

      if (kind === "region-close") {
        depth = Math.max(0, depth - 1)

        continue
      }
    }

    if (depth > 0) {
      nested.add(marker)
    }
  }

  return nested
}

function ownSlotOpeners(fragment: DocumentFragment, nested: Set<Node>): Comment[] {
  return slotOpeners(fragment).filter((open) => !nested.has(open))
}

function* ownAnchoredSlots(fragment: DocumentFragment, nested: Set<Node>): Generator<[Element, AnchorEntry]> {
  for (const [element, entry] of anchoredSlots(fragment)) {
    if (!nested.has(element)) {
      yield [element, entry]
    }
  }
}

export function fillSlots(fragment: DocumentFragment, dynamics: SlotValues, text = false, parts?: PartsResolver): void {
  const nested = nestedInRegion(fragment)

  for (const open of ownSlotOpeners(fragment, nested)) {
    const index = slotOpenIndex(open.data.trim())

    if (index === null) {
      continue
    }

    const value = dynamics[index]

    if (value === undefined || value === null || Array.isArray(value)) {
      continue
    }

    const close = closingFor(open, index)

    if (!close) {
      continue
    }

    const range = document.createRange()

    range.setStartAfter(open)
    range.setEndBefore(close)
    range.deleteContents()
    range.insertNode(range.createContextualFragment(markup(value, text)))
  }

  for (const [element, entry] of ownAnchoredSlots(fragment, nested)) {
    const value = dynamics[entry.index]

    if (value === undefined) {
      continue
    }

    if (value === null) {
      if (entry.attribute !== null) {
        element.removeAttribute(entry.attribute)
      }

      continue
    }

    if (entry.attribute !== null) {
      const whole = wholeAttribute(entry, text ? value : attributeValue(value), parts)

      if (whole !== null) {
        element.setAttribute(entry.attribute, whole)
      }

      continue
    }

    if (entry.type === "raw_text_interpolation") {
      const whole = interpolateParts(parts?.(entry.index) ?? null, value)

      if (whole !== null) {
        element.textContent = whole
      }

      continue
    }

    if (entry.type === DEFAULT_SLOT_TYPE && !Array.isArray(value)) {
      element.innerHTML = markup(value, text)
    }
  }
}

function insideItem(node: Node, fragment: DocumentFragment): boolean {
  let depth = 0
  const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_COMMENT)

  while (walker.nextNode()) {
    const comment = walker.currentNode as Comment

    if (comment === node) {
      return depth > 0
    }

    const data = comment.data.trim()

    if (isItemOpen(data)) {
      depth += 1
    } else if (isItemClose(data)) {
      depth -= 1
    }
  }

  if (node instanceof Element) {
    let parent: Node | null = node

    while (parent && parent !== fragment) {
      let sibling: Node | null = parent

      while ((sibling = sibling.previousSibling)) {
        if (sibling.nodeType === Node.COMMENT_NODE) {
          const data = (sibling as Comment).data.trim()

          if (isItemOpen(data)) {
            return true
          }

          if (isItemClose(data)) {
            break
          }
        }
      }

      parent = parent.parentNode
    }
  }

  return false
}

export function valuesIn(fragment: DocumentFragment): SlotValues {
  const nested = nestedInRegion(fragment)

  const found: SlotValues = {}

  for (const open of ownSlotOpeners(fragment, nested)) {
    const index = slotOpenIndex(open.data.trim())

    if (index === null || insideItem(open, fragment)) {
      continue
    }

    const close = closingFor(open, index)

    if (!close) {
      continue
    }

    const range = document.createRange()

    range.setStartAfter(open)
    range.setEndBefore(close)

    found[index] = fragmentMarkup(range.cloneContents())
  }

  for (const [element, entry] of ownAnchoredSlots(fragment, nested)) {
    if (entry.attribute !== null || entry.type !== DEFAULT_SLOT_TYPE) {
      continue
    }

    if (insideItem(element, fragment)) {
      continue
    }

    found[entry.index] = element.innerHTML
  }

  return found
}

function fragmentMarkup(fragment: DocumentFragment): string {
  const holder = document.createElement("div")

  holder.append(fragment)

  return holder.innerHTML
}

export function blankSeeds(fragment: DocumentFragment): void {
  for (const marker of markers(fragment)) {
    if (marker.nodeType !== Node.COMMENT_NODE) {
      continue
    }

    if (parseMarker((marker as Comment).data.trim())?.kind === "seeds") {
      (marker as Comment).remove()
    }
  }
}

export function blankSlots(fragment: DocumentFragment): void {
  const nested = nestedInRegion(fragment)

  for (const open of ownSlotOpeners(fragment, nested)) {
    if (!fragment.contains(open)) {
      continue
    }

    const index = slotOpenIndex(open.data.trim())

    if (index === null) {
      continue
    }

    const close = closingFor(open, index)

    if (!close) {
      continue
    }

    const range = document.createRange()

    range.setStartAfter(open)
    range.setEndBefore(close)
    range.deleteContents()
  }

  for (const [element, entry] of ownAnchoredSlots(fragment, nested)) {
    if (entry.attribute !== null) {
      if (entry.type === "boolean_attribute") {
        element.removeAttribute(entry.attribute)
      } else {
        element.setAttribute(entry.attribute, "")
      }

      continue
    }

    if (entry.type === DEFAULT_SLOT_TYPE) {
      element.replaceChildren()
    }
  }
}

export function attributeNames(template: DocumentFragment): NameMap {
  const names: NameMap = new Map()

  for (const [, entry] of anchoredSlots(template)) {
    if (entry.attribute !== null) {
      names.set(entry.attribute, entry.index)
    }
  }

  return names
}

export function parkedBranches(element: HTMLTemplateElement): FragmentMap {
  const branches: FragmentMap = new Map()

  let current: DocumentFragment | null = null

  for (const node of [...element.content.childNodes]) {
    if (node.nodeType === Node.COMMENT_NODE) {
      const branch = branchOf((node as Comment).data.trim())

      if (branch) {
        current = document.createDocumentFragment()

        branches.set(branchKey(branch.index, branch.branch), current)
      }
    }

    current?.append(node)
  }

  for (const fragment of branches.values()) {
    unwrapForeign(fragment)
  }

  return branches
}

export function attributeParts(fragment: DocumentFragment | null): AttributeParts | null {
  if (!fragment) {
    return null
  }

  const segments: AttributeParts = [""]

  for (const node of fragment.childNodes) {
    if (node.nodeType === Node.COMMENT_NODE) {
      if ((node as Comment).data.trim() === PART_MARKER) {
        segments.push("")
      }

      continue
    }

    segments[segments.length - 1] += node.textContent ?? ""
  }

  if (segments.length === 1) {
    return null
  }

  return segments
}

export function interpolateParts(parts: AttributeParts | null, value: SlotValue): string | null {
  if (!parts) {
    return null
  }

  const dynamics = asList(value)

  if (dynamics.length !== parts.length - 1) {
    return null
  }

  let whole = parts[0]

  for (let position = 1; position < parts.length; position += 1) {
    whole += `${dynamics[position - 1]}${parts[position]}`
  }

  return whole
}

export function escapeHTML(value: string): string {
  return value.replace(HTML_ESCAPE_PATTERN, (character) => HTML_ESCAPES[character])
}

export function unescapeHTML(value: string): string {
  if (!value.includes("&")) {
    return value
  }

  return value.replace(HTML_ENTITY_PATTERN, (_entity, name: string) => HTML_ENTITIES[name])
}

export function withoutMarkers(html: string): string {
  const holder = document.createElement("template")

  holder.innerHTML = html

  for (const marker of [...markers(holder.content)]) {
    if (marker.nodeType === Node.COMMENT_NODE) {
      (marker as Comment).remove()

      continue
    }

    const element = marker as Element

    element.removeAttribute(ANCHOR_ATTRIBUTE)
    element.removeAttribute(NAME_ATTRIBUTE)
  }

  return holder.innerHTML
}

export function attributeValue(value: SlotValue): SlotValue {
  if (Array.isArray(value)) {
    return value.map(unescapeHTML)
  }

  return unescapeHTML(value)
}

function wholeAttribute(entry: AnchorEntry, value: SlotValue, parts?: PartsResolver): string | null {
  if (entry.type === "attribute_interpolation") {
    return interpolateParts(parts?.(entry.index) ?? null, value)
  }

  if (Array.isArray(value)) {
    return null
  }

  return value
}

function markup(value: string, text: boolean): string {
  if (text) {
    return escapeHTML(value)
  }

  return value
}

export function unwrapForeign(fragment: DocumentFragment): DocumentFragment {
  for (const element of [...fragment.children]) {
    if (element.hasAttribute(HERB_ATTRIBUTES.foreign)) {
      element.replaceWith(...element.childNodes)
    }
  }

  return fragment
}

export function adoptedInto(fragment: DocumentFragment, parent: Node | null): DocumentFragment {
  if (!(parent instanceof Element) || parent.namespaceURI === HTML_NAMESPACE) {
    return fragment
  }

  if (![...fragment.querySelectorAll("*")].some((element) => element.namespaceURI === HTML_NAMESPACE)) {
    return fragment
  }

  const holder = document.createElement("template")

  holder.content.append(fragment)

  const range = document.createRange()

  range.selectNodeContents(parent)

  return range.createContextualFragment(holder.innerHTML)
}
