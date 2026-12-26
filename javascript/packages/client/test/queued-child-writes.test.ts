import { describe, test, expect, beforeEach } from "vitest"

import { Slots } from "../src/slots/slots"
import { State } from "../src/state/state"
import { Outbox } from "../src/outbox/outbox"
import type { Payload, RevertToken, Slot } from "../src/types"

const FILE = "app/views/posts/show.html.erb"
const PARTIAL = "app/views/posts/_post.html.erb"

function mounted(html: string): Slots {
  document.body.innerHTML = `<!--herb-region:${FILE}:aaaaaaaa:0-->${html}<!--/herb-region:${FILE}-->`

  const index = new Slots()
  index.scan(document.body)

  return index
}

function payload(slots: Payload["slots"]): Payload {
  return { template: FILE, version: "aaaaaaaa", occurrence: 0, slots }
}

function child(text: string): string {
  return `<!--herb-slot:1-->${text}<!--/herb-slot:1-->`
}

function once(index: Slots, event: "valueWritten" | "branchSwitched" | "keyedRebuilt", work: () => void): void {
  const unsubscribe = index.subscribe({
    [event]: () => {
      unsubscribe()
      work()
    },
  })
}

function text(index: Slots, slot = 0): string {
  return index.rangeOf(index.slot(FILE, slot)!).toString()
}

beforeEach(() => {
  document.body.innerHTML = ""
})

describe("a write to a child slot made after a queued change to its parent", () => {
  const PAGE = `<div><!--herb-slot:0-->${child("c")}<!--/herb-slot:0--></div>`

  function writing(work: (index: Slots, parent: Slot) => void): Slots {
    const index = mounted(PAGE)
    const parent = index.slot(FILE, 0)!

    once(index, "valueWritten", () => work(index, parent))
    index.update(parent, child("outer"))

    return index
  }

  test("stays when the parent is updated", () => {
    const index = writing((index, parent) => {
      index.update(parent, child("again"))
      expect(index.update(index.slot(FILE, 1)!, "latest")).toEqual({ regions: [], slots: [] })
    })

    expect(text(index)).toBe("latest")
  })

  test("stays when it sets text", () => {
    const index = writing((index, parent) => {
      index.update(parent, child("again"))
      expect(index.setText(index.slot(FILE, 1)!, "latest")).toBe(true)
    })

    expect(text(index)).toBe("latest")
  })

  test("stays when it comes from a payload", () => {
    const index = writing((index, parent) => {
      index.update(parent, child("again"))
      expect(index.apply(payload({ 1: "latest" }))).toEqual({ applied: 0, deferred: [] })
    })

    expect(text(index)).toBe("latest")
  })

  test("runs in the order the writes were made", () => {
    const index = writing((index, parent) => {
      index.update(parent, child("again"))
      index.update(index.slot(FILE, 1)!, "first")
      index.update(parent, child("once more"))
      index.update(index.slot(FILE, 1)!, "second")
      index.setText(index.slot(FILE, 1)!, "latest")
    })

    expect(text(index)).toBe("latest")
  })

  test("gives way to a later change to the parent", () => {
    const index = writing((index, parent) => {
      index.update(parent, child("again"))
      index.update(index.slot(FILE, 1)!, "older")
      index.update(parent, child("newest"))
    })

    expect(text(index)).toBe("newest")
  })

  test("gives way to a child write made while the queued change runs", () => {
    const index = writing((index, parent) => {
      index.update(parent, child("again"))
      index.update(index.slot(FILE, 1)!, "older")
      once(index, "valueWritten", () => index.update(index.slot(FILE, 1)!, "newest"))
    })

    expect(text(index)).toBe("newest")
  })

  test("is dropped when the new content has no such slot", () => {
    const index = writing((index, parent) => {
      index.update(parent, "plain")
      index.update(index.slot(FILE, 1)!, "latest")
    })

    expect(text(index)).toBe("plain")
  })

  test("stays when a transaction that changed the parent is reverted", () => {
    const index = mounted(PAGE)
    const parent = index.slot(FILE, 0)!
    const { token } = index.transaction(() => index.update(parent, child("changed")))

    once(index, "valueWritten", () => {
      expect(index.revert(token!)).toBe(true)
      index.update(index.slot(FILE, 1)!, "latest")
    })
    index.update(parent, child("outer"))

    expect(text(index)).toBe("latest")
  })

  test("can be reverted with its transaction", () => {
    let token: RevertToken | null = null

    const index = writing((index, parent) => {
      index.update(parent, child("again"))
      token = index.transaction(() => index.update(index.slot(FILE, 1)!, "latest")).token
    })

    expect(text(index)).toBe("latest")
    expect(index.revert(token!)).toBe(true)
    expect(text(index)).toBe("again")
  })

  test("does not run when its transaction is reverted first", () => {
    const index = writing((index, parent) => {
      index.update(parent, child("again"))

      const { token } = index.transaction(() => index.update(index.slot(FILE, 1)!, "latest"))

      index.revert(token!)
    })

    expect(text(index)).toBe("again")
  })
})

