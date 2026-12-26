import { describe, test, expect, beforeEach, vi } from "vitest"

import { Slots } from "../src/slots/slots"
import { State } from "../src/state/state"
import { SLOT_EVENT } from "../src/shared/events"
import type { RuntimeDiagnostic } from "../src/shared/types"
import type { Payload, RevertToken, Slot, SlotEventDetail } from "../src/types"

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
    expect(written).toEqual(["second", "third"])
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

describe("an element that applies a payload to its slot while it connects", () => {
  const CONTENT = `<x-connecting></x-connecting><b data-herb-slot="1:child"></b>`

  test("shows the values for the branch being switched to", () => {
    const index = mounted(
      `<div><!--herb-slot:0:conditional--><!--herb-branch:0:0--><i>zero</i><!--/herb-slot:0--></div>` +
        `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:1-->${CONTENT}</template>`,
    )
    const slot = index.slot(FILE, 0)!
    const deferred: unknown[] = []

    connecting = () => deferred.push(...index.apply(payload({ 0: { branch: 1, slots: { 1: "newer" } } })).deferred)
    index.switchBranch(slot, 1, { 1: "older" })

    expect(deferred).toEqual([])
    expect(slot.branch).toBe(1)
    expect(index.rangeOf(slot).toString()).toBe("newer")
  })

  test("shows the values for the key being rebuilt for", () => {
    const index = mounted(
      `<div><!--herb-slot:0:keyed:post:1--><b data-herb-slot="1:child">first</b><!--/herb-slot:0--></div>` +
        `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:item-->${CONTENT}</template>`,
    )
    const slot = index.slot(FILE, 0)!
    const deferred: unknown[] = []

    connecting = () => deferred.push(...index.apply(payload({ 0: { key: "post:2", slots: { 1: "newer" } } })).deferred)
    index.rebuildKeyed(slot, "post:2", { 1: "older" })

    expect(deferred).toEqual([])
    expect(slot.key).toBe("post:2")
    expect(index.rangeOf(slot).toString()).toBe("newer")
  })
})

describe("an element that hides its conditional while it connects", () => {
  test("leaves it empty", () => {
    const index = mounted(
      `<div><!--herb-slot:0:conditional--><!--herb-branch:0:0--><i>zero</i><!--/herb-slot:0--></div>` +
        `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:1--><x-connecting></x-connecting>one</template>`,
    )
    const slot = index.slot(FILE, 0)!

    connecting = () => index.switchBranch(slot, null)
    index.switchBranch(slot, 1)

    expect(slot.branch).toBeNull()
    expect(index.rangeOf(slot).toString()).toBe("")
  })
})

describe("a listener that writes the slot it was told about", () => {
  const KEPT = `<div id="post_tags" data-herb-permanent=""><input></div>`

  function focused(html: string): { index: Slots; input: HTMLInputElement } {
    const index = mounted(html)
    const input = document.querySelector("input")!

    input.focus()

    return { index, input }
  }

  test("keeps focus in a permanent element when it switches the branch", () => {
    const { index, input } = focused(
      `<div><!--herb-slot:0:conditional--><!--herb-branch:0:0-->${KEPT}<!--/herb-slot:0--></div>` +
        `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:1-->one${KEPT}<!--herb-branch:0:2-->two${KEPT}</template>`,
    )
    const slot = index.slot(FILE, 0)!
    const unsubscribe = index.subscribe({
      branchSwitched: () => {
        unsubscribe()
        index.switchBranch(slot, 2)
      },
    })

    index.switchBranch(slot, 1)

    expect(slot.branch).toBe(2)
    expect(document.activeElement).toBe(input)
  })

  test("keeps focus in a permanent element when it rebuilds the keyed slot", () => {
    const { index, input } = focused(
      `<div><!--herb-slot:0:keyed:post:1-->${KEPT}<!--/herb-slot:0--></div>` +
        `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:item-->${KEPT}</template>`,
    )
    const slot = index.slot(FILE, 0)!
    const unsubscribe = index.subscribe({
      keyedRebuilt: () => {
        unsubscribe()
        index.rebuildKeyed(slot, "post:3")
      },
    })

    index.rebuildKeyed(slot, "post:2")

    expect(slot.key).toBe("post:3")
    expect(document.activeElement).toBe(input)
  })

  test("keeps focus in a permanent element when it updates the value", () => {
    const { index, input } = focused(`<div><!--herb-slot:0-->${KEPT}<!--/herb-slot:0--></div>`)
    const slot = index.slot(FILE, 0)!
    const unsubscribe = index.subscribe({
      valueWritten: () => {
        unsubscribe()
        index.update(slot, `two${KEPT}`)
      },
    })

    index.update(slot, `one${KEPT}`)

    expect(index.rangeOf(slot).toString()).toBe("two")
    expect(document.activeElement).toBe(input)
  })
})

