import { describe, test, expect, beforeEach } from "vitest"

import { Slots } from "../src/slots/slots"
import { State } from "../src/state/state"
import { STATE_EVENT } from "../src/shared/events"
import { Outbox } from "../src/outbox/outbox"
import type { StateCondition, StateScope } from "../src/state/types"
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

describe("a write to a slot that is being written, made after a queued change to its parent", () => {
  function writing(work: (index: Slots, parent: Slot, slot: Slot) => void): string {
    const index = mounted(`<div><!--herb-slot:0-->${child("first")}<!--/herb-slot:0--></div>`)
    const parent = index.slot(FILE, 0)!
    const slot = index.slot(FILE, 1)!

    once(index, "valueWritten", () => work(index, parent, slot))
    index.update(slot, "outer")

    return text(index)
  }

  test("stays", () => {
    expect(
      writing((index, parent, slot) => {
        index.update(parent, child("again"))
        index.update(slot, "latest")
      }),
    ).toBe("latest")
  })

  test("stays when it comes from a payload", () => {
    expect(
      writing((index, parent) => {
        index.update(parent, child("again"))
        index.apply(payload({ 1: "latest" }))
      }),
    ).toBe("latest")
  })

  test("gives way to a later change to the parent", () => {
    expect(
      writing((index, parent, slot) => {
        index.update(slot, "older")
        index.update(parent, child("newest"))
      }),
    ).toBe("newest")
  })

  test("is dropped when the key around it changes", () => {
    const keyed = (key: string, content: string) => `<!--herb-slot:2:keyed:${key}-->${child(content)}<!--/herb-slot:2-->`
    const index = mounted(`<div><!--herb-slot:0-->${keyed("a", "first")}<!--/herb-slot:0--></div>`)
    const slot = index.slot(FILE, 2)!.children[0]

    once(index, "valueWritten", () => {
      index.update(index.slot(FILE, 0)!, keyed("b", "again"))
      index.update(slot, "latest")
    })
    index.update(slot, "outer")

    expect(text(index)).toBe("again")
  })
})