describe("a claim made after a queued change to the slot around it", () => {
  test("holds for the slot that replaces the claimed one", () => {
    const index = mounted(`<div><!--herb-slot:0-->${child("c")}<!--/herb-slot:0--></div>`)
    const parent = index.slot(FILE, 0)!

    once(index, "valueWritten", () => {
      index.update(parent, child("again"))
      index.claim(index.slot(FILE, 1)!)
    })
    index.update(parent, child("outer"))

    expect(index.slot(FILE, 1)!.claimed).toBe(true)
    expect(index.apply(payload({ 1: "server" }))).toEqual({ applied: 0, deferred: [] })
    expect(text(index)).toBe("again")
  })
})

describe("thousands of writes to a child slot after a queued change to its parent", () => {
  test("leave the last write", () => {
    const index = mounted(`<div><!--herb-slot:0-->${child("c")}<!--/herb-slot:0--></div>`)
    const parent = index.slot(FILE, 0)!

    once(index, "valueWritten", () => {
      index.update(parent, child("again"))

      for (let count = 1; count <= 4000; count += 1) {
        index.update(index.slot(FILE, 1)!, `write ${count}`)
      }
    })
    index.update(parent, child("outer"))

    expect(text(index)).toBe("write 4000")
  })
})

describe("a slot that gets text after a queued update while it is being written", () => {
  test("ends with the text", () => {
    const index = mounted(`<div><!--herb-slot:0-->first<!--/herb-slot:0--></div>`)
    const slot = index.slot(FILE, 0)!

    once(index, "valueWritten", () => {
      index.update(slot, "older")
      index.setText(slot, "newer")
    })
    index.update(slot, "outer")

    expect(text(index)).toBe("newer")
  })
})

describe("a collection that gets an item after a queued update while it is being written", () => {
  test("keeps the items in order", () => {
    const items = (...keys: string[]) => keys.map((key) => `<!--herb-item:0:${key}--><li>${key}</li><!--/herb-item:0-->`).join("")
    const index = mounted(`<ul><!--herb-slot:0:collection-->${items("a")}<!--/herb-slot:0--></ul>`)
    const slot = index.slot(FILE, 0)!

    once(index, "valueWritten", () => {
      index.update(slot, items("a", "b"))
      index.addItem(slot, "c")
    })
    index.update(slot, items("b", "a"))

    expect(index.itemsInOrder(slot).map((item) => item.key)).toEqual(["a", "b", "c"])
    expect([...slot.items.keys()]).toEqual(["a", "b", "c"])
    expect(document.querySelectorAll("li")).toHaveLength(3)
  })
})