describe("two permanent elements, the first of which writes their slot while it leaves", () => {
  test("keeps the second one where that write put it", () => {
    const leaves = `<x-leaving id="post_tags" data-herb-permanent=""></x-leaving>`
    const stays = `<p id="post_body" data-herb-permanent="">body</p>`
    const index = mounted(`<div><!--herb-slot:0-->${leaves}${stays}<!--/herb-slot:0--></div>`)
    const slot = index.slot(FILE, 0)!
    const body = document.getElementById("post_body")

    leaving = () => index.update(slot, `two${stays}`)
    index.update(slot, `one${leaves}${stays}`)

    expect(index.rangeOf(slot).toString()).toBe("twobody")
    expect(document.getElementById("post_body")).toBe(body)
  })
})

describe("an element that switches its conditional while it is removed", () => {
  test("leaves only the branch it switched to", () => {
    const index = mounted(
      `<div><!--herb-slot:0:conditional--><!--herb-branch:0:0--><x-leaving></x-leaving>zero<!--/herb-slot:0--></div>` +
        `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:1-->one<!--herb-branch:0:2-->two</template>`,
    )
    const slot = index.slot(FILE, 0)!

    leaving = () => index.switchBranch(slot, 2)
    index.switchBranch(slot, 1)

    expect(slot.branch).toBe(2)
    expect(index.rangeOf(slot).toString()).toBe("two")
  })
})

describe("an element that applies a payload hiding its conditional while it connects", () => {
  test("leaves it empty", () => {
    const index = mounted(
      `<div><!--herb-slot:0:conditional--><!--herb-branch:0:0-->zero<!--/herb-slot:0--></div>` +
        `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:1--><x-connecting></x-connecting>one</template>`,
    )
    const slot = index.slot(FILE, 0)!

    connecting = () => index.apply(payload({ 0: { branch: null } }))
    index.switchBranch(slot, 1)

    expect(slot.branch).toBeNull()
    expect(index.rangeOf(slot).toString()).toBe("")
  })
})

describe("an element that writes into its keyed slot while it connects", () => {
  const PAGE =
    `<div><!--herb-slot:0:keyed:post:1-->first<!--/herb-slot:0--></div>` +
    `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:item--><x-connecting></x-connecting>parked</template>`

  test("leaves the key the slot was rebuilt for", () => {
    const index = mounted(PAGE)
    const slot = index.slot(FILE, 0)!

    connecting = () => index.update(slot, "written")
    index.rebuildKeyed(slot, "post:2")

    expect(slot.key).toBe("post:2")
    expect(slot.anchor.kind === "range" && slot.anchor.start.data).toBe("herb-slot:0:keyed:post:2")
    expect(index.rangeOf(slot).toString()).toBe("written")
  })

  test("is built once when it applies the same payload every time it connects", () => {
    const index = mounted(PAGE)
    const slot = index.slot(FILE, 0)!
    let connects = 0

    const applying = () => {
      connects += 1

      if (connects < 5) {
        connecting = applying
      }

      index.apply(payload({ 0: { key: "post:2", slots: {} } }))
    }

    connecting = applying
    index.rebuildKeyed(slot, "post:2")

    expect(connects).toBe(1)
    expect(slot.key).toBe("post:2")
  })
})

