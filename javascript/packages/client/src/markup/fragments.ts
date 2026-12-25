import { asList } from "../shared/arrays"
import { HERB_ATTRIBUTES } from "../grammar/attributes"
import { branchKey, branchMarker, branchOf, isItemClose, isItemOpen, parseMarker, slotOpenIndex } from "./markers"
import { anchoredSlots, closingFor, markers, slotOpeners } from "./anchors"

import { DEFAULT_SLOT_TYPE, INTERPOLATED_SLOT_TYPES, PART_MARKER } from "./markers"
import { ANCHOR_ATTRIBUTE, NAME_ATTRIBUTE } from "./anchors"

import type { AnchorEntry, AttributeParts, NameMap, PartsResolver, SlotValue, SlotValues, StaticsIdentity } from "../types"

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

export function regionsIn(fragment: DocumentFragment): StaticsIdentity[] {
  const found: StaticsIdentity[] = []

  for (const marker of markers(fragment)) {
    if (marker.nodeType !== Node.COMMENT_NODE) {
      continue
    }

    const parsed = parseMarker((marker as Comment).data.trim())

    if (parsed?.kind === "region-open") {
      found.push({ file: parsed.file, version: parsed.version })
    }
  }

  return found
}

export function regionsInValue(value: SlotValue | null): StaticsIdentity[] {
  return [value ?? []].flat().flatMap((part) =>
    [...part.matchAll(/<!--\s*(herb-region:[^>]*?)\s*-->/g)].flatMap(([, data]) => {
      const parsed = parseMarker(data)

      return parsed?.kind === "region-open" ? [{ file: parsed.file, version: parsed.version }] : []
    }),
  )
}

