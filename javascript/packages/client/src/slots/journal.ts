import { sameSlot } from "./write-queue"

import type { Inverse, Restore, RevertToken, ShownKey, Slot, SlotAddress, TransactionResult } from "../types"

const MAX_KEPT = 50

export type SlotFinder = (inverse: Inverse) => Slot | null

export interface JournalDelegate {
  addressOf(slot: Slot): SlotAddress
  shownAt(address: SlotAddress): Slot | null
  enclosing(slot: Slot): Slot[]
  keysAround(slot: Slot): ShownKey[]
  mustWait(inverse: Inverse): boolean
  afterWrites(inverses: Inverse[], write: (find: SlotFinder) => void): void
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

  deferred<T extends unknown[]>(write: (...given: T) => void): (...given: T) => void {
    const recording = this.recording

    if (!recording) {
      return write
    }

    this.awaited.add(recording)

    return (...given) => {
      if (this.reverted.has(recording)) {
        return
      }

      const previous = this.recording

      this.recording = recording

      try {
        write(...given)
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
      const undo = (find: SlotFinder) => this.undo(inverses, waiting, find)

      this.delegate.afterWrites(waiting, this.recording === inverses ? undo : this.deferred(undo))
    }

    this.undo(inverses, inverses.filter((inverse) => !held.has(inverse)))

    return true
  }

  private waitingOf(inverses: Inverse[]): Set<Inverse> {
    const waiting = new Set(inverses.filter((inverse) => this.delegate.mustWait(inverse)))

    for (const held of waiting) {
      for (const inverse of inverses) {
        if (!waiting.has(inverse) && dependent(inverse, held)) {
          waiting.add(inverse)
        }
      }
    }

    return waiting
  }

  private undo(inverses: Inverse[], undone: Inverse[], find: SlotFinder = ({ address }) => this.delegate.shownAt(address)): void {
    const previous = this.recording
    const errors: unknown[] = []

    if (previous === inverses) {
      this.recording = null
    }

    for (const inverse of [...undone].reverse()) {
      try {
        const live = find(inverse)

        if (live) {
          inverse.restore(live)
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
      keys: this.delegate.keysAround(slot),
    })
  }
}