describe("a permanent element that updates its slot while it leaves", () => {
  test("is kept by the update it made", () => {
    const editor = `<x-leaving id="post_body" data-herb-permanent=""><input value="server"></x-leaving>`
    const index = mounted(`<div><!--herb-slot:0-->${editor}<!--/herb-slot:0--></div>`)
    const slot = index.slot(FILE, 0)!
    const element = document.getElementById("post_body")
    const input = document.querySelector("input")!

    input.value = "typed"
    leaving = () => index.update(slot, `two${editor}`)
    index.update(slot, `one${editor}`)

    expect(index.rangeOf(slot).toString()).toBe("two")
    expect(document.getElementById("post_body")).toBe(element)
    expect(document.querySelector("input")?.value).toBe("typed")
  })
})

describe("a transaction that writes a slot while it is being written", () => {
  function nested(work: (index: Slots, slot: Slot) => void): { index: Slots; slot: Slot } {
    const index = mounted(`<div><!--herb-slot:0-->first<!--/herb-slot:0--></div>`)
    const slot = index.slot(FILE, 0)!
    const unsubscribe = index.subscribe({
      valueWritten: () => {
        unsubscribe()
        work(index, slot)
      },
    })

    index.update(slot, "outer")

    return { index, slot }
  }

  test("can be reverted", () => {
    let token: RevertToken | null = null

    const { index, slot } = nested((index, slot) => {
      token = index.transaction(() => index.update(slot, "inner")).token
    })

    expect(index.rangeOf(slot).toString()).toBe("inner")
    expect(token).not.toBeNull()
    expect(index.revert(token!)).toBe(true)
    expect(index.rangeOf(slot).toString()).toBe("outer")
  })

  test("writes nothing when it is reverted before its write runs", () => {
    const { index, slot } = nested((index, slot) => {
      const { token } = index.transaction(() => index.update(slot, "inner"))

      index.revert(token!)
    })

    expect(index.rangeOf(slot).toString()).toBe("outer")
  })

  test("can be reverted by a listener while its write runs", () => {
    const index = mounted(`<div><!--herb-slot:0-->first<!--/herb-slot:0--></div>`)
    const slot = index.slot(FILE, 0)!
    const reverted: boolean[] = []

    let token: RevertToken | null = null
    let writes = 0

    index.subscribe({
      valueWritten: () => {
        writes += 1

        if (writes === 1) {
          token = index.transaction(() => index.update(slot, "inner")).token
        } else if (writes === 2) {
          reverted.push(index.revert(token!))
        }
      },
    })

    index.update(slot, "outer")

    expect(reverted).toEqual([true])
    expect(index.rangeOf(slot).toString()).toBe("outer")
  })
})

describe("a transaction that is reverted while a slot it wrote is being written", () => {
  test("restores a child slot that a later write removed", () => {
    const index = mounted(`<div><!--herb-slot:0--><!--herb-slot:1-->first<!--/herb-slot:1--><!--/herb-slot:0--></div>`)
    const parent = index.slot(FILE, 0)!
    const { token } = index.transaction(() => {
      index.update(index.slot(FILE, 1)!, "changed")
      index.update(parent, "replaced")
    })
    const unsubscribe = index.subscribe({
      valueWritten: () => {
        unsubscribe()
        index.revert(token!)
      },
    })

    index.update(parent, "outer")

    expect(index.rangeOf(parent).toString()).toBe("first")
  })

  test("keeps the branch that is shown until its content is restored", () => {
    const index = mounted(
      `<div><!--herb-slot:0:conditional--><!--herb-branch:0:0-->zero<!--/herb-slot:0--></div>` +
        `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:1-->one<!--herb-branch:0:2-->two</template>`,
    )
    const slot = index.slot(FILE, 0)!
    const { token } = index.transaction(() => index.switchBranch(slot, 1))
    const seen: [number | null, string][] = []
    const unsubscribe = index.subscribe({
      branchSwitched: () => {
        unsubscribe()
        index.revert(token!)
        seen.push([slot.branch, index.rangeOf(slot).toString()])
      },
    })

    index.switchBranch(slot, 2)

    expect(seen).toEqual([[2, "two"]])
    expect(slot.branch).toBe(0)
    expect(index.rangeOf(slot).toString()).toBe("zero")
  })

  test("restores the key when an element reverts it while it connects", () => {
    const index = mounted(
      `<div><!--herb-slot:0:keyed:post:1-->first<!--/herb-slot:0--></div>` +
        `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:item--><x-connecting></x-connecting>parked</template>`,
    )
    const slot = index.slot(FILE, 0)!
    const { token } = index.transaction(() => index.rebuildKeyed(slot, "post:2"))

    connecting = () => index.revert(token!)
    index.rebuildKeyed(slot, "post:3")

    expect(slot.key).toBe("post:1")
    expect(slot.anchor.kind === "range" && slot.anchor.start.data).toBe("herb-slot:0:keyed:post:1")
    expect([...slot.items.keys()]).toEqual(["post:1"])
    expect(index.rangeOf(slot).toString()).toBe("first")
  })
})