describe("a payload value that waits for a queued change", () => {
  function applied(again: string): unknown {
    const index = mounted(`<div><!--herb-slot:0-->${child("first")}<!--/herb-slot:0--></div>`)
    const parent = index.slot(FILE, 0)!

    let report: unknown = null

    once(index, "valueWritten", () => {
      index.update(parent, again)
      report = index.apply(payload({ 1: "latest" }))
    })
    index.update(parent, child("outer"))

    return report
  }

  test("is reported once it is written", () => {
    expect(applied(child("again"))).toEqual({ applied: 1, deferred: [] })
  })

  test("is reported when the new content has no such slot", () => {
    expect(applied("plain")).toEqual({ applied: 0, deferred: [{ file: FILE, occurrence: 0, index: 1, reason: "no-slot" }] })
  })

  test("is reported when its slot is being written and then removed", () => {
    const index = mounted(`<div><!--herb-slot:0-->${child("first")}<!--/herb-slot:0--></div>`)

    let report: unknown = null

    once(index, "valueWritten", () => {
      index.update(index.slot(FILE, 0)!, "plain")
      report = index.apply(payload({ 1: "latest" }))
    })
    index.update(index.slot(FILE, 1)!, "outer")

    expect(text(index)).toBe("plain")
    expect(report).toEqual({ applied: 0, deferred: [{ file: FILE, occurrence: 0, index: 1, reason: "no-slot" }] })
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

  test("is dropped when the key changes", () => {
    const index = mounted(PAGE)
    const slot = index.slot(FILE, 0)!

    once(index, "keyedRebuilt", () => {
      expect(index.rebuildKeyed(slot, "post:3", { 1: "third" })).toBe(true)
      index.update(slot.children[0], "latest")
    })
    index.rebuildKeyed(slot, "post:2", { 1: "second" })

    expect(slot.key).toBe("post:3")
    expect(text(index)).toBe("third")
  })

  test("stays when the slot is rebuilt with its key again", () => {
    const index = mounted(PAGE)
    const slot = index.slot(FILE, 0)!

    once(index, "keyedRebuilt", () => {
      index.rebuildKeyed(slot, "post:3", { 1: "third" })
      index.rebuildKeyed(slot, "post:2", { 1: "second again" })
      index.update(slot.children[0], "latest")
    })
    index.rebuildKeyed(slot, "post:2", { 1: "second" })

    expect(slot.key).toBe("post:2")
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

  test("does not replace a write made while the rebuild runs", () => {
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

describe("a write made under a key before a queued change to the slot around it", () => {
  const partial = (content: string) => `<!--herb-region:${PARTIAL}:aaaaaaaa:0--><!--herb-slot:0-->${content}<!--/herb-slot:0--><!--/herb-region:${PARTIAL}-->`
  const keyed = (key: string, content: string, index = 1) => `<!--herb-slot:${index}:keyed:${key}-->${content}<!--/herb-slot:${index}-->`
  const leaf = (content: string) => `<!--herb-slot:3-->${content}<!--/herb-slot:3-->`

  function around(first: string, outer: string, again: string, work: (index: Slots) => void): string {
    const index = mounted(`<div><!--herb-slot:0-->${first}<!--/herb-slot:0--></div>`)
    const parent = index.slot(FILE, 0)!

    once(index, "valueWritten", () => {
      index.update(parent, again)
      work(index)
    })
    index.update(parent, outer)

    return index.rangeOf(parent).toString()
  }

  const inPartial = (index: Slots) => void index.update(index.slot(PARTIAL, 0)!, "latest")
  const inLeaf = (index: Slots) => void index.update(index.slot(FILE, 0)!.children[0].children[0].children[0], "latest")

  test("is dropped in a partial that is rendered again under another key", () => {
    expect(around(keyed("a", partial("first")), keyed("a", partial("outer")), keyed("b", partial("again")), inPartial)).toBe("again")
  })

  test("stays in a partial that is rendered again under the same key", () => {
    expect(around(keyed("a", partial("first")), keyed("a", partial("outer")), keyed("a", partial("again")), inPartial)).toBe("latest")
  })

  const nested = (outer: string, inner: string, content: string) => keyed(outer, keyed(inner, leaf(content), 2))

  test("is dropped when the outer of two nested keys changes", () => {
    expect(around(nested("a", "x", "first"), nested("a", "x", "outer"), nested("b", "x", "again"), inLeaf)).toBe("again")
  })

  test("is dropped when the inner of two nested keys changes", () => {
    expect(around(nested("a", "x", "first"), nested("a", "x", "outer"), nested("a", "y", "again"), inLeaf)).toBe("again")
  })

  test("stays when both nested keys stay", () => {
    expect(around(nested("a", "x", "first"), nested("a", "x", "outer"), nested("a", "x", "again"), inLeaf)).toBe("latest")
  })

  test("is dropped when its partial is rendered again for another item", () => {
    const list = (key: string, content: string) => `<!--herb-slot:1:collection--><!--herb-item:1:${key}-->${partial(content)}<!--/herb-item:1--><!--/herb-slot:1-->`

    expect(around(list("a", "first"), list("a", "outer"), list("b", "again"), inPartial)).toBe("again")
  })

  test("is not restored under another key when an earlier write is reverted", () => {
    const index = mounted(`<div><!--herb-slot:0-->${keyed("a", partial("first"))}<!--/herb-slot:0--></div>`)
    const parent = index.slot(FILE, 0)!

    once(index, "valueWritten", () => {
      const { token } = index.transaction(() => index.update(index.slot(PARTIAL, 0)!, "changed"))

      index.update(parent, keyed("b", partial("again")))
      index.revert(token!)
    })
    index.update(parent, keyed("a", partial("outer")))

    expect(index.rangeOf(parent).toString()).toBe("again")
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

  test("keeps an item that is dismissed and then kept", async () => {
    let live: Slots | null = null

    changing((index, collection) => {
      live = index
      index.subscribe({ holdItem: () => Promise.resolve() })
      index.dismissItem(collection, "a")
      index.keepItem(collection, "a")
    })
    await new Promise((resolve) => setTimeout(resolve))

    expect(live!.itemsInOrder(live!.slot(FILE, 1)!).map((row) => row.key)).toEqual(["a", "b", "c"])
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

describe("a submitted row that is discarded while it is inserted", () => {
  const list = (content: string) => `<!--herb-slot:1:collection--><!--herb-item:1:a--><li>${content}</li><!--/herb-item:1--><!--/herb-slot:1-->`

  function submitting(before: (index: Slots, submit: () => void) => void): unknown {
    const index = mounted(`<ul><!--herb-slot:0-->${list("first")}<!--/herb-slot:0--></ul>`)
    const outbox = new Outbox(index, new State(index, { refetch: "off" }), { transport: () => new Promise(() => {}) })
    const discarded: boolean[] = []

    index.subscribe({ itemAdded: (_, key) => void discarded.push(outbox.discard(key)) })
    before(index, () => void outbox.submit({ url: "/posts", into: { file: FILE, index: 1 }, key: "pending" }))

    return { discarded, keys: index.itemsInOrder(index.slot(FILE, 1)!).map((item) => item.key) }
  }

  test("leaves the page", () => {
    expect(submitting((_, submit) => submit())).toEqual({ discarded: [true], keys: ["a"] })
  })

  test("leaves the page when it waited for a queued change", () => {
    expect(
      submitting((index, submit) => {
        const parent = index.slot(FILE, 0)!

        once(index, "valueWritten", () => {
          index.update(parent, list("again"))
          submit()
        })
        index.update(parent, list("outer"))
      }),
    ).toEqual({ discarded: [true], keys: ["a"] })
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

  test("does not replace the new content when it is reverted", () => {
    const index = mounted(`<div><!--herb-slot:0-->${partial("first")}<!--/herb-slot:0--></div>`)
    const parent = index.slot(FILE, 0)!

    once(index, "valueWritten", () => {
      const { token } = index.transaction(() => index.update(index.slot(PARTIAL, 0)!, "changed"))

      index.update(parent, partial("again"))
      index.revert(token!)
    })
    index.update(parent, partial("outer"))

    expect(text(index)).toBe("again")
  })

  test("is restored when its transaction also changed the slot around it", () => {
    const index = mounted(`<div><!--herb-slot:0-->${partial("first")}<!--/herb-slot:0--></div>`)
    const { token } = index.transaction(() => {
      index.update(index.slot(PARTIAL, 0)!, "changed")
      index.update(index.slot(FILE, 0)!, partial("again"))
    })

    expect(index.revert(token!)).toBe(true)
    expect(text(index)).toBe("first")
  })

  test("is restored when its transaction also changed the slot around it and the revert waits", () => {
    const index = mounted(`<div><!--herb-slot:0-->${partial("first")}<!--/herb-slot:0--></div>`)
    const parent = index.slot(FILE, 0)!
    const { token } = index.transaction(() => {
      index.update(index.slot(PARTIAL, 0)!, "changed")
      index.update(parent, partial("again"))
    })

    once(index, "valueWritten", () => index.revert(token!))
    index.update(parent, partial("outer"))

    expect(text(index)).toBe("first")
  })

  test("is left alone when it is reverted after the partial was rendered again", () => {
    const index = mounted(`<div><!--herb-slot:0-->${partial("first")}<!--/herb-slot:0--></div>`)
    const { token } = index.transaction(() => index.update(index.slot(PARTIAL, 0)!, "changed"))

    index.update(index.slot(FILE, 0)!, partial("again"))

    expect(index.revert(token!)).toBe(true)
    expect(text(index)).toBe("again")
  })

  test("is not restored when the queued change removes the partial", () => {
    const section = (content: string) => `<section>${partial(content)}</section>`
    const index = mounted(`<div><!--herb-slot:0-->${section("first")}<!--/herb-slot:0--></div>`)
    const parent = index.slot(FILE, 0)!
    const written: string[] = []

    let removed: Element | null = null

    once(index, "valueWritten", () => {
      const { token } = index.transaction(() => index.update(index.slot(PARTIAL, 0)!, "changed"))

      removed = document.querySelector("section")
      index.update(parent, "plain")
      index.revert(token!)
      index.subscribe({ valueWritten: (slot) => void written.push(slot.region.file) })
    })
    index.update(parent, section("outer"))

    expect({ shown: text(index), removed: removed!.textContent, written }).toEqual({ shown: "plain", removed: "changed", written: [FILE] })
  })
})

describe("partials with a stable identity that a queued change renders again in another order", () => {
  const partial = (identity: string, content: string) =>
    `<!--herb-region:${PARTIAL}:aaaaaaaa:${identity}--><!--herb-slot:0-->${content}<!--/herb-slot:0--><!--/herb-region:${PARTIAL}-->`
  const row = (identity: string, content: string) => `<!--herb-item:1:${identity}-->${partial(identity, content)}<!--/herb-item:1-->`
  const list = (rows: string) => `<!--herb-slot:1:collection-->${rows}<!--/herb-slot:1-->`

  function reordered(first: string, outer: string, again: string, work: (index: Slots, queue: () => void) => void): string[] {
    const index = mounted(`<div><!--herb-slot:0-->${first}<!--/herb-slot:0--></div>`)
    const parent = index.slot(FILE, 0)!

    once(index, "valueWritten", () => work(index, () => void index.update(parent, again)))
    index.update(parent, outer)

    return ["post_1", "post_2"].map((identity) => `${identity}=${index.rangeOf(index.slot(PARTIAL, 0, identity)!).toString()}`)
  }

  const write = (index: Slots, queue: () => void) => {
    queue()
    index.update(index.slot(PARTIAL, 0, "post_1")!, "latest")
  }

  const revert = (index: Slots, queue: () => void) => {
    const { token } = index.transaction(() => index.update(index.slot(PARTIAL, 0, "post_1")!, "changed"))

    queue()
    index.revert(token!)
  }

  const plain = [
    partial("post_1", "first 1") + partial("post_2", "first 2"),
    partial("post_1", "outer 1") + partial("post_2", "outer 2"),
    partial("post_2", "again 2") + partial("post_1", "again 1"),
  ] as const

  const rows = [
    list(row("post_1", "first 1") + row("post_2", "first 2")),
    list(row("post_1", "outer 1") + row("post_2", "outer 2")),
    list(row("post_2", "again 2") + row("post_1", "again 1")),
  ] as const

  test("keep a waiting write with its partial", () => {
    expect(reordered(...plain, write)).toEqual(["post_1=latest", "post_2=again 2"])
  })

  test("keep a waiting write with its partial inside items", () => {
    expect(reordered(...rows, write)).toEqual(["post_1=latest", "post_2=again 2"])
  })

  test("keep their new content when a queued revert runs", () => {
    expect(reordered(...plain, revert)).toEqual(["post_1=again 1", "post_2=again 2"])
  })

  test("keep their new content inside items when a queued revert runs", () => {
    expect(reordered(...rows, revert)).toEqual(["post_1=again 1", "post_2=again 2"])
  })
})

describe("a partial that a listener renders again while a transaction is reverted", () => {
  const partial = (content: string) => `<!--herb-region:${PARTIAL}:aaaaaaaa:0--><!--herb-slot:0-->${content}<!--/herb-slot:0--><!--/herb-region:${PARTIAL}-->`

  test("keeps its new content", () => {
    const index = mounted(`<div><!--herb-slot:0-->${partial("first")}<!--/herb-slot:0--></div><p><!--herb-slot:1-->first<!--/herb-slot:1--></p>`)
    const { token } = index.transaction(() => {
      index.update(index.slot(PARTIAL, 0)!, "changed")
      index.update(index.slot(FILE, 1)!, "changed")
    })

    once(index, "valueWritten", () => index.update(index.slot(FILE, 0)!, partial("fresh")))
    index.revert(token!)

    expect([text(index, 0), text(index, 1)]).toEqual(["fresh", "first"])
  })

  function reverting(slot: string, render: (work: () => void) => void): string[] {
    const index = mounted(`<div><!--herb-slot:0-->${partial("first")}<!--/herb-slot:0--></div><p><!--herb-slot:1-->${slot}<!--/herb-slot:1--></p>`)
    const { token } = index.transaction(() => {
      index.update(index.slot(PARTIAL, 0)!, "changed")
      index.update(index.slot(FILE, 1)!, `changed ${slot}`)
    })

    render(() => index.update(index.slot(FILE, 0)!, partial("fresh")))
    index.revert(token!)

    return [text(index, 0), text(index, 1)]
  }

  test("keeps the new content that a focus handler renders", () => {
    const shown = reverting(`<input id="title" data-herb-permanent="">`, (work) => {
      const input = document.querySelector("input")!

      input.focus()
      input.addEventListener("focus", work, { once: true })
    })

    expect(shown).toEqual(["fresh", ""])
  })

  test("keeps the new content that a custom element renders", () => {
    let connected = () => {}

    customElements.define(
      "herb-reverted",
      class extends HTMLElement {
        connectedCallback() {
          connected()
        }
      },
    )

    const shown = reverting(`<herb-reverted>first</herb-reverted>`, (work) => {
      connected = work
    })

    expect(shown).toEqual(["fresh", "first"])
  })

  test("is restored by its own transaction when a listener throws", () => {
    const index = mounted(`<div><!--herb-slot:0-->${partial("first")}<!--/herb-slot:0--></div>`)
    const { token } = index.transaction(() => {
      index.update(index.slot(PARTIAL, 0)!, "changed")
      index.update(index.slot(FILE, 0)!, partial("again"))
    })

    once(index, "valueWritten", () => {
      throw new Error("listener failed")
    })

    expect(() => index.revert(token!)).toThrow("listener failed")
    expect(text(index)).toBe("first")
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

describe("a server state that is set after a queued change to the slot around the one it writes", () => {
  async function rejected(content: (value: string) => string, dependency: number, shown: () => string): Promise<string[]> {
    const index = mounted(`<div><!--herb-slot:0-->${content("first")}<!--/herb-slot:0--></div>`)
    const parent = index.slot(FILE, 0)!
    const state = new State(index, { transport: () => Promise.reject(new Error("offline")) })
    const seen: string[] = []

    let report: ReturnType<State["set"]> | null = null

    document.body.insertAdjacentHTML(
      "beforeend",
      `<template data-herb-dependencies>${JSON.stringify({ state: { query: [{ file: FILE, version: "aaaaaaaa", index: dependency }] } })}</template>`,
    )
    state.adopt()

    once(index, "valueWritten", () => {
      index.update(parent, content("again"))
      report = state.set("query", "optimistic")
    })
    index.update(parent, content("outer"))
    seen.push(shown())

    expect(await report).toEqual({ applied: 0, deferred: [], written: 1, restored: 1, stale: false, failed: true })
    seen.push(shown())

    return seen
  }

  test("restores the text it replaced when the request fails", async () => {
    expect(await rejected(child, 1, () => document.querySelector("div")!.textContent!)).toEqual(["optimistic", "again"])
  })

  test("restores the attribute it replaced when the request fails", async () => {
    const link = (value: string) => `<a data-herb-slot="1:attribute:class" class="${value}">link</a>`

    expect(await rejected(link, 1, () => document.querySelector("a")!.className)).toEqual(["optimistic", "again"])
  })
})

describe("a server state set after a queued change that the page cannot show", () => {
  function setting(first: string, again: string, transport: () => Promise<Payload | null>): { index: Slots; report: () => ReturnType<State["set"]> } {
    const index = mounted(`<div><!--herb-slot:0-->${first}<!--/herb-slot:0--></div>`)
    const parent = index.slot(FILE, 0)!
    const state = new State(index, { transport })

    let report: ReturnType<State["set"]> | null = null

    document.body.insertAdjacentHTML(
      "beforeend",
      `<template data-herb-dependencies>${JSON.stringify({ state: { query: [{ file: PARTIAL, version: "aaaaaaaa", index: 0 }] } })}</template>`,
    )
    state.adopt()

    once(index, "valueWritten", () => {
      index.update(parent, again)
      report = state.set("query", "optimistic")
    })
    index.update(parent, `outer ${first}`)

    return { index, report: () => report! }
  }

  const partial = (content: string) => `<!--herb-region:${PARTIAL}:aaaaaaaa:0--><!--herb-slot:0-->${content}<!--/herb-slot:0--><!--/herb-region:${PARTIAL}-->`
  const keyed = (key: string, content: string) => `<!--herb-slot:1:keyed:${key}-->${partial(content)}<!--/herb-slot:1-->`

  test("leaves the content of another key and restores nothing", async () => {
    const { index, report } = setting(keyed("a", "first"), keyed("b", "again"), () => Promise.reject(new Error("offline")))

    expect(text(index)).toBe("again")
    expect(await report()).toEqual({ applied: 0, deferred: [], written: 0, restored: 0, stale: false, failed: true })
    expect(text(index)).toBe("again")
  })

  test("leaves the content when the transport throws right away", async () => {
    const { index, report } = setting(partial("first"), partial("again"), () => {
      throw new Error("offline")
    })

    expect(await report()).toEqual({ applied: 0, deferred: [], written: 0, restored: 0, stale: false, failed: true })
    expect(text(index)).toBe("again")
  })
})

describe("a state write that waits for a queued change", () => {
  test("tells the subscribers when it settled", () => {
    const partial = `<!--herb-region:${PARTIAL}:aaaaaaaa:0--><!--herb-slot:0-->0<!--/herb-slot:0--><!--/herb-region:${PARTIAL}-->`
    const index = mounted(`<div><!--herb-slot:0-->${partial}<!--/herb-slot:0--></div>`)
    const parent = index.slot(FILE, 0)!
    const state = new State(index, { refetch: "off" })
    const seen: string[] = []

    document.body.insertAdjacentHTML(
      "beforeend",
      `<template data-herb-dependencies>${JSON.stringify({
        state: {},
        states: {
          [PARTIAL]: {
            version: "aaaaaaaa",
            declarations: [{ name: "count", kind: "integer", default: "0", value: 0, scope: "region" }],
            reads: { count: [0] },
            presence: {},
            computed: {},
            conditionals: {},
          },
        },
      })}</template>`,
    )
    state.adopt()

    index.subscribe({
      valueWritten: () => void seen.push(`written ${text(index)}`),
      settled: () => void seen.push(`settled ${text(index)}`),
    })
    once(index, "valueWritten", () => {
      index.update(parent, `again ${partial}`)
      state.setState({ count: 5 }, { scope: { region: index.region(PARTIAL)!, item: null } })
    })
    index.update(parent, `outer ${partial}`)

    expect(seen).toEqual(["written outer 0", "written again 0", "written again 5", "settled again 5"])
  })
})

describe("a state set in a partial after a queued change that renders the partial again", () => {
  const partial =
    `<!--herb-region:${PARTIAL}:aaaaaaaa:0-->` +
    `<!--herb-slot:0:conditional--><!--herb-branch:0:0-->closed<!--/herb-slot:0-->` +
    ` <!--herb-slot:1-->false<!--/herb-slot:1-->` +
    ` <!--herb-slot:2-->false<!--/herb-slot:2-->` +
    ` <!--herb-slot:4-->false<!--/herb-slot:4-->` +
    `<button data-herb-slot="3:boolean_attribute:disabled"></button>` +
    `<!--/herb-region:${PARTIAL}-->`

  function shown(condition: unknown, before: (state: State, index: Slots) => void, around = (_: string, content: string) => content): unknown {
    const [first, last] = [around("a", partial), around("b", partial)]
    const index = mounted(
      `<div><!--herb-slot:0-->${first}<!--/herb-slot:0--></div>` +
        `<template data-herb-region="${PARTIAL}:aaaaaaaa"><!--herb-branch:0:0-->closed<!--herb-branch:0:1-->open</template>`,
    )
    const parent = index.slot(FILE, 0)!
    const state = new State(index, { refetch: "off" })
    const scope = () => ({ region: index.region(PARTIAL)!, item: null })

    document.body.insertAdjacentHTML(
      "beforeend",
      `<template data-herb-dependencies>${JSON.stringify({
        state: {},
        states: {
          [PARTIAL]: {
            version: "aaaaaaaa",
            declarations: ["open", "admin"].map((name) => ({ name, kind: "boolean", default: "false", value: false, scope: "region" })),
            reads: { open: [1], admin: [4] },
            presence: { 3: ["open", null] },
            computed: { 2: ["open", { value: true }] },
            conditionals: { 0: { arms: [{ branch: 1, condition }], else: 0 } },
          },
        },
      })}</template>`,
    )
    state.adopt()

    once(index, "valueWritten", () => {
      before(state, index)
      index.subscribe({ valueWritten: () => void state.getState("open", { scope: scope() }) })
      index.update(parent, `again ${last}`)
      state.setState({ open: true }, { scope: scope() })
    })
    index.update(parent, `outer ${first}`)

    return {
      open: state.getState("open", { scope: scope() }),
      admin: state.getState("admin", { scope: scope() }),
      branch: index.slot(PARTIAL, 0)!.branch,
      text: index.rangeOf(parent).toString().trim(),
      disabled: document.querySelector("button")!.disabled,
    }
  }

  test("holds for the new partial", () => {
    expect(shown(["open", null], () => {})).toEqual({ open: true, admin: false, branch: 1, text: "again open true true false", disabled: true })
  })

  test("picks the branch from the other states of the new partial", () => {
    const condition = { all: [["open", null], ["admin", null]] }

    expect(
      shown(condition, (state, index) => {
        state.setState({ admin: true }, { scope: { region: index.region(PARTIAL)!, item: null } })
      }),
    ).toEqual({ open: true, admin: false, branch: 0, text: "again closed true true false", disabled: true })
  })

  test("is not carried to a partial under another key", () => {
    const keyed = (key: string, content: string) => `<!--herb-slot:1:keyed:${key}-->${content}<!--/herb-slot:1-->`

    expect(shown(["open", null], () => {}, keyed)).toEqual({ open: false, admin: false, branch: 0, text: "again closed false false false", disabled: false })
  })
})

describe("a state set in a partial that a derived state of the new partial reads", () => {
  function setting(work: (state: State, scope: () => StateScope, queue: () => void) => void): unknown {
    const partial =
      `<!--herb-region:${PARTIAL}:aaaaaaaa:0-->` +
      `<!--herb-slot:0:conditional--><!--herb-branch:0:0-->idle<!--/herb-slot:0-->` +
      `<button data-herb-slot="1:boolean_attribute:disabled"></button>` +
      `<!--/herb-region:${PARTIAL}-->`
    const index = mounted(
      `<div><!--herb-slot:0-->${partial}<!--/herb-slot:0--></div>` +
        `<template data-herb-region="${PARTIAL}:aaaaaaaa"><!--herb-branch:0:0-->idle<!--herb-branch:0:1-->busy</template>`,
    )
    const parent = index.slot(FILE, 0)!
    const state = new State(index, { refetch: "off" })
    const scope = () => ({ region: index.region(PARTIAL)!, item: null })
    const flag = (name: string) => ({ name, kind: "boolean", default: "false", value: false, scope: "region" })

    document.body.insertAdjacentHTML(
      "beforeend",
      `<template data-herb-dependencies>${JSON.stringify({
        state: {},
        states: {
          [PARTIAL]: {
            version: "aaaaaaaa",
            declarations: [flag("pending"), flag("failed"), { ...flag("busy"), default: "pending || failed", derived: { any: [["pending", null], ["failed", null]] } }],
            reads: { pending: [], failed: [], busy: [] },
            presence: { 1: ["busy", null] },
            computed: {},
            conditionals: { 0: { arms: [{ branch: 1, condition: ["busy", null] }], else: 0 } },
          },
        },
      })}</template>`,
    )
    state.adopt()

    once(index, "valueWritten", () => work(state, scope, () => void index.update(parent, `again ${partial}`)))
    index.update(parent, `outer ${partial}`)

    return {
      states: ["pending", "failed", "busy"].map((name) => state.getState(name, { scope: scope() })),
      text: index.rangeOf(parent).toString(),
      disabled: document.querySelector("button")!.disabled,
    }
  }

  test("shows the derived state", () => {
    expect(
      setting((state, scope, queue) => {
        state.setState({ failed: true }, { scope: scope() })
        queue()
        state.setState({ pending: true }, { scope: scope() })
      }),
    ).toEqual({ states: [true, false, true], text: "again busy", disabled: true })
  })

  test("holds every state of one write before a listener is told", () => {
    const seen: unknown[] = []
    const stop = new AbortController()

    const shown = setting((state, scope, queue) => {
      document.addEventListener(
        STATE_EVENT,
        (event) => void seen.push([(event as CustomEvent).detail.name, state.getState("pending", { scope: scope() }), state.getState("failed", { scope: scope() })]),
        { signal: stop.signal },
      )
      queue()
      state.setState({ pending: true, failed: true }, { scope: scope() })
    })

    stop.abort()

    const told = [["pending", true, true], ["failed", true, true], ["busy", true, true]]

    expect(shown).toEqual({ states: [true, true, true], text: "again busy", disabled: true })
    expect(seen).toEqual([...told, ...told])
  })
})

describe("a state set in a partial that a queued change renders again", () => {
  const COUNT = `<!--herb-slot:0-->0<!--/herb-slot:0-->`
  const partial = (content: string) => `<!--herb-region:${PARTIAL}:aaaaaaaa:0-->${content}<!--/herb-region:${PARTIAL}-->`

  function counting(first: string, again: string, work: (set: (count: number) => void, index: Slots) => void, key?: string) {
    const index = mounted(`<div><!--herb-slot:0-->${first}<!--/herb-slot:0--></div>`)
    const parent = index.slot(FILE, 0)!
    const state = new State(index, { refetch: "off" })
    const rows = () => index.slot(PARTIAL, 1) ?? [...index.slot(PARTIAL, 2)!.items.values()][0].slots.get(1)!
    const item = () => (key === undefined ? null : rows().items.get(key))
    const scope = () => ({ region: index.region(PARTIAL)!, item: item() ?? null })

    document.body.insertAdjacentHTML(
      "beforeend",
      `<template data-herb-dependencies>${JSON.stringify({
        state: {},
        states: {
          [PARTIAL]: {
            version: "aaaaaaaa",
            declarations: [{ name: "count", kind: "integer", default: "0", value: 0, scope: key === undefined ? "region" : 1 }],
            reads: { count: [0] },
            presence: {},
            computed: {},
            conditionals: {},
          },
        },
      })}</template>`,
    )
    state.adopt()

    once(index, "valueWritten", () => {
      index.update(parent, `again ${again}`)
      work((count) => void state.setState({ count }, { scope: scope() }), index)
    })
    index.update(parent, `outer ${first}`)

    return { count: item() === undefined ? null : state.getState("count", { scope: scope() }), text: index.rangeOf(parent).toString() }
  }

  test("keeps the last of two writes", () => {
    expect(
      counting(partial(COUNT), partial(COUNT), (set) => {
        set(5)
        set(10)
      }),
    ).toEqual({ count: 10, text: "again 10" })
  })

  test("gives way to a write made in the new partial", () => {
    expect(
      counting(partial(COUNT), partial(COUNT), (set, index) => {
        set(5)
        once(index, "valueWritten", () => set(10))
      }),
    ).toEqual({ count: 10, text: "again 10" })
  })

  test("holds when the new partial does not have its first slot", () => {
    const other = `<!--herb-slot:1-->other<!--/herb-slot:1-->`

    expect(counting(partial(other + COUNT), partial(COUNT), (set) => set(5))).toEqual({ count: 5, text: "again 5" })
  })

  test("is dropped when the new partial is in another item", () => {
    const inItem = (key: string) => `<!--herb-slot:1:collection--><!--herb-item:1:${key}-->${partial(COUNT)}<!--/herb-item:1--><!--/herb-slot:1-->`

    expect([inItem("b"), inItem("a")].map((again) => counting(inItem("a"), again, (set) => set(5)).count)).toEqual([0, 5])
  })

  test("follows its own item", () => {
    const rows = (...keys: string[]) =>
      partial(`<!--herb-slot:1:collection-->${keys.map((key) => `<!--herb-item:1:${key}-->${COUNT}<!--/herb-item:1-->`).join("")}<!--/herb-slot:1-->`)

    expect(counting(rows("a", "b"), rows("b", "a"), (set) => set(5), "a")).toEqual({ count: 5, text: "again 05" })
    expect(counting(rows("a", "b"), rows("b"), (set) => set(5), "a")).toEqual({ count: null, text: "again 0" })
  })

  test("is dropped when its item is under another key", () => {
    const keyed = (key: string) =>
      partial(`<!--herb-slot:2:keyed:${key}--><!--herb-slot:1:collection--><!--herb-item:1:a-->${COUNT}<!--/herb-item:1--><!--/herb-slot:1--><!--/herb-slot:2-->`)

    expect(["y", "x"].map((again) => counting(keyed("x"), keyed(again), (set) => set(5), "a").count)).toEqual([0, 5])
  })

  test("holds when the new partial has no slots", () => {
    expect(counting(partial(COUNT), partial("empty"), (set) => set(5))).toEqual({ count: 5, text: "again empty" })
  })
})

describe("a state that a listener sets again while a `setState` is written", () => {
  const PAGE = `<div><!--herb-slot:0-->0<!--/herb-slot:0--><!--herb-slot:1-->0<!--/herb-slot:1--><!--herb-slot:2-->0<!--/herb-slot:2--></div>`

  function setting(newer: Record<string, number>, derived: StateCondition | null = null) {
    const index = mounted(PAGE)
    const state = new State(index, { refetch: "off" })
    const announced: [string, unknown][] = []
    const scope = { region: index.region(FILE)!, item: null }
    const integer = { kind: "integer", default: "0", value: 0, scope: "region" }

    document.body.insertAdjacentHTML(
      "beforeend",
      `<template data-herb-dependencies>${JSON.stringify({
        state: {},
        states: {
          [FILE]: {
            version: "aaaaaaaa",
            declarations: [
              { name: "first", ...integer },
              { name: "second", ...integer },
              ...(derived ? [{ name: "derived", kind: "boolean", default: "false", derived, scope: "region" }] : []),
            ],
            reads: { first: [0, 1], second: [2] },
            presence: {},
            computed: {},
            conditionals: {},
          },
        },
      })}</template>`,
    )
    state.adopt()

    const stops = ["first", "second", "derived"].map((name) => state.on(name, (value) => void announced.push([name, value])))

    once(index, "valueWritten", () => void state.setState(newer, { scope }))
    state.setState({ first: 1, second: 1 }, { scope })
    stops.forEach((stop) => stop())

    return { values: [state.getState("first", { scope }), state.getState("second", { scope })], text: document.querySelector("div")!.textContent, announced }
  }

  test("keeps the newer value of a state that is still to be written", () => {
    expect(setting({ second: 2 })).toEqual({
      values: [1, 2],
      text: "112",
      announced: [
        ["second", 2],
        ["first", 1],
      ],
    })
  })

  test("keeps the newer value of the state that is being written", () => {
    expect(setting({ first: 2 })).toEqual({
      values: [2, 1],
      text: "221",
      announced: [
        ["first", 2],
        ["second", 1],
      ],
    })
  })

  test("announces a derived state once when the newer write changes it", () => {
    expect(setting({ first: 2 }, ["first", { value: 2 }]).announced).toEqual([
      ["first", 2],
      ["derived", true],
      ["second", 1],
    ])
  })

  test("announces a derived state again when the older write changes it back", () => {
    const derived: StateCondition = { any: [["first", { value: 2 }, "!="], ["second", { value: 1 }]] }

    expect(setting({ first: 2 }, derived).announced).toEqual([
      ["first", 2],
      ["derived", false],
      ["second", 1],
      ["derived", true],
    ])
  })
})

describe("a state that a listener sets while an item is settled", () => {
  test("shows its newer value in every slot of the item", () => {
    const row = `<!--herb-item:0:a--><b data-herb-slot="1:child"></b><b data-herb-slot="2:child"></b><!--/herb-item:0-->`
    const index = mounted(`<div><!--herb-slot:0:collection-->${row}<!--/herb-slot:0--></div>`)
    const state = new State(index, { refetch: "off" })
    const region = index.region(FILE)!

    document.body.insertAdjacentHTML(
      "beforeend",
      `<template data-herb-dependencies>${JSON.stringify({
        state: {},
        states: {
          [FILE]: {
            version: "aaaaaaaa",
            declarations: [{ name: "count", kind: "integer", default: "1", value: 1, scope: "region" }],
            reads: { count: [1, 2] },
            presence: {},
            computed: {},
            conditionals: {},
          },
        },
      })}</template>`,
    )
    state.adopt()

    once(index, "valueWritten", () => void state.setState({ count: 2 }, { scope: { region, item: null } }))
    state.settle({ branches: [], items: [{ slot: index.slot(FILE, 0)!, item: index.itemsFor(FILE, 0).get("a")! }] })

    expect([text(index), state.getState("count", { scope: { region, item: null } })]).toEqual(["22", 2])
  })
})