describe("a write to a child slot made after a queued branch switch", () => {
  const BRANCH = `<a data-herb-slot="1:attribute:class" class="">link</a>${`<!--herb-slot:2-->parked<!--/herb-slot:2-->`}`
  const PAGE =
    `<div><!--herb-slot:0:conditional--><!--herb-branch:0:0-->${BRANCH}<!--/herb-slot:0--></div>` +
    `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:1-->${BRANCH}<!--herb-branch:0:2-->${BRANCH}</template>`

  function switching(work: (index: Slots) => void): Slots {
    const index = mounted(PAGE)
    const slot = index.slot(FILE, 0)!

    once(index, "branchSwitched", () => {
      expect(index.switchBranch(slot, 2, { 1: "switched", 2: "switched" })).toBe(true)
      work(index)
    })
    index.switchBranch(slot, 1)

    expect(slot.branch).toBe(2)

    return index
  }

  test("stays when it updates content", () => {
    const index = switching((index) => index.update(index.slot(FILE, 2)!, "latest"))

    expect(text(index, 2)).toBe("latest")
  })

  test("stays when it sets an attribute", () => {
    switching((index) => expect(index.setAttribute(index.slot(FILE, 1)!, "latest")).toBe(true))

    expect(document.querySelector("a")!.className).toBe("latest")
  })
})

describe("a write to a child slot made after a queued keyed rebuild", () => {
  const PAGE =
    `<div><!--herb-slot:0:keyed:post:1--><b data-herb-slot="1:child">first</b><!--/herb-slot:0--></div>` +
    `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:item--><b data-herb-slot="1:child"></b></template>`

  test("lands in the content of the new key", () => {
    const index = mounted(PAGE)
    const slot = index.slot(FILE, 0)!

    once(index, "keyedRebuilt", () => {
      expect(index.rebuildKeyed(slot, "post:3", { 1: "third" })).toBe(true)
      index.update(slot.children[0], "latest")
    })
    index.rebuildKeyed(slot, "post:2", { 1: "second" })

    expect(slot.key).toBe("post:3")
    expect(text(index)).toBe("latest")
  })

  test("stays when the keyed slot was updated before", () => {
    const keyed = `<!--herb-slot:0:keyed:post:1--><b data-herb-slot="1:child">first</b><!--/herb-slot:0-->`
    const index = mounted(`<div><!--herb-slot:2-->${keyed}<!--/herb-slot:2--></div>`)
    const outer = index.slot(FILE, 2)!

    index.update(outer, `outer ${keyed}`)
    index.update(index.slot(FILE, 0)!, `<b data-herb-slot="1:child">second</b>`)

    index.subscribe({
      valueWritten: (slot) => {
        if (slot === outer && index.rangeOf(outer).toString() === "started first") {
          index.update(index.slot(FILE, 0)!, `<b data-herb-slot="1:child">third</b>`)
          index.update(outer, `again ${keyed}`)
          index.update(index.slot(FILE, 1)!, "latest")
        }
      },
    })
    index.update(outer, `started ${keyed}`)

    expect(index.rangeOf(outer).toString()).toBe("again latest")
  })

  test("comes before a write made while the rebuild runs", () => {
    const index = mounted(PAGE)
    const slot = index.slot(FILE, 0)!

    once(index, "keyedRebuilt", () => {
      index.rebuildKeyed(slot, "post:3", { 1: "third" })
      index.update(slot.children[0], "older")
      once(index, "keyedRebuilt", () => index.update(slot.children[0], "newest"))
    })
    index.rebuildKeyed(slot, "post:2", { 1: "second" })

    expect(text(index)).toBe("newest")
  })
})

describe("a boolean attribute set after a queued change to the slot around it", () => {
  test("stays", () => {
    const button = `<button data-herb-slot="1:boolean_attribute:disabled">save</button>`
    const index = mounted(`<div><!--herb-slot:0-->${button}<!--/herb-slot:0--></div>`)
    const parent = index.slot(FILE, 0)!

    once(index, "valueWritten", () => {
      index.update(parent, `again${button}`)
      expect(index.setBooleanAttribute(index.slot(FILE, 1)!, true)).toBe(true)
    })
    index.update(parent, `outer${button}`)

    expect(text(index)).toBe("againsave")
    expect(document.querySelector("button")!.disabled).toBe(true)
  })
})