function enclosingRegions(fragment: DocumentFragment, identity: StaticsIdentity): Map<Node, StaticsIdentity> {
  const regions = [identity]
  const found = new Map<Node, StaticsIdentity>()

  for (const marker of markers(fragment)) {
    if (marker.nodeType === Node.COMMENT_NODE) {
      const parsed = parseMarker((marker as Comment).data.trim())

      if (parsed?.kind === "region-open") {
        regions.push({ file: parsed.file, version: parsed.version })

        continue
      }

      if (parsed?.kind === "region-close") {
        if (regions.length > 1) {
          regions.pop()
        }

        continue
      }
    }

    found.set(marker, regions[regions.length - 1])
  }

  return found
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
  for (const open of ownSlotOpeners(fragment, nestedInRegion(fragment))) {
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

  for (const [element, entry] of ownAnchoredSlots(fragment, nestedInRegion(fragment))) {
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

    if (entry.type === "raw_text" && !Array.isArray(value)) {
      element.textContent = value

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

export function blankSlots(
  fragment: DocumentFragment,
  keepNested = false,
  identity?: StaticsIdentity,
  parts?: (identity: StaticsIdentity) => PartsResolver,
): void {
  const nested = keepNested ? nestedInRegion(fragment) : new Set<Node>()
  const regions = identity && parts ? enclosingRegions(fragment, identity) : null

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

    if (entry.type === "raw_text_interpolation") {
      const region = regions?.get(element)
      const blank = blankValue(entry, region && parts ? parts(region) : undefined)

      if (blank !== null) {
        element.textContent = blank
      }

      continue
    }

    if (entry.type === DEFAULT_SLOT_TYPE || entry.type === "raw_text") {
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

export function replaceProvisional(
  fragment: DocumentFragment,
  identity: StaticsIdentity,
  evaluated: (identity: StaticsIdentity, key: string) => DocumentFragment | null,
  parts?: (identity: StaticsIdentity) => PartsResolver,
  explicit: SlotValues = {},
): void {
  const regions = [identity]

  for (const node of [...markers(fragment)]) {
    if (node.nodeType !== Node.COMMENT_NODE || !fragment.contains(node)) {
      continue
    }

    const comment = node as Comment
    const marker = parseMarker(comment.data.trim())

    if (marker?.kind === "region-open") {
      regions.push({ file: marker.file, version: marker.version })
    } else if (marker?.kind === "region-close") {
      regions.pop()
    }

    if (marker?.kind !== "branch" || !marker.provisional) {
      continue
    }

    const close = closingFor(comment, marker.index)

    if (!close && comment.parentNode !== fragment) {
      continue
    }

    const region = regions[regions.length - 1] ?? identity
    const replacement = evaluated(region, branchKey(marker.index, marker.branch))

    if (!replacement) {
      continue
    }

    const range = document.createRange()

    range.setStartBefore(comment)

    if (close) {
      range.setEndBefore(close)
    } else {
      range.setEndAfter(fragment.lastChild ?? comment)
    }

    carrySupplied(range.extractContents(), replacement, parts?.(region))
    fillSlots(replacement, regions.length === 1 ? explicit : {}, false, parts?.(region))

    if (!startsWithBranch(replacement, marker.index)) {
      replacement.prepend(document.createComment(branchMarker(marker.index, marker.branch)))
    }

    range.insertNode(replacement)
  }
}

function startsWithBranch(fragment: DocumentFragment, index: number): boolean {
  return [...fragment.childNodes].some((node) => node.nodeType === Node.COMMENT_NODE && branchOf((node as Comment).data.trim())?.index === index)
}

export function carrySupplied(from: DocumentFragment, into: DocumentFragment, parts?: PartsResolver): void {
  const values = Object.entries(valuesIn(from)).filter(([, value]) => value !== "")

  fillSlots(into, Object.fromEntries(values), false, parts)

  const targets = new Map<string, Element>()

  for (const [element, entry] of ownAnchoredSlots(into, nestedInRegion(into))) {
    targets.set(anchorKey(entry), element)
  }

  for (const [element, entry] of ownAnchoredSlots(from, nestedInRegion(from))) {
    if (entry.type === DEFAULT_SLOT_TYPE || insideItem(element, from)) {
      continue
    }

    const target = targets.get(anchorKey(entry))

    if (!target) {
      continue
    }

    if (entry.attribute === null) {
      const content = element.textContent ?? ""

      if (content !== "" && content !== blankValue(entry, parts)) {
        target.textContent = content
      }

      continue
    }

    const value = element.getAttribute(entry.attribute)

    if (value === null || (value === "" && entry.type !== "boolean_attribute") || value === blankValue(entry, parts)) {
      continue
    }

    target.setAttribute(entry.attribute, value)
  }
}

function anchorKey(entry: AnchorEntry): string {
  return branchKey(entry.index, entry.attribute ?? entry.type)
}

function blankValue(entry: AnchorEntry, parts?: PartsResolver): string | null {
  if (!INTERPOLATED_SLOT_TYPES.includes(entry.type)) {
    return null
  }

  const pieces = parts?.(entry.index) ?? null

  return pieces ? interpolateParts(pieces, pieces.slice(1).map(() => "")) : null
}

export function decodedText(markup: string): string {
  const holder = document.createElement("textarea")

  holder.innerHTML = markup

  return holder.value
}

export interface ParkedBranch {
  key: string
  fragment: DocumentFragment
  provisional: boolean
}

export function parkedBranches(element: HTMLTemplateElement): ParkedBranch[] {
  const branches: ParkedBranch[] = []

  let current: DocumentFragment | null = null
  let depth = 0

  for (const node of [...element.content.childNodes]) {
    if (node.nodeType === Node.COMMENT_NODE) {
      const marker = parseMarker((node as Comment).data.trim())

      if (marker?.kind === "region-open" || marker?.kind === "slot-open") {
        depth += 1
      } else if (marker?.kind === "region-close" || marker?.kind === "slot-close") {
        depth -= 1
      } else if (marker?.kind === "branch" && depth <= 0) {
        current = document.createDocumentFragment()

        branches.push({ key: branchKey(marker.index, marker.branch), fragment: current, provisional: marker.provisional === true })
      }
    }

    current?.append(node)
  }

  for (const { fragment } of branches) {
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
