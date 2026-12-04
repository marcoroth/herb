export const CHANGE_DEBOUNCE = 200

/**
 * Coalesces a burst of document changes into a single run per URI, so typing
 * or pasting does not queue one full parse and lint per keystroke on the
 * server's only thread. The callback receives the URI, not a document, and is
 * expected to look up the latest content when it runs.
 */
export class ChangeDebouncer {
  private readonly pending = new Map<string, NodeJS.Timeout>()
  private readonly delay: number
  private readonly run: (uri: string) => Promise<void>

  constructor(run: (uri: string) => Promise<void>, delay: number = CHANGE_DEBOUNCE) {
    this.run = run
    this.delay = delay
  }

  schedule(uri: string) {
    this.cancel(uri)

    this.pending.set(uri, setTimeout(() => {
      this.pending.delete(uri)
      void this.run(uri)
    }, this.delay))
  }

  cancel(uri: string) {
    const timer = this.pending.get(uri)

    if (timer === undefined) return

    clearTimeout(timer)
    this.pending.delete(uri)
  }

  dispose() {
    for (const timer of this.pending.values()) {
      clearTimeout(timer)
    }

    this.pending.clear()
  }
}