describe("a collection changed after a queued change to the slot around it", () => {
  const item = (key: string, content = key) => `<!--herb-item:1:${key}--><li>${content}</li><!--/herb-item:1-->`
  const list = (...keys: string[]) => `<!--herb-slot:1:collection-->${keys.map((key) => item(key)).join("")}<!--/herb-slot:1-->`

  function changing(work: (index: Slots, collection: Slot) => void): string[] {
    const index = mounted(`<ul><!--herb-slot:0-->${list("a", "b")}<!--/herb-slot:0--></ul>`)
    const parent = index.slot(FILE, 0)!

    once(index, "valueWritten", () => {
      index.update(parent, list("a", "b", "c"))
      work(index, index.slot(FILE, 1)!)
    })
    index.update(parent, list("b", "a"))

    expect([...document.querySelectorAll("li")].map((row) => row.textContent)).toEqual(
      index.itemsInOrder(index.slot(FILE, 1)!).map((row) => index.rangeOf(row).toString()),
    )

    return index.itemsInOrder(index.slot(FILE, 1)!).map((row) => `${row.key}=${index.rangeOf(row).toString()}`)
  }

  test("keeps an added item", () => {
    expect(changing((index, collection) => expect(index.addItem(collection, "d")).toBeNull())).toEqual(["a=a", "b=b", "c=c", "d=a"])
  })

  test("keeps an item removed", () => {
    expect(changing((index, collection) => expect(index.removeItem(collection, "a")).toBe(true))).toEqual(["b=b", "c=c"])
  })

  test("keeps an item dismissed", () => {
    expect(changing((index, collection) => expect(index.dismissItem(collection, "a")).toBe(true))).toEqual(["b=b", "c=c"])
  })

  test("keeps an item rekeyed", () => {
    expect(changing((index, collection) => expect(index.rekeyItem(collection, "a", "z")).toBe(true))).toEqual(["z=a", "b=b", "c=c"])
  })

  test("keeps an item updated", () => {
    expect(changing((index, collection) => expect(index.updateItem(collection, "a", "<li>latest</li>")).toEqual({ regions: [], slots: [] }))).toEqual([
      "a=latest",
      "b=b",
      "c=c",
    ])
  })

  test("keeps the order it was given", () => {
    expect(changing((index, collection) => expect(index.reconcileItems(collection, ["c", "a"])).toEqual([]))).toEqual(["c=c", "a=a"])
  })

  test("keeps a row that is submitted", () => {
    const keys = changing((index, collection) => {
      const outbox = new Outbox(index, new State(index, { refetch: "off" }), { transport: () => new Promise(() => {}) })

      void outbox.submit({ url: "/posts", into: { file: FILE, index: collection.index }, key: "pending" })
    })

    expect(keys).toEqual(["a=a", "b=b", "c=c", "pending=a"])
  })
})

describe("a write to a partial made after a queued change to the slot around it", () => {
  const partial = (content: string) => `<!--herb-region:${PARTIAL}:aaaaaaaa:0--><!--herb-slot:0-->${content}<!--/herb-slot:0--><!--/herb-region:${PARTIAL}-->`

  test("stays", () => {
    const index = mounted(`<div><!--herb-slot:0-->${partial("first")}<!--/herb-slot:0--></div>`)
    const parent = index.slot(FILE, 0)!

    once(index, "valueWritten", () => {
      index.update(parent, partial("again"))
      index.update(index.slot(PARTIAL, 0)!, "latest")
    })
    index.update(parent, partial("outer"))

    expect(text(index)).toBe("latest")
  })

  test("is restored when its transaction is reverted", () => {
    const index = mounted(`<div><!--herb-slot:0-->${partial("first")}<!--/herb-slot:0--></div>`)
    const parent = index.slot(FILE, 0)!

    once(index, "valueWritten", () => {
      const { token } = index.transaction(() => index.update(index.slot(PARTIAL, 0)!, "changed"))

      index.update(parent, partial("again"))
      index.revert(token!)
    })
    index.update(parent, partial("outer"))

    expect(text(index)).toBe("outer")
  })
})

