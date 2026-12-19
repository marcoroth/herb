/**
 * Reading and writing the attributes a slot spells out as text inside an open tag.
 *
 * `<div <%= attributes %>>` or `<%= tag.div(**attributes) %>` has one slot whose value is the text
 * between the tag name and the bracket. The compiler only gives an open tag this slot when nothing
 * else writes attributes into it, so the slot owns every attribute the server rendered there. The
 * server writes the marker after them, and attributes keep their order, so one found behind the
 * marker was added in the browser and is left alone. After the first write the slot remembers what
 * it wrote and owns exactly that, and every copy the client makes of the element carries that along.
 */

import { ANCHOR_ATTRIBUTE, anchorEntries } from "./anchors"
import { ATTRIBUTES_SLOT_TYPE } from "./markers"
import { escapeHTML } from "./escape"
import { parseAttributeText } from "./attribute-text"

import type { ParsedAttribute } from "./attribute-text"

const LIVE_PROPERTIES = ["checked", "muted", "selected"] as const

type Held = Map<string, ParsedAttribute>
type LiveName = (typeof LIVE_PROPERTIES)[number]
type Live = [Element, LiveName, boolean]

interface PropertyRestore {
  control: Element
  path: number[] | null
  name: LiveName
  value: boolean
  after: boolean
}

export interface AttributesChange {
  index: number
  previous: Held | null
  next: Held | null
  put: ParsedAttribute[]
  removed: string[]
  lineage?: object
  properties?: PropertyRestore[]
}

const written = new WeakMap<Element, Held>()
const lineages = new WeakMap<Element, object>()

function reserved(element: Element): Set<string> {
  const names = new Set<string>([ANCHOR_ATTRIBUTE])

  for (const entry of anchorEntries(element)) {
    if (entry.attribute !== null) {
      names.add(entry.attribute.toLowerCase())
    }
  }

  return names
}

function parsedFrom(attribute: Attr): ParsedAttribute {
  return { name: attribute.name, namespace: attribute.namespaceURI, value: attribute.value }
}

function rendered(element: Element): Held {
  const attributes = [...element.attributes]
  const marker = attributes.findIndex((attribute) => attribute.name === ANCHOR_ATTRIBUTE)
  const skipped = reserved(element)
  const held: Held = new Map()

  for (const attribute of attributes.slice(0, marker === -1 ? attributes.length : marker)) {
    if (!skipped.has(attribute.name.toLowerCase())) {
      held.set(attribute.name, parsedFrom(attribute))
    }
  }

  return held
}

function owned(element: Element): Held {
  return written.get(element) ?? rendered(element)
}

export function writable(element: Element): boolean {
  return anchorEntries(element).filter((entry) => entry.type === ATTRIBUTES_SLOT_TYPE).length === 1
}

export function planAttributes(element: Element, index: number, value: string): AttributesChange | null {
  const skipped = reserved(element)
  const previous = written.get(element) ?? rendered(element)
  const next: Held = new Map()

  for (const attribute of parseAttributeText(value, element.namespaceURI)) {
    if (!skipped.has(attribute.name.toLowerCase())) {
      next.set(attribute.name, attribute)
    }
  }

  if (![...next.values()].every(settable)) {
    return null
  }

  const put = [...next.values()].filter((attribute) => element.getAttribute(attribute.name) !== attribute.value)
  const removed = [...previous.keys()].filter((name) => !next.has(name) && element.hasAttribute(name))

  return { index, previous, next, put, removed }
}

export function attributesHold(element: Element, index: number, value: string): boolean {
  const change = planAttributes(element, index, value)

  return change !== null && change.put.length === 0 && change.removed.length === 0 && sameNames(owned(element), change.next ?? new Map())
}

function sameNames(left: Held, right: Held): boolean {
  return left.size === right.size && [...left.keys()].every((name) => right.has(name))
}

export function attributesText(element: Element): string {
  return [...owned(element).keys()]
    .flatMap((name) => {
      const value = element.getAttribute(name)

      return value === null ? [] : [`${name}="${escapeHTML(value)}"`]
    })
    .join(" ")
}

export function attributesOwnedBySlots(element: Element): Set<string> {
  if (!anchorEntries(element).some((entry) => entry.type === ATTRIBUTES_SLOT_TYPE)) {
    return new Set()
  }

  return new Set(owned(element).keys())
}