describe("a transaction that wrote an element's content and a slot inside it", () => {
  test("restores the slot after the element", () => {
    const index = mounted(`<section data-herb-slot="0:child"><b><!--herb-slot:1-->first<!--/herb-slot:1--></b></section>`)
    const container = index.slot(FILE, 0)!
    const { token } = index.transaction(() => {
      index.update(index.slot(FILE, 1)!, "changed")
      index.update(container, "replaced")
    })
    const unsubscribe = index.subscribe({
      valueWritten: () => {
        unsubscribe()
        index.revert(token!)
      },
    })

    index.update(container, "outer")

    expect(document.querySelector("section")!.textContent).toBe("first")
  })

  test("restores the slot after an element in a collection item", () => {
    const index = mounted(
      `<ul><!--herb-slot:0:collection--><!--herb-item:0:a--><li data-herb-slot="1:child"><b><!--herb-slot:2-->first<!--/herb-slot:2--></b></li><!--/herb-item:0--><!--/herb-slot:0--></ul>`,
    )
    const { slots } = index.slot(FILE, 0)!.items.get("a")!
    const container = slots.get(1)!
    const { token } = index.transaction(() => {
      index.update(slots.get(2)!, "changed")
      index.update(container, "replaced")
    })
    const unsubscribe = index.subscribe({
      valueWritten: () => {
        unsubscribe()
        index.revert(token!)
      },
    })

    index.update(container, "outer")

    expect(document.querySelector("li")!.textContent).toBe("first")
  })
})

describe("a slot that shares a transaction with one being written", () => {
  const PAGE = `<div><p><!--herb-slot:0-->first<!--/herb-slot:0--></p><p><!--herb-slot:1-->second<!--/herb-slot:1--></p></div>`

  test("keeps a write made after the transaction is reverted", () => {
    const index = mounted(PAGE)
    const active = index.slot(FILE, 1)!
    const { token } = index.transaction(() => {
      index.update(index.slot(FILE, 0)!, "changed")
      index.update(active, "changed too")
    })
    const unsubscribe = index.subscribe({
      valueWritten: () => {
        unsubscribe()
        index.revert(token!)
        index.update(index.slot(FILE, 0)!, "latest")
      },
    })

    index.update(active, "outer")

    expect(index.rangeOf(index.slot(FILE, 0)!).toString()).toBe("latest")
    expect(index.rangeOf(active).toString()).toBe("second")
  })

  test("keeps a write to a nested region made after the transaction is reverted", () => {
    const partial = "app/views/posts/_post.html.erb"
    const index = mounted(
      `<div><p><!--herb-region:${partial}:aaaaaaaa:0--><!--herb-slot:0-->first<!--/herb-slot:0--><!--/herb-region:${partial}--></p><p><!--herb-slot:1-->second<!--/herb-slot:1--></p></div>`,
    )
    const nested = index.slot(partial, 0)!
    const active = index.slot(FILE, 1)!
    const { token } = index.transaction(() => {
      index.update(nested, "changed")
      index.update(active, "changed too")
    })
    const unsubscribe = index.subscribe({
      valueWritten: () => {
        unsubscribe()
        index.revert(token!)
        index.update(nested, "latest")
      },
    })

    index.update(active, "outer")

    expect(index.rangeOf(nested).toString()).toBe("latest")
    expect(index.rangeOf(active).toString()).toBe("second")
  })

  test("keeps an attribute written after the transaction is reverted", () => {
    const index = mounted(`<div><a data-herb-slot="0:attribute:class" class="first">link</a><!--herb-slot:1-->second<!--/herb-slot:1--></div>`)
    const attribute = index.slot(FILE, 0)!
    const active = index.slot(FILE, 1)!
    const { token } = index.transaction(() => {
      index.setAttribute(attribute, "changed")
      index.update(active, "changed too")
    })
    const unsubscribe = index.subscribe({
      valueWritten: () => {
        unsubscribe()
        index.revert(token!)
        index.setAttribute(attribute, "latest")
      },
    })

    index.update(active, "outer")

    expect(document.querySelector("a")!.className).toBe("latest")
    expect(index.rangeOf(active).toString()).toBe("second")
  })
})

