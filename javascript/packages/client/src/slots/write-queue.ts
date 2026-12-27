import type { SlotAddress } from "../types"

export const WHOLE_REGION = -1

type Order = number[]

interface Turn {
  order: Order
  made: number
}

export interface Place {
  address: SlotAddress
  within: SlotAddress[]
}

export interface QueuedWrite {
  places: Place[]
  follows: boolean
  ready: () => boolean
  write: () => void
}

interface Entry extends QueuedWrite {
  order: Order
}

function precedes(left: Order, right: Order): boolean {
  for (let position = 0; position < Math.min(left.length, right.length); position += 1) {
    if (left[position] !== right[position]) {
      return left[position] < right[position]
    }
  }

  return left.length < right.length
}

export function sameSlot(left: SlotAddress, right: SlotAddress): boolean {
  return (
    left.region.file === right.region.file &&
    left.region.version === right.region.version &&
    left.region.occurrence === right.region.occurrence &&
    left.index === right.index &&
    left.path.length === right.path.length &&
    left.path.every((step, position) => step.collection === right.path[position].collection && step.key === right.path[position].key)
  )
}

function touches(entry: Entry, place: Place): boolean {
  return entry.places.some(
    ({ address, within }) =>
      sameSlot(address, place.address) ||
      place.within.some((outer) => sameSlot(address, outer)) ||
      (entry.follows && within.some((outer) => sameSlot(outer, place.address))),
  )
}

export class WriteQueue {
  private entries: Entry[] = []
  private holding = false
  private outer: Turn = { order: [], made: 0 }
  private turn = this.outer

  get empty(): boolean {
    return this.entries.length === 0
  }

  add(queued: QueuedWrite): void {
    const entry: Entry = { ...queued, order: this.next(), ready: () => queued.ready() && !(queued.follows && this.blocked(queued.places, entry.order)) }

    this.turn.made += 1

    let position = this.entries.length

    while (position > 0 && precedes(entry.order, this.entries[position - 1].order)) {
      position -= 1
    }

    this.entries.splice(position, 0, entry)
  }

  blocks(place: Place): boolean {
    return this.blocked([place], this.next())
  }

  hold<T>(work: () => T): T {
    const order = this.next()

    this.turn.made += 1

    if (this.holding) {
      return this.during({ order, made: 0 }, work)
    }

    this.holding = true

    try {
      return this.during({ order, made: 0 }, work)
    } finally {
      this.holding = false
      this.flush()
    }
  }

  outside<T>(work: () => T): T {
    return this.during(this.outer, work)
  }

  flush(): void {
    if (this.holding) {
      return
    }

    const errors: unknown[] = []

    this.holding = true

    try {
      let position = this.entries.findIndex((entry) => entry.ready())

      while (position !== -1) {
        const [{ order, write }] = this.entries.splice(position, 1)

        try {
          this.during({ order, made: 0 }, write)
        } catch (error) {
          errors.push(error)
        }

        position = this.entries.findIndex((entry) => entry.ready())
      }
    } finally {
      this.holding = false
    }

    if (errors.length > 0) {
      throw errors[0]
    }
  }

  private next(): Order {
    return [...this.turn.order, this.turn.made + 1]
  }

  private blocked(places: Place[], order: Order): boolean {
    for (const entry of this.entries) {
      if (!precedes(entry.order, order)) {
        return false
      }

      if (places.some((place) => touches(entry, place))) {
        return true
      }
    }

    return false
  }

  private during<T>(turn: Turn, work: () => T): T {
    const previous = this.turn

    this.turn = turn

    try {
      return work()
    } finally {
      this.turn = previous
    }
  }
}