export function forgetAttributes(element: Element): void {
  written.set(element, new Map())
}

export function commitAttributes(element: Element, change: AttributesChange): AttributesChange | null {
  if (change.lineage !== undefined && change.lineage !== lineageOf(element)) {
    return null
  }

  const undoing = change.properties !== undefined
  const restores = undoing ? restorable(element, change.properties ?? []) : null
  const touched = [...change.put.map((attribute) => attribute.name), ...change.removed]
  const captured = liveState(element, touched, radiosAffectedBy(element, touched, change))
  const undo: AttributesChange = { index: change.index, previous: change.next, next: change.previous, put: [], removed: [], lineage: lineageOf(element) }

  for (const name of touched) {
    const current = element.getAttributeNode(name)

    if (current) {
      undo.put.push(parsedFrom(current))
    } else {
      undo.removed.push(name)
    }
  }

  for (const name of change.removed) {
    element.removeAttribute(name)

    if (!undoing) {
      syncProperty(element, name, false)
    }
  }

  let added = false

  for (const attribute of change.put) {
    const current = element.getAttributeNode(attribute.name)

    added ||= current === null

    if (current) {
      current.value = attribute.value
    } else if (attribute.namespace) {
      element.setAttributeNS(attribute.namespace, attribute.name, attribute.value)
    } else {
      element.setAttribute(attribute.name, attribute.value)
    }

    if (!undoing) {
      syncProperty(element, attribute.name, true)
    }
  }

  if (added) {
    keepMarkerLast(element, change.put)
  }

  for (const [control, name, value] of restores ?? []) {
    writeLive(control, name, value)
  }

  undo.properties = captured.map(([control, name, value]) => ({ control, path: pathFrom(element, control), name, value, after: readLive(control, name) }))

  if (change.next) {
    written.set(element, change.next)
  } else {
    written.delete(element)
  }

  return undo
}

export function writeAttributes(element: Element, index: number, value: string): boolean {
  const change = writable(element) ? planAttributes(element, index, value) : null

  if (!change) {
    return false
  }

  commitAttributes(element, change)

  return true
}

export function copyAttributeOwnership(sources: Node[], copies: Node[]): void {
  const from = sources.flatMap((node) => elementsIn(node))
  const to = copies.flatMap((node) => elementsIn(node))

  if (from.length !== to.length) {
    return
  }

  from.forEach((element, position) => {
    const held = written.get(element)
    const lineage = lineages.get(element)

    if (held) {
      written.set(to[position], new Map(held))
    }

    if (lineage) {
      lineages.set(to[position], lineage)
    }
  })
}

function elementsIn(node: Node): Element[] {
  const elements: Element[] = []

  if (node.nodeType === Node.ELEMENT_NODE) {
    elements.push(node as Element)
  }

  if (node.nodeType === Node.ELEMENT_NODE || node.nodeType === Node.DOCUMENT_FRAGMENT_NODE) {
    elements.push(...(node as ParentNode).querySelectorAll("*"))
  }

  return elements
}

function keepMarkerLast(element: Element, put: ParsedAttribute[]): void {
  const attributes = [...element.attributes]
  const marker = attributes.findIndex((attribute) => attribute.name === ANCHOR_ATTRIBUTE)
  const putNames = new Set(put.map((attribute) => attribute.name))

  if (marker === -1 || attributes.slice(marker + 1).some((attribute) => !putNames.has(attribute.name))) {
    return
  }

  const node = attributes[marker]

  element.removeAttributeNode(node)
  element.setAttributeNode(node)
}

function lineageOf(element: Element): object {
  const existing = lineages.get(element)

  if (existing) {
    return existing
  }

  const lineage = {}

  lineages.set(element, lineage)

  return lineage
}

function settable(attribute: ParsedAttribute): boolean {
  try {
    if (attribute.namespace) {
      document.createAttributeNS(attribute.namespace, attribute.name)
    } else {
      document.createAttribute(attribute.name)
    }

    return true
  } catch {
    return false
  }
}

function touchesAny(names: string[], ...candidates: string[]): boolean {
  return candidates.some((candidate) => names.includes(candidate))
}

function radiosIn(element: Element): HTMLInputElement[] {
  return [...(element.getRootNode() as ParentNode).querySelectorAll("input")].filter((input) => input.type === "radio")
}