describe("a subscriber that throws while a transaction is reverted", () => {
  const COLLECTION =
    `<ul><!--herb-slot:0:collection--><!--herb-item:0:a--><li>a</li><!--/herb-item:0--><!--herb-item:0:b--><li>b</li><!--/herb-item:0--><!--/herb-slot:0--></ul>` +
    `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:item--><!--herb-item:0:--><li>new</li><!--/herb-item:0--></template>`

  test("does not hold back the other slots", () => {
    const index = mounted(`<div><p><!--herb-slot:0-->first<!--/herb-slot:0--></p><p><!--herb-slot:1-->second<!--/herb-slot:1--></p></div>`)
    const { token } = index.transaction(() => {
      index.update(index.slot(FILE, 0)!, "changed")
      index.update(index.slot(FILE, 1)!, "changed too")
    })

    let writes = 0

    index.subscribe({
      valueWritten: () => {
        writes += 1

        throw new Error(`write ${writes} failed`)
      },
    })

    expect(() => index.revert(token!)).toThrow("write 1 failed")
    expect([0, 1].map((slot) => index.rangeOf(index.slot(FILE, slot)!).toString())).toEqual(["first", "second"])
  })

  test("still restores a conditional that showed no branch", () => {
    const index = mounted(
      `<div><!--herb-slot:0:conditional--><!--/herb-slot:0--></div>` +
        `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:1-->one</template>`,
    )
    const slot = index.slot(FILE, 0)!
    const { token } = index.transaction(() => index.switchBranch(slot, 1))

    index.subscribe({
      valueWritten: () => {
        throw new Error("subscriber failed")
      },
    })

    expect(() => index.revert(token!)).toThrow("subscriber failed")
    expect([slot.branch, index.rangeOf(slot).toString()]).toEqual([null, ""])
  })

  test("still removes the item that was added", () => {
    const index = mounted(COLLECTION)
    const slot = index.slot(FILE, 0)!
    const { token } = index.transaction(() => index.addItem(slot, "c"))

    index.subscribe({
      itemRemoved: () => {
        throw new Error("subscriber failed")
      },
    })

    expect(() => index.revert(token!)).toThrow("subscriber failed")
    expect([...slot.items.keys()]).toEqual(["a", "b"])
    expect(document.querySelector("ul")!.textContent).toBe("ab")
  })

  test("still puts the items back in order", () => {
    const index = mounted(COLLECTION)
    const slot = index.slot(FILE, 0)!
    const { token } = index.transaction(() => index.reconcileItems(slot, ["b", "a"]))

    index.subscribe({
      itemsMoving: () => {
        throw new Error("subscriber failed")
      },
    })

    expect(() => index.revert(token!)).toThrow("subscriber failed")
    expect(document.querySelector("ul")!.textContent).toBe("ab")
  })
})

describe("a subscriber that throws while queued writes run", () => {
  test("does not hold back the writes queued after it", () => {
    const index = mounted(`<div><!--herb-slot:0-->first<!--/herb-slot:0--></div>`)
    const slot = index.slot(FILE, 0)!

    let writes = 0

    index.subscribe({
      valueWritten: () => {
        writes += 1

        if (writes === 1) {
          index.update(slot, "throwing")
          index.update(slot, "last")
        } else if (writes === 2) {
          throw new Error("subscriber failed")
        }
      },
    })

    expect(() => index.update(slot, "outer")).toThrow("subscriber failed")
    expect(index.rangeOf(slot).toString()).toBe("last")
  })

  test("reports the first error when thousands of them throw", () => {
    const index = mounted(`<div><!--herb-slot:0-->first<!--/herb-slot:0--></div>`)
    const slot = index.slot(FILE, 0)!

    let writes = 0

    index.subscribe({
      valueWritten: () => {
        writes += 1

        if (writes > 1) {
          throw new Error(`write ${writes} failed`)
        }

        for (let count = 1; count <= 1000; count += 1) {
          index.update(slot, `write ${count}`)
        }
      },
    })

    expect(() => index.update(slot, "outer")).toThrow("write 2 failed")
    expect(index.rangeOf(slot).toString()).toBe("write 1000")
  })
})

