export const CHANGE_DEBOUNCE = 200

type PendingChange = {
  timer: NodeJS.Timeout
  changed: boolean
}

/**
 * Coalesces a burst of document changes per URI. The first change after a
 * quiet period runs right away, so a single edit still updates diagnostics
 * immediately. Changes during the burst only restart the timer, and one more
 * run follows once the document has been quiet for the delay. The callback
 * receives the URI, not a document, and is expected to look up the latest
 * content when it runs.
 */
export class ChangeDebouncer {
  private readonly pending = new Map<string, PendingChange>()
  private readonly delay: number
  private readonly run: (uri: string) => Promise<void>

  constructor(run: (uri: string) => Promise<void>, delay: number = CHANGE_DEBOUNCE) {
    this.run = run
    this.delay = delay
  }

  schedule(uri: string) {
    const pending = this.pending.get(uri)

    if (pending) {
      clearTimeout(pending.timer)
      pending.timer = this.settle(uri)
      pending.changed = true

      return
    }

    this.pending.set(uri, { timer: this.settle(uri), changed: false })

    void this.run(uri)
  }

  cancel(uri: string) {
    const pending = this.pending.get(uri)

    if (pending === undefined) return

    clearTimeout(pending.timer)
    this.pending.delete(uri)
  }

  dispose() {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer)
    }

    this.pending.clear()
  }

  private settle(uri: string): NodeJS.Timeout {
    return setTimeout(() => {
      const pending = this.pending.get(uri)

      this.pending.delete(uri)

      if (pending?.changed) void this.run(uri)
    }, this.delay)
  }
}
