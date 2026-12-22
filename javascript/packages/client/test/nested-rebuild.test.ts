import { describe, test, expect, beforeEach } from "vitest"

import { Slots } from "../src/slots/slots"
import { SLOT_EVENT } from "../src/shared/events"
import type { Payload, SlotEventDetail } from "../src/types"

const FILE = "app/views/posts/show.html.erb"

let connecting: (() => void) | null = null
let leaving: (() => void) | null = null

customElements.define("x-connecting", class extends HTMLElement {
  connectedCallback(): void {
    const hook = connecting

    connecting = null
    hook?.()
  }
})

customElements.define("x-leaving", class extends HTMLElement {
  disconnectedCallback(): void {
    const hook = leaving

    leaving = null
    hook?.()
  }
})

function mounted(html: string): Slots {
  document.body.innerHTML = `<!--herb-region:${FILE}:aaaaaaaa:0-->${html}<!--/herb-region:${FILE}-->`

  const index = new Slots()
  index.scan(document.body)

  return index
}

function payload(slots: Payload["slots"]): Payload {
  return { template: FILE, version: "aaaaaaaa", occurrence: 0, slots }
}

beforeEach(() => {
  connecting = null
  leaving = null
  document.body.innerHTML = ""
})

describe("an element that switches its conditional while it connects", () => {
  const BRANCH = `<b data-herb-slot="1:child"></b>`
  const PAGE =
    `<div><!--herb-slot:0:conditional--><!--herb-branch:0:0--><b data-herb-slot="1:child">first</b><!--/herb-slot:0--></div>` +
    `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:1--><x-connecting></x-connecting>${BRANCH}<!--herb-branch:0:2-->${BRANCH}</template>`

  test("leaves the branch it switched to", () => {
    const index = mounted(PAGE)
    const slot = index.slot(FILE, 0)!

    connecting = () => index.switchBranch(slot, 2, { 1: "third" })

    expect(index.switchBranch(slot, 1, { 1: "second" })).toBe(true)

    expect(slot.branch).toBe(2)
    expect(index.rangeOf(slot).toString()).toBe("third")
    expect(document.querySelector("x-connecting")).toBeNull()
    expect(slot.children).toHaveLength(1)
    expect(index.apply(payload({ 0: { branch: 2, slots: { 1: "updated" } } }))).toEqual({ applied: 1, deferred: [] })
    expect(index.rangeOf(slot).toString()).toBe("updated")
  })

  test("keeps the branch it replaced under that branch", () => {
    const index = mounted(PAGE)
    const slot = index.slot(FILE, 0)!

    connecting = () => index.switchBranch(slot, 2, { 1: "third" })
    index.switchBranch(slot, 1, { 1: "second" })

    expect(index.switchBranch(slot, 0)).toBe(true)
    expect(index.rangeOf(slot).toString()).toBe("first")
  })
})

describe("an element that rebuilds its keyed slot while it connects", () => {
  const PAGE =
    `<div><!--herb-slot:0:keyed:post:1--><b data-herb-slot="1:child">first</b><!--/herb-slot:0--></div>` +
    `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:item--><x-connecting></x-connecting><b data-herb-slot="1:child"></b></template>`

  test("leaves the key it rebuilt for", () => {
    const index = mounted(PAGE)
    const slot = index.slot(FILE, 0)!

    connecting = () => index.rebuildKeyed(slot, "post:3", { 1: "third" })

    expect(index.rebuildKeyed(slot, "post:2", { 1: "second" })).toBe(true)

    expect(slot.key).toBe("post:3")
    expect([...slot.items.keys()]).toEqual(["post:3"])
    expect(slot.anchor.kind === "range" && slot.anchor.start.data).toBe("herb-slot:0:keyed:post:3")
    expect(index.rangeOf(slot).toString()).toBe("third")
    expect(slot.children).toHaveLength(1)
  })

  test("applies a later payload for that key", () => {
    const index = mounted(PAGE)
    const slot = index.slot(FILE, 0)!

    connecting = () => index.rebuildKeyed(slot, "post:3", { 1: "third" })
    index.rebuildKeyed(slot, "post:2", { 1: "second" })

    expect(index.apply(payload({ 0: { key: "post:3", slots: { 1: "updated" } } }))).toEqual({ applied: 1, deferred: [] })
    expect(index.rangeOf(slot).toString()).toBe("updated")
  })
})