describe("a queued write to a slot that an earlier queued write removed", () => {
  test("is dropped and leaves the new content", () => {
    const index = mounted(`<div><!--herb-slot:0--><!--herb-slot:1-->first<!--/herb-slot:1--><!--/herb-slot:0--></div>`)
    const parent = index.slot(FILE, 0)!
    const child = index.slot(FILE, 1)!

    connecting = () => {
      index.update(parent, `<!--herb-slot:1-->new<!--/herb-slot:1-->`)
      index.update(child, "late")
    }

    index.update(child, `<x-connecting></x-connecting>`)

    expect(index.rangeOf(parent).toString()).toBe("new")
  })
})

describe("a listener that writes a slot again while the permanent element holding it leaves", () => {
  test("leaves the last write", () => {
    const widget = `<x-leaving id="widget" data-herb-permanent=""><!--herb-slot:1-->old<!--/herb-slot:1--></x-leaving>`
    const index = mounted(`<div><!--herb-slot:0-->${widget}<!--/herb-slot:0--></div>`)
    const parent = index.slot(FILE, 0)!
    const child = index.slot(FILE, 1)!
    const element = document.getElementById("widget")

    leaving = () => {
      const unsubscribe = index.subscribe({
        valueWritten: () => {
          unsubscribe()
          index.update(child, "second")
        },
      })

      index.update(child, "first")
    }

    index.update(parent, `new ${widget}`)

    expect(document.getElementById("widget")).toBe(element)
    expect(index.rangeOf(parent).toString()).toBe("new second")
  })
})

describe("a listener that writes a slot thousands of times while it is being written", () => {
  test("leaves the last write", () => {
    const index = mounted(`<div><!--herb-slot:0-->first<!--/herb-slot:0--></div>`)
    const slot = index.slot(FILE, 0)!
    const unsubscribe = index.subscribe({
      valueWritten: () => {
        unsubscribe()

        for (let count = 1; count <= 4000; count += 1) {
          index.update(slot, `write ${count}`)
        }
      },
    })

    index.update(slot, "outer")

    expect(index.rangeOf(slot).toString()).toBe("write 4000")
  })
})

describe("a focus handler that applies a newer payload", () => {
  const CONTENT = `<b data-herb-slot="1:child"></b><div id="post_tags" data-herb-permanent=""><input></div>`
  const PAGE =
    `<div><!--herb-slot:0:conditional--><!--herb-branch:0:0-->${CONTENT}<!--/herb-slot:0--></div>` +
    `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:1-->${CONTENT}<!--herb-branch:0:2-->${CONTENT}</template>`

  function applying(handler: (index: Slots, slot: Slot) => void): string {
    const index = mounted(PAGE)
    const slot = index.slot(FILE, 0)!
    const input = document.querySelector("input")!

    input.focus()
    input.addEventListener("focus", () => handler(index, slot), { once: true })
    index.apply(payload({ 0: { branch: 1, slots: { 1: "older" } } }))

    return index.rangeOf(slot).toString()
  }

  test("keeps its values", () => {
    expect(applying((index) => index.apply(payload({ 0: { branch: 1, slots: { 1: "newer" } } })))).toBe("newer")
  })

  test("keeps the values of the same branch when it switches away and back", () => {
    const text = applying((index, slot) => {
      index.switchBranch(slot, 2, { 1: "away" })
      index.switchBranch(slot, 1, { 1: "newer" })
    })

    expect(text).toBe("newer")
  })
})

