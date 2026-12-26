import type { Inverse, Restore, RevertToken, Slot, SlotAddress, TransactionResult } from "../types"

const MAX_KEPT = 50

export interface JournalDelegate {
  addressOf(slot: Slot): SlotAddress
  slotAt(address: SlotAddress): Slot | null
  enclosing(slot: Slot): Slot[]
  isBusy(address: SlotAddress): boolean
  afterWrites(addresses: SlotAddress[], write: () => void): void
}

function sameSlot(left: SlotAddress, right: SlotAddress): boolean {
  return (
    left.region === right.region &&
    left.index === right.index &&
    left.path.length === right.path.length &&
    left.path.every((step, position) => step.collection === right.path[position].collection && step.key === right.path[position].key)
  )
}

function dependent(left: Inverse, right: Inverse): boolean {
  return (
    sameSlot(left.address, right.address) ||
    left.within.some((address) => sameSlot(address, right.address)) ||
    right.within.some((address) => sameSlot(address, left.address))
  )
}

export class Journal {
  private delegate: JournalDelegate
  private kept = new Map<RevertToken, Inverse[]>()
  private recording: Inverse[] | null = null
  private awaited = new WeakSet<Inverse[]>()
  private reverted = new WeakSet<Inverse[]>()
  private nextToken = 1

  constructor(delegate: JournalDelegate) {
    this.delegate = delegate
  }

  transaction<T>(work: () => T): TransactionResult<T> {
    if (this.recording) {
      return { token: null, result: work() }
    }

    const inverses: Inverse[] = []

    this.recording = inverses

    let result: T

    try {
      result = work()
    } finally {
      this.recording = null
    }

    if (inverses.length === 0 && !this.awaited.has(inverses)) {
      return { token: null, result }
    }

    const token = this.nextToken++

    this.kept.set(token, inverses)

    if (this.kept.size > MAX_KEPT) {
      const oldest = this.kept.keys().next().value

      if (oldest !== undefined) {
        this.kept.delete(oldest)
      }
    }

    return { token, result }
  }

  deferred(write: () => void): () => void {
    const recording = this.recording

    if (!recording) {
      return write
    }

    this.awaited.add(recording)

    return () => {
      if (this.reverted.has(recording)) {
        return
      }

      const previous = this.recording

      this.recording = recording

      try {
        write()
      } finally {
        this.recording = previous
      }
    }
  }

  revert(token: RevertToken): boolean {
    const inverses = this.kept.get(token)

    if (!inverses) {
      return false
    }

    this.kept.delete(token)
    this.reverted.add(inverses)

    const held = this.waitingOf(inverses)
    const waiting = inverses.filter((inverse) => held.has(inverse))

    if (waiting.length > 0) {
      const undo = () => this.undo(inverses, waiting)

      this.delegate.afterWrites(waiting.map((inverse) => inverse.address), this.recording === inverses ? undo : this.deferred(undo))
    }

    this.undo(inverses, inverses.filter((inverse) => !held.has(inverse)))

    return true
  }

  private waitingOf(inverses: Inverse[]): Set<Inverse> {
    const waiting = new Set(inverses.filter((inverse) => this.delegate.isBusy(inverse.address)))

    for (const held of waiting) {
      for (const inverse of inverses) {
        if (!waiting.has(inverse) && dependent(inverse, held)) {
          waiting.add(inverse)
        }
      }
    }

    return waiting
  }

  private undo(inverses: Inverse[], undone: Inverse[]): void {
    const previous = this.recording
    const errors: unknown[] = []

    if (previous === inverses) {
      this.recording = null
    }

    for (const { address, restore } of [...undone].reverse()) {
      try {
        const live = this.delegate.slotAt(address)

        if (live) {
          restore(live)
        }
      } catch (error) {
        errors.push(error)
      }
    }

    this.recording = previous

    if (errors.length > 0) {
      throw errors[0]
    }
  }

  record(slot: Slot, capture: () => Restore): void {
    if (!this.recording) {
      return
    }

    this.recording.push({
      restore: capture(),
      address: this.delegate.addressOf(slot),
      within: this.delegate.enclosing(slot).map((outer) => this.delegate.addressOf(outer)),
    })
  }
}
