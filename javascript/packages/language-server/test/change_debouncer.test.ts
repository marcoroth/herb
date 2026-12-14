import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

import { ChangeDebouncer } from "../src/change_debouncer"

const FIRST = "file:///work/app/views/first.html.erb"
const SECOND = "file:///work/app/views/second.html.erb"

describe("ChangeDebouncer", () => {
  let runs: string[]
  let debouncer: ChangeDebouncer

  beforeEach(() => {
    vi.useFakeTimers()

    runs = []
    debouncer = new ChangeDebouncer(async uri => { runs.push(uri) }, 200)
  })

  afterEach(() => {
    debouncer.dispose()
    vi.useRealTimers()
  })

  test("runs a single change right away", () => {
    debouncer.schedule(FIRST)

    expect(runs).toEqual([FIRST])
  })

  test("does not run again after a single change settles", () => {
    debouncer.schedule(FIRST)
    vi.advanceTimersByTime(1000)

    expect(runs).toEqual([FIRST])
  })

  test("runs at the start and once at the end of a burst", () => {
    for (let i = 0; i < 500; i++) {
      debouncer.schedule(FIRST)
      vi.advanceTimersByTime(10)
    }

    expect(runs).toEqual([FIRST])

    vi.advanceTimersByTime(200)

    expect(runs).toEqual([FIRST, FIRST])
  })

  test("waits for the delay after the last change", () => {
    debouncer.schedule(FIRST)
    vi.advanceTimersByTime(150)
    debouncer.schedule(FIRST)
    vi.advanceTimersByTime(150)

    expect(runs).toEqual([FIRST])

    vi.advanceTimersByTime(50)

    expect(runs).toEqual([FIRST, FIRST])
  })

  test("runs right away again once the document has been quiet", () => {
    debouncer.schedule(FIRST)
    vi.advanceTimersByTime(200)
    debouncer.schedule(FIRST)

    expect(runs).toEqual([FIRST, FIRST])
  })

  test("debounces each document independently", () => {
    debouncer.schedule(FIRST)
    debouncer.schedule(FIRST)
    vi.advanceTimersByTime(100)
    debouncer.schedule(SECOND)
    debouncer.schedule(SECOND)
    vi.advanceTimersByTime(100)

    expect(runs).toEqual([FIRST, SECOND, FIRST])

    vi.advanceTimersByTime(100)

    expect(runs).toEqual([FIRST, SECOND, FIRST, SECOND])
  })

  test("cancel drops the pending run for that document only", () => {
    debouncer.schedule(FIRST)
    debouncer.schedule(FIRST)
    debouncer.schedule(SECOND)
    debouncer.schedule(SECOND)
    debouncer.cancel(FIRST)

    vi.advanceTimersByTime(200)

    expect(runs).toEqual([FIRST, SECOND, SECOND])
  })

  test("runs right away after a cancel", () => {
    debouncer.schedule(FIRST)
    debouncer.cancel(FIRST)
    debouncer.schedule(FIRST)

    expect(runs).toEqual([FIRST, FIRST])
  })

  test("dispose drops every pending run", () => {
    debouncer.schedule(FIRST)
    debouncer.schedule(FIRST)
    debouncer.schedule(SECOND)
    debouncer.schedule(SECOND)
    debouncer.dispose()

    vi.advanceTimersByTime(200)

    expect(runs).toEqual([FIRST, SECOND])
  })
})