describe("a state that picks a branch without markup while a slot inside its conditional is being written", () => {
  test("reports the missing branch", () => {
    const index = mounted(
      `<div><!--herb-slot:0:conditional--><!--herb-branch:0:0--><p><!--herb-slot:1-->zero<!--/herb-slot:1--></p><!--/herb-slot:0--></div>`,
    )

    document.body.insertAdjacentHTML(
      "beforeend",
      `<template data-herb-dependencies>${JSON.stringify({
        state: {},
        states: {
          [FILE]: {
            version: "aaaaaaaa",
            declarations: [{ name: "missing", kind: "boolean", default: "false", value: false, scope: "region" }],
            reads: {},
            conditionals: { 0: { arms: [["missing", null, 2]], else: 0 } },
          },
        },
      })}</template>`,
    )

    const codes: (string | undefined)[] = []
    const state = new State(index, { refetch: "off" })

    state.adopt()
    connecting = () => state.setState({ missing: true })
    vi.stubGlobal("HerbDevTools", { report: (diagnostic: RuntimeDiagnostic | RuntimeDiagnostic[]) => codes.push(...[diagnostic].flat().map(({ code }) => code)) })
    index.update(index.slot(FILE, 1)!, `<x-connecting></x-connecting>`)
    vi.unstubAllGlobals()

    expect(codes).toEqual(["herb-no-parked-branch"])
  })
})

describe("a state that goes off and on again while a slot inside its conditional is being written", () => {
  test("keeps the branch it shows", () => {
    const index = mounted(
      `<div><!--herb-slot:0:conditional--><!--herb-branch:0:0--><p><!--herb-slot:1-->zero<!--/herb-slot:1--></p><!--/herb-slot:0--></div>`,
    )

    document.body.insertAdjacentHTML(
      "beforeend",
      `<template data-herb-dependencies>${JSON.stringify({
        state: {},
        states: {
          [FILE]: {
            version: "aaaaaaaa",
            declarations: [{ name: "open", kind: "boolean", default: "true", value: true, scope: "region" }],
            reads: {},
            conditionals: { 0: { arms: [["open", null, 0]], else: null } },
          },
        },
      })}</template>`,
    )

    const state = new State(index, { refetch: "off" })
    const slot = index.slot(FILE, 0)!

    state.adopt()

    connecting = () => {
      state.setState({ open: false })
      state.setState({ open: true })
    }

    index.update(index.slot(FILE, 1)!, `<x-connecting></x-connecting>new`)

    expect(slot.branch).toBe(0)
    expect(index.rangeOf(slot).toString()).toBe("new")
  })
})

describe("a state that goes off and on again before its view transition runs", () => {
  test("keeps the branch it shows", async () => {
    const index = mounted(
      `<div><!--herb-slot:0:conditional--><!--herb-branch:0:0-->shown<!--/herb-slot:0--><i data-herb-transition></i></div>`,
    )

    document.body.insertAdjacentHTML(
      "beforeend",
      `<template data-herb-dependencies>${JSON.stringify({
        state: {},
        states: {
          [FILE]: {
            version: "aaaaaaaa",
            declarations: [{ name: "open", kind: "boolean", default: "true", value: true, scope: "region" }],
            reads: {},
            conditionals: { 0: { arms: [["open", null, 0]], else: null } },
          },
        },
      })}</template>`,
    )

    const updates: Promise<void>[] = []
    const transition = vi.spyOn(document, "startViewTransition").mockImplementation((update) => {
      const finished = Promise.resolve().then(() => (update as () => void)())

      updates.push(finished)

      return { finished, ready: finished, updateCallbackDone: finished, skipTransition: () => {} } as unknown as ViewTransition
    })

    const state = new State(index, { refetch: "off" })
    const slot = index.slot(FILE, 0)!

    state.adopt()
    state.setState({ open: false })
    state.setState({ open: true })

    await Promise.all(updates)

    transition.mockRestore()

    expect(updates).toHaveLength(1)
    expect(slot.branch).toBe(0)
    expect(index.rangeOf(slot).toString()).toBe("shown")
  })
})

describe("a listener told that a branch switched", () => {
  test("sees the new branch when its statics have no branch marker", () => {
    const index = mounted(`<div><!--herb-slot:0:conditional--><!--herb-branch:0:0-->zero<!--/herb-slot:0--></div>`)
    const seen: (number | null)[] = []

    index.subscribe({ branchSwitched: (slot) => seen.push(slot.branch) })
    index.apply(payload({ 0: { branch: 1, statics: "one", slots: {} } }))

    expect(seen).toEqual([1])
  })
})