function upcoming(element: Element, name: string, change: Pick<AttributesChange, "put" | "removed">): string | null {
  const put = change.put.find((attribute) => attribute.name === name)

  if (put) {
    return put.value
  }

  return change.removed.includes(name) ? null : element.getAttribute(name)
}

function radiosAffectedBy(element: Element, names: string[], change: Pick<AttributesChange, "put" | "removed">): HTMLInputElement[] {
  if (element instanceof HTMLInputElement && touchesAny(names, "checked", "name", "type", "form")) {
    const groupNames = new Set([element.name, upcoming(element, "name", change) ?? ""])

    groupNames.delete("")

    return groupNames.size === 0 ? [] : radiosIn(element).filter((radio) => groupNames.has(radio.name))
  }

  if (element instanceof HTMLFormElement && touchesAny(names, "id")) {
    const ids = new Set([element.id, upcoming(element, "id", change) ?? ""])

    ids.delete("")

    const radios = radiosIn(element)
    const groupNames = new Set(radios.filter((radio) => ids.has(radio.getAttribute("form") ?? "")).map((radio) => radio.name))

    return radios.filter((radio) => groupNames.has(radio.name))
  }

  return []
}

function liveState(element: Element, names: string[], radios: HTMLInputElement[]): Live[] {
  const controls: [Element, LiveName][] = []

  if (element instanceof HTMLInputElement && touchesAny(names, "checked", "name", "type", "form")) {
    controls.push([element, "checked"])
  }

  controls.push(...radios.filter((radio) => radio !== element).map((radio): [Element, LiveName] => [radio, "checked"]))

  if (element instanceof HTMLOptionElement && touchesAny(names, "selected")) {
    const options = element.closest("select")?.options ?? []

    controls.push(...[element, ...[...options].filter((option) => option !== element)].map((option): [Element, LiveName] => [option, "selected"]))
  }

  if (element instanceof HTMLSelectElement && touchesAny(names, "multiple")) {
    controls.push(...[...element.options].map((option): [Element, LiveName] => [option, "selected"]))
  }

  if (element instanceof HTMLMediaElement && touchesAny(names, "muted")) {
    controls.push([element, "muted"])
  }

  return controls.map(([control, name]) => [control, name, readLive(control, name)])
}

function readLive(control: Element, name: LiveName): boolean {
  switch (name) {
    case "checked":
      return control instanceof HTMLInputElement && control.checked
    case "selected":
      return control instanceof HTMLOptionElement && control.selected
    case "muted":
      return control instanceof HTMLMediaElement && control.muted
  }
}

function writeLive(control: Element, name: LiveName, value: boolean): void {
  if (name === "checked" && control instanceof HTMLInputElement) {
    control.checked = value
  } else if (name === "selected" && control instanceof HTMLOptionElement) {
    control.selected = value
  } else if (name === "muted" && control instanceof HTMLMediaElement) {
    control.muted = value
  }
}

function pathFrom(element: Element, control: Element): number[] | null {
  if (control !== element && !element.contains(control)) {
    return null
  }

  const path: number[] = []

  for (let current = control; current !== element; current = current.parentElement!) {
    path.unshift([...current.parentElement!.children].indexOf(current))
  }

  return path
}

function counterpartOf(element: Element, restore: PropertyRestore): Element | null {
  const { control, path } = restore

  if (path === null) {
    return control.isConnected ? control : null
  }

  if (control === element || (control.isConnected && element.contains(control))) {
    return control
  }

  const counterpart = path.reduce<Element | null>((current, position) => current?.children[position] ?? null, element)

  if (!counterpart || counterpart.tagName !== control.tagName) {
    return null
  }

  return path.length === 0 || valueOf(counterpart) === valueOf(control) ? counterpart : null
}

function valueOf(control: Element): string | null {
  return control instanceof HTMLInputElement || control instanceof HTMLOptionElement ? control.value : null
}

function restorable(element: Element, properties: PropertyRestore[]): Live[] | null {
  const restores: Live[] = []

  for (const restore of properties) {
    const control = counterpartOf(element, restore)

    if (!control) {
      continue
    }

    if (readLive(control, restore.name) !== restore.after) {
      return null
    }

    restores.push([control, restore.name, restore.value])
  }

  return restores
}

function syncProperty(element: Element, name: string, present: boolean): void {
  const live = LIVE_PROPERTIES.find((candidate) => candidate === name)

  if (live) {
    writeLive(element, live, present)
  }
}