describe("an element that writes its slot again while it connects", () => {
  test("leaves what it wrote", () => {
    const index = mounted(`<div><!--herb-slot:0-->first<!--/herb-slot:0--></div>`)
    const slot = index.slot(FILE, 0)!
    const written: string[] = []

    index.subscribe({ valueWritten: () => written.push(index.rangeOf(slot).toString()) })
    connecting = () => index.update(slot, `<b data-herb-slot="1:child">third</b>`)

    index.update(slot, `<x-connecting></x-connecting><b data-herb-slot="1:child">second</b>`)

    expect(index.rangeOf(slot).toString()).toBe("third")
    expect(written).toEqual(["third"])
    expect(slot.children).toHaveLength(1)
  })
})

describe("a permanent element that switches its conditional while it leaves", () => {
  const KEPT = `<x-leaving id="post_tags" data-herb-permanent=""><b data-herb-slot="1:child">kept</b></x-leaving>`
  const PAGE =
    `<div><!--herb-slot:0:conditional--><!--herb-branch:0:0--><i>zero</i>${KEPT}<!--/herb-slot:0--></div>` +
    `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:1--><i>one</i>${KEPT}<!--herb-branch:0:2--><i>two</i></template>`

  test("leaves the branch it switched to", () => {
    const index = mounted(PAGE)
    const slot = index.slot(FILE, 0)!

    leaving = () => index.switchBranch(slot, 2)

    expect(index.switchBranch(slot, 1)).toBe(true)

    expect(slot.branch).toBe(2)
    expect(index.rangeOf(slot).toString()).toBe("two")
    expect(slot.children).toHaveLength(0)
  })
})

describe("a permanent element in a keyed slot that an element rebuilds while it connects", () => {
  const KEPT = `<div id="post_tags" data-herb-permanent=""><input><b data-herb-slot="1:child">kept</b></div>`
  const PAGE =
    `<div><!--herb-slot:0:keyed:post:1-->${KEPT}<!--/herb-slot:0--></div>` +
    `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:item--><x-connecting></x-connecting>${KEPT}</template>`

  test("moves the slots inside it to the item of the key it rebuilt for", () => {
    const index = mounted(PAGE)
    const slot = index.slot(FILE, 0)!
    const inner = index.slotInItem(FILE, 0, "post:1", 1)

    connecting = () => index.rebuildKeyed(slot, "post:3")
    index.rebuildKeyed(slot, "post:2")

    expect(index.slotInItem(FILE, 0, "post:3", 1)).toBe(inner)
    expect(index.apply(payload({ 0: { key: "post:3", slots: { 1: "other" } } }))).toEqual({ applied: 0, deferred: [] })
  })

  test("keeps focus inside it", () => {
    const index = mounted(PAGE)
    const slot = index.slot(FILE, 0)!
    const input = document.querySelector("input")!

    input.focus()
    connecting = () => index.rebuildKeyed(slot, "post:3")
    index.rebuildKeyed(slot, "post:2")

    expect(document.querySelector("input")).toBe(input)
    expect(document.activeElement).toBe(input)
  })
})

describe("a listener that switches the conditional it was told about", () => {
  test("leaves the switch it made as the only one built", () => {
    const index = mounted(
      `<div><!--herb-slot:0:conditional--><!--herb-branch:0:0--><i>zero</i><!--/herb-slot:0--></div>` +
        `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:1--><i>one</i><!--herb-branch:0:2--><i>two</i></template>`,
    )
    const slot = index.slot(FILE, 0)!
    const built: number[] = []
    const record = (event: Event) => {
      const detail = (event as CustomEvent<SlotEventDetail>).detail

      if (detail.operation === "built") {
        built.push(detail.built?.branches.length ?? 0)
      }
    }

    document.addEventListener(SLOT_EVENT, record)

    const unsubscribe = index.subscribe({
      branchSwitched: () => {
        unsubscribe()
        index.switchBranch(slot, 2)
      },
    })

    index.switchBranch(slot, 1)
    document.removeEventListener(SLOT_EVENT, record)

    expect(slot.branch).toBe(2)
    expect(index.rangeOf(slot).toString()).toBe("two")
    expect(built).toEqual([1])
  })
})