describe("a write to a slot inside an element made after a queued change to the element's content", () => {
  const partial = (content: string) => `<!--herb-region:${PARTIAL}:aaaaaaaa:0--><!--herb-slot:0-->${content}<!--/herb-slot:0--><!--/herb-region:${PARTIAL}-->`

  function writing(content: (value: string) => string, inner: (index: Slots) => Slot): string {
    const index = mounted(`<div data-herb-slot="0:child">${content("first")}</div>`)
    const parent = index.slot(FILE, 0)!

    once(index, "valueWritten", () => {
      index.update(parent, content("again"))
      index.update(inner(index), "latest")
    })
    index.update(parent, content("outer"))

    return document.querySelector("div")!.textContent!
  }

  test("stays", () => {
    expect(writing(child, (index) => index.slot(FILE, 1)!)).toBe("latest")
  })

  test("stays when a partial holds the slot", () => {
    expect(writing(partial, (index) => index.slot(PARTIAL, 0)!)).toBe("latest")
  })
})

describe("a write to another slot made after a queued change", () => {
  test("runs right away", () => {
    const index = mounted(`<div><p><!--herb-slot:0-->first<!--/herb-slot:0--></p><p><!--herb-slot:1-->second<!--/herb-slot:1--></p></div>`)
    const slot = index.slot(FILE, 0)!
    const seen: string[] = []

    once(index, "valueWritten", () => {
      index.update(slot, "again")
      index.update(index.slot(FILE, 1)!, "latest")
      seen.push(text(index, 0), text(index, 1))
    })
    index.update(slot, "outer")

    expect(seen).toEqual(["outer", "latest"])
    expect([text(index, 0), text(index, 1)]).toEqual(["again", "latest"])
  })
})

describe("two transactions reverted while the slot they changed is being written", () => {
  test("restores the content from before both", () => {
    const index = mounted(`<div><!--herb-slot:0-->${child("first")}<!--/herb-slot:0--></div>`)
    const parent = index.slot(FILE, 0)!
    const one = index.transaction(() => index.update(parent, child("one"))).token!
    const two = index.transaction(() => index.update(index.slot(FILE, 1)!, "two")).token!

    once(index, "valueWritten", () => {
      index.revert(two)
      index.revert(one)
    })
    index.update(parent, child("outer"))

    expect(text(index)).toBe("first")
  })

  test("runs both when the child is reverted after its parent", () => {
    const index = mounted(`<div><!--herb-slot:0-->${child("first")}<!--/herb-slot:0--></div>`)
    const parent = index.slot(FILE, 0)!
    const one = index.transaction(() => index.update(parent, child("one"))).token!
    const two = index.transaction(() => index.update(index.slot(FILE, 1)!, "two")).token!

    once(index, "valueWritten", () => {
      index.revert(one)
      index.revert(two)
    })
    index.update(parent, child("outer"))

    expect(text(index)).toBe("one")
  })
})

describe("a payload that keeps writing after a listener queued a newer change", () => {
  test("does not overwrite the newer change", () => {
    const index = mounted(
      `<div><!--herb-slot:0:conditional--><!--herb-branch:0:0-->zero<!--/herb-slot:0--></div>` +
        `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:1-->${child("")}</template>`,
    )

    once(index, "branchSwitched", () => {
      index.apply(payload({ 0: { branch: 1, slots: { 1: "newer" } } }))
      index.setText(index.slot(FILE, 1)!, "newest")
    })
    index.apply(payload({ 0: { branch: 1, slots: { 1: "older" } } }))

    expect(text(index)).toBe("newest")
  })
})
