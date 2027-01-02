import type { Slot } from "../types"

export function link(parent: Slot | null, child: Slot): void {
  if (parent === child) {
    return
  }

  if (child.parent !== parent) {
    unlink(child)
  }

  if (parent) {
    release(parent, child)
  }

  child.parent = parent

  if (parent && !parent.children.includes(child)) {
    parent.children.push(child)
  }
}

export function unlink(child: Slot): void {
  unlinkAll([child])
}

export function unlinkAll(slots: Slot[]): void {
  const removed = new Set(slots)

  for (const parent of new Set(slots.map((slot) => slot.parent))) {
    if (parent) {
      parent.children = parent.children.filter((child) => !removed.has(child))
    }
  }
}

function release(slot: Slot, from: Slot): void {
  const below = [slot, ...ancestorsOf(slot)].find((candidate) => candidate.parent === from)

  if (below) {
    unlink(below)
    below.parent = null
  }
}

export function descendantsOf(slot: Slot): Slot[] {
  const found: Slot[] = []
  const queue = [...slot.children]

  while (queue.length > 0) {
    const next = queue.shift()!

    found.push(next)
    queue.push(...next.children)
  }

  return found
}

export function ancestorsOf(slot: Slot): Slot[] {
  const found: Slot[] = []

  let current = slot.parent

  while (current) {
    found.push(current)

    current = current.parent
  }

  return found
}
