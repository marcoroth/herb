import type { Inverse, Restore, RevertToken, Slot, SlotAddress, TransactionResult } from "../types"

const MAX_KEPT = 50

export interface JournalDelegate {
  addressOf(slot: Slot): SlotAddress
  slotAt(address: SlotAddress): Slot | null
  afterWrites(addresses: SlotAddress[], write: () => void): boolean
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

    const undo = () => this.undo(inverses)
    const deferred = this.recording === inverses ? undo : this.deferred(undo)

    if (!this.delegate.afterWrites(inverses.map((inverse) => inverse.address), deferred)) {
      undo()
    }

    return true
  }

  private undo(inverses: Inverse[]): void {
    const previous = this.recording

    if (previous === inverses) {
      this.recording = null
    }

    try {
      for (const { address, restore } of [...inverses].reverse()) {
        const live = this.delegate.slotAt(address)

        if (live) {
          restore(live)
        }
      }
    } finally {
      this.recording = previous
    }
  }

  record(slot: Slot, capture: () => Restore): void {
    if (!this.recording) {
      return
    }

    this.recording.push({ restore: capture(), address: this.delegate.addressOf(slot) })
  }
}
