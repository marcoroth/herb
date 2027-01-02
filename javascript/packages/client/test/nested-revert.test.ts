import { describe, test, expect, beforeEach } from "vitest"

import { Slots } from "../src/slots/slots"
import type { RevertToken, Slot } from "../src/types"

const FILE = "app/views/posts/show.html.erb"
const PARTIAL = "app/views/posts/_post.html.erb"
const INNER = "app/views/posts/_tag.html.erb"

function mounted(html: string): Slots {
  document.body.innerHTML = `<!--herb-region:${FILE}:aaaaaaaa:0-->${html}<!--/herb-region:${FILE}-->`

  const index = new Slots()
  index.scan(document.body)

  return index
}

function region(content: string, file = PARTIAL): string {
  return `<!--herb-region:${file}:aaaaaaaa:0-->${content}<!--/herb-region:${file}-->`
}

function bare(content: string, file = PARTIAL): string {
  return region(`<!--herb-slot:0-->${content}<!--/herb-slot:0-->`, file)
}

function text(index: Slots, slot: Slot | null): string | null {
  return slot && index.rangeOf(slot).toString()
}

function parentOf(index: Slots, slot: number, key = "a"): number | null {
  return (index.slotInItem(FILE, 1, key, slot) ?? index.slot(FILE, slot))?.parent?.index ?? null
}

function onceWritten(index: Slots, work: () => void): void {
  const unsubscribe = index.subscribe({
    valueWritten: () => {
      unsubscribe()
      work()
    },
  })
}

beforeEach(() => {
  document.body.innerHTML = ""
})

describe.each([
  ["without a root element", bare],
  ["with a root element", (content: string, file?: string) => region(`<p><!--herb-slot:0-->${content}<!--/herb-slot:0--></p>`, file)],
])("reverting a change to a slot of a partial %s", (_, partial) => {
  const STATICS = `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:1--><i>other</i></template>`

  test("restores it after the slot around the partial was updated", () => {
    const index = mounted(`<div><!--herb-slot:0-->${partial("first")}<!--/herb-slot:0--></div>`)

    const { token } = index.transaction(() => {
      index.update(index.slot(PARTIAL, 0)!, "changed")
      index.update(index.slot(FILE, 0)!, "replaced")
    })

    expect(text(index, index.slot(FILE, 0))).toBe("replaced")
    expect(index.revert(token!)).toBe(true)
    expect(text(index, index.slot(FILE, 0))).toBe("first")
    expect(text(index, index.slot(PARTIAL, 0))).toBe("first")
  })

  test("restores it after the element around the partial was updated", () => {
    const index = mounted(`<div data-herb-slot="0:child">${partial("first")}</div>`)

    const { token } = index.transaction(() => {
      index.update(index.slot(PARTIAL, 0)!, "changed")
      index.update(index.slot(FILE, 0)!, "replaced")
    })

    expect(index.revert(token!)).toBe(true)
    expect(text(index, index.slot(FILE, 0))).toBe("first")
  })

  test("restores it after the keyed slot around the partial was rebuilt", () => {
    const index = mounted(
      `<div><!--herb-slot:0:keyed:post:1-->${partial("first")}<!--/herb-slot:0--></div>` +
        `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:item-->${partial("")}</template>`,
    )

    const { token } = index.transaction(() => {
      index.update(index.slot(PARTIAL, 0)!, "changed")
      index.rebuildKeyed(index.slot(FILE, 0)!, "post:2")
    })

    expect(index.revert(token!)).toBe(true)
    expect(index.slot(FILE, 0)!.key).toBe("post:1")
    expect(text(index, index.slot(FILE, 0))).toBe("first")
  })

  test("restores it after the conditional around the partial switched away and back", () => {
    const index = mounted(`<div><!--herb-slot:0:conditional--><!--herb-branch:0:0-->${partial("first")}<!--/herb-slot:0--></div>${STATICS}`)
    const slot = index.slot(FILE, 0)!

    const { token } = index.transaction(() => {
      index.update(index.slot(PARTIAL, 0)!, "changed")
      index.switchBranch(slot, 1)
      index.switchBranch(slot, 0)
    })

    expect(index.revert(token!)).toBe(true)
    expect(slot.branch).toBe(0)
    expect(text(index, slot)).toBe("first")
  })

  test("restores it inside a partial that holds another partial", () => {
    const index = mounted(`<div><!--herb-slot:0-->${partial(partial("first", INNER))}<!--/herb-slot:0--></div>`)

    const { token } = index.transaction(() => {
      index.update(index.slot(INNER, 0)!, "changed")
      index.update(index.slot(PARTIAL, 0)!, "outer")
      index.update(index.slot(FILE, 0)!, "replaced")
    })

    expect(index.revert(token!)).toBe(true)
    expect(text(index, index.slot(FILE, 0))).toBe("first")
  })

  test("does nothing after the partial left the page", () => {
    const index = mounted(`<div><!--herb-slot:0-->${partial("first")}<!--/herb-slot:0--></div>`)
    const { token } = index.transaction(() => index.update(index.slot(PARTIAL, 0)!, "changed"))

    index.update(index.slot(FILE, 0)!, "replaced")

    expect(index.revert(token!)).toBe(true)
    expect(text(index, index.slot(FILE, 0))).toBe("replaced")
  })

  test("leaves the partial of another key alone", () => {
    const index = mounted(
      `<div><!--herb-slot:0:keyed:post:1-->${partial("first")}<!--/herb-slot:0--></div>` +
        `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:item-->${partial("second")}</template>`,
    )
    const { token } = index.transaction(() => index.update(index.slot(PARTIAL, 0)!, "changed"))

    index.update(index.slot(FILE, 0)!, "emptied")
    index.rebuildKeyed(index.slot(FILE, 0)!, "post:2")
    index.update(index.slot(PARTIAL, 0)!, "second")

    expect(index.revert(token!)).toBe(true)
    expect(text(index, index.slot(FILE, 0))).toBe("second")
  })

  test("leaves a partial rendered in another place alone", () => {
    const place = (index: number, content: string) => `<!--herb-slot:${index}-->${content}<!--/herb-slot:${index}-->`
    const index = mounted(`<div>${place(0, partial("first"))}${place(1, "empty")}</div>`)
    const { token } = index.transaction(() => index.update(index.slot(PARTIAL, 0)!, "changed"))

    index.update(index.slot(FILE, 0)!, "emptied")
    index.update(index.slot(FILE, 1)!, partial("second"))

    expect(index.revert(token!)).toBe(true)
    expect(text(index, index.slot(FILE, 1))).toBe("second")
  })
})

describe("reverting a change to a partial while the slot around it is being written", () => {
  const partial = bare

  function reverted(open: string, close: string): string | null {
    const index = mounted(`${open}${partial("first")}${close}`)
    const outer = index.slot(FILE, 0)!

    const { token } = index.transaction(() => {
      index.update(index.slot(PARTIAL, 0)!, "changed")
      index.update(outer, partial("replaced"))
    })

    onceWritten(index, () => expect(index.revert(token as RevertToken)).toBe(true))
    index.update(outer, partial("written"))

    return text(index, outer)
  }

  test("restores the outer slot before the slot of the partial", () => {
    expect(reverted("<div><!--herb-slot:0-->", "<!--/herb-slot:0--></div>")).toBe("first")
  })

  test("restores the outer element before the slot of the partial", () => {
    expect(reverted(`<div data-herb-slot="0:child">`, "</div>")).toBe("first")
  })

  test("restores the slot of the partial when the outer slot no longer holds it", () => {
    const index = mounted(`<div><!--herb-slot:0-->${partial("first")}<!--/herb-slot:0--></div>`)
    const outer = index.slot(FILE, 0)!

    const { token } = index.transaction(() => {
      index.update(index.slot(PARTIAL, 0)!, "changed")
      index.update(outer, "replaced")
    })

    onceWritten(index, () => index.revert(token!))
    index.update(outer, "written")

    expect(text(index, outer)).toBe("first")
  })
})

describe.each([
  ["child", `<section data-herb-slot="0:child">`, "</section>"],
  ["element", `<section data-herb-slot="0:element">`, "</section>"],
])("a collection inside a %s slot anchored to an element", (type, open, close) => {
  const row = (key: string, content: string) => `<!--herb-item:1:${key}--><li><!--herb-slot:2-->${content}<!--/herb-slot:2--></li><!--/herb-item:1-->`
  const list = (...rows: string[]) => `<ul><!--herb-slot:1:collection-->${rows.join("")}<!--/herb-slot:1--></ul>`
  const whole = (content: string) => (type === "element" ? `${open}${content}${close}` : content)
  const container = (index: Slots) => index.slot(FILE, 0)!

  test("restores a value of an item after the container was replaced", () => {
    const index = mounted(`${open}${list(row("a", "first"))}${close}`)

    const { token } = index.transaction(() => {
      index.update(index.slotInItem(FILE, 1, "a", 2)!, "changed")
      index.update(container(index), whole("replaced"))
    })

    expect(index.slot(FILE, 1)).toBeNull()
    expect(index.revert(token!)).toBe(true)
    expect(text(index, container(index))).toBe("first")
    expect(text(index, index.slotInItem(FILE, 1, "a", 2))).toBe("first")
  })

  test("holds only the items on the page after an update", () => {
    const index = mounted(`${open}${list(row("a", "first"), row("b", "second"))}${close}`)

    index.update(container(index), whole(list(row("b", "third"), row("c", "fourth"))))

    const collection = index.slot(FILE, 1)!

    expect([...collection.items.keys()]).toEqual(["b", "c"])
    expect([...collection.items.values()].map((item) => item.start.isConnected)).toEqual([true, true])
    expect(text(index, index.slotInItem(FILE, 1, "b", 2))).toBe("third")

    index.update(index.slotInItem(FILE, 1, "b", 2)!, "latest")

    expect(text(index, container(index))).toBe("latestfourth")
  })

  test("links the slots it holds and no others", () => {
    const index = mounted(`${open}${list(row("a", "first"))}${close}<p><!--herb-slot:3-->after<!--/herb-slot:3--></p>`)

    expect([1, 2, 3].map((slot) => parentOf(index, slot))).toEqual([0, 1, null])
    expect(container(index).children.map((child) => child.index)).toEqual([1])
  })

  test("links the slots of nodes scanned on their own", () => {
    const index = mounted(`${open}<p id="target"></p>${close}`)
    const target = document.getElementById("target")!

    target.innerHTML = list(row("a", "first"))
    index.scan([...target.childNodes])

    expect([1, 2].map((slot) => parentOf(index, slot))).toEqual([0, 1])
  })
})

describe("a page that is scanned again", () => {
  test("links a slot added inside an element that was scanned before", () => {
    const index = mounted(`<section data-herb-slot="0:child"><p id="target"></p></section>`)

    document.getElementById("target")!.innerHTML = `<!--herb-slot:1-->added<!--/herb-slot:1-->`
    index.scan(document.body)

    expect(parentOf(index, 1)).toBe(0)
  })

  test("holds only the new key of a keyed slot whose markup was replaced", () => {
    const keyed = (key: string) => `<!--herb-slot:0:keyed:${key}--><b data-herb-slot="1:child">${key}</b><!--/herb-slot:0-->`
    const index = mounted(`<div id="target">${keyed("post:1")}</div>`)

    document.getElementById("target")!.innerHTML = keyed("post:2")
    index.scan(document.body)

    expect(index.slot(FILE, 0)!.key).toBe("post:2")
    expect([...index.slot(FILE, 0)!.items.keys()]).toEqual(["post:2"])
    expect(text(index, index.slotInItem(FILE, 0, "post:2", 1))).toBe("post:2")
  })
})

describe("roots scanned together", () => {
  test("link only the slots inside the element that holds them", () => {
    document.body.innerHTML = `<!--herb-region:${FILE}:aaaaaaaa:0--><div id="target"></div><!--/herb-region:${FILE}-->`

    const index = new Slots()
    index.scan(document.body)

    const target = document.getElementById("target")!

    target.innerHTML = `<b data-herb-slot="0:child"><!--herb-slot:1-->in<!--/herb-slot:1--></b><i data-herb-slot="2:child">out</i>`
    index.scan([...target.childNodes])

    expect([0, 1, 2].map((slot) => parentOf(index, slot))).toEqual([null, 0, null])
  })
})

describe("a collection whose markup is replaced on the page", () => {
  test("holds the items that replaced the old ones", () => {
    const list = (key: string) => `<!--herb-slot:1:collection--><!--herb-item:1:${key}--><li><!--herb-slot:2-->${key}<!--/herb-slot:2--></li><!--/herb-item:1--><!--/herb-slot:1-->`
    const index = mounted(`<ul>${list("a")}</ul>`)
    const target = document.querySelector("ul")!

    target.innerHTML = list("b")
    index.scan([...target.childNodes])
    index.prune()

    expect([...index.slot(FILE, 1)!.items.keys()]).toEqual(["b"])
    expect(text(index, index.slotInItem(FILE, 1, "b", 2))).toBe("b")
  })
})

test("a queued revert leaves a permanent partial alone once it is under another key", () => {
  const kept = (content: string) => `<div id="post" data-herb-permanent>${bare(content)}</div>`
  const index = mounted(`<div><!--herb-slot:0:keyed:a--><!--herb-slot:1-->${kept("first")}<!--/herb-slot:1--><!--/herb-slot:0--></div>`)
  const outer = index.slot(FILE, 0)!

  const { token } = index.transaction(() => {
    index.update(index.slot(PARTIAL, 0)!, "changed")
  })

  onceWritten(index, () => {
    index.rebuildKeyed(outer, "b", { 1: kept("server") })
    index.revert(token!)
  })

  index.update(outer, `<!--herb-slot:1-->${kept("written")}<!--/herb-slot:1-->`)

  expect(index.slot(FILE, 0)!.key).toBe("b")
  expect(text(index, index.slot(PARTIAL, 0))).toBe("changed")
})

test("a revert leaves a partial rendered by another partial alone", () => {
  const index = mounted(`<div><!--herb-slot:0-->${bare(bare("first"), "app/views/posts/_card.html.erb")}<!--/herb-slot:0--></div>`)

  const { token } = index.transaction(() => {
    index.update(index.slot(PARTIAL, 0)!, "changed")
  })

  index.update(index.slot(FILE, 0)!, bare(bare("other"), "app/views/posts/_row.html.erb"))

  expect(index.revert(token!)).toBe(true)
  expect(text(index, index.slot(FILE, 0))).toBe("other")
})

test("a revert uses the place of the changed slot when its partial is on the page twice", () => {
  const index = mounted(`<p><!--herb-slot:0-->${region("<!--herb-slot:5-->five<!--/herb-slot:5-->")}<!--/herb-slot:0--></p><p><!--herb-slot:1-->${bare("first")}<!--/herb-slot:1--></p>`)

  const { token } = index.transaction(() => {
    index.update(index.slot(PARTIAL, 0)!, "changed")
  })

  index.update(index.slot(FILE, 1)!, "gone")
  index.update(index.slot(FILE, 0)!, "gone")
  index.update(index.slot(FILE, 0)!, bare("other"))

  expect(index.revert(token!)).toBe(true)
  expect(text(index, index.slot(FILE, 0))).toBe("other")
})

test("links two slots that swapped places when their markup was replaced", () => {
  const index = mounted("<div><!--herb-slot:0--><!--herb-slot:1-->first<!--/herb-slot:1--><!--/herb-slot:0--></div>")
  const element = document.querySelector("div")!

  element.innerHTML = "<!--herb-slot:1--><!--herb-slot:0-->second<!--/herb-slot:0--><!--/herb-slot:1-->"
  index.scan(element)

  const inner = index.slot(FILE, 0)!
  const outer = index.slot(FILE, 1)!

  expect([outer.parent, inner.parent]).toEqual([null, outer])
  expect([outer.children, inner.children]).toEqual([[inner], []])

  index.update(outer, "third")

  expect(element.textContent).toBe("third")
})

test("links an element that was kept around the slot that used to hold it", () => {
  const index = mounted(`<div><!--herb-slot:0--><section data-herb-slot="1:child">first</section><!--/herb-slot:0--></div>`)
  const element = document.querySelector("div")!
  const section = document.querySelector("section")!

  element.replaceChildren(section)
  section.innerHTML = "<!--herb-slot:0-->second<!--/herb-slot:0-->"
  index.scan(document.body)

  const inner = index.slot(FILE, 0)!
  const outer = index.slot(FILE, 1)!

  expect([outer.parent, inner.parent]).toEqual([null, outer])
  expect([outer.children, inner.children]).toEqual([[inner], []])

  index.update(outer, "third")

  expect(section.textContent).toBe("third")
})

test("links a range that was kept around the slot that used to hold it", () => {
  const index = mounted("<div><!--herb-slot:0--><!--herb-slot:1-->first<!--/herb-slot:1--><!--/herb-slot:0--></div>")
  const element = document.querySelector("div")!
  const [, open, content, close] = [...element.childNodes]

  element.replaceChildren(open, content, close)
  open.after(document.createRange().createContextualFragment("<!--herb-slot:0-->second<!--/herb-slot:0-->"))
  index.scan(document.body)

  const inner = index.slot(FILE, 0)!
  const outer = index.slot(FILE, 1)!

  expect([outer.parent, inner.parent]).toEqual([null, outer])
  expect([outer.children, inner.children]).toEqual([[inner], []])

  index.update(outer, "third")

  expect(element.textContent).toBe("third")
})

test("leaves the slots next to a replaced element where they are", () => {
  const index = mounted(`<div><!--herb-slot:0--><b data-herb-slot="1:element">first</b><!--/herb-slot:0--><p data-herb-slot="2:child">next</p></div>`)

  index.update(index.slot(FILE, 1)!, `<i data-herb-slot="1:element">second</i>`)

  expect([0, 1, 2].map((slot) => parentOf(index, slot))).toEqual([null, 0, null])
})

describe("a partial on the page twice under different partials", () => {
  const LEFT = "app/views/posts/_left.html.erb"
  const RIGHT = "app/views/posts/_right.html.erb"

  function nested(): Slots {
    return mounted(`<p>${bare(region("<!--herb-slot:5-->five<!--/herb-slot:5-->"), LEFT)}</p><p>${bare(bare("first"), RIGHT)}</p>`)
  }

  function files(slots: Slot[]): string[] {
    return slots.map((slot) => slot.region.file)
  }

  test("finds the slot around each of its slots", () => {
    const index = nested()

    expect(files(index.surrounding(index.slot(PARTIAL, 5)!))).toEqual([LEFT])
    expect(files(index.surrounding(index.slot(PARTIAL, 0)!))).toEqual([RIGHT])
  })

  test("writes a queued change to the slot around it first", () => {
    const index = nested()
    const outer = index.slot(RIGHT, 0)!

    onceWritten(index, () => {
      index.update(outer, bare("outer"))
      index.update(index.slot(PARTIAL, 0)!, "inner")
    })

    index.update(outer, bare("written"))

    expect(text(index, outer)).toBe("inner")
  })

  test("finds the slot around it after a permanent element moved to another partial", () => {
    const kept = `<div id="kept" data-herb-permanent="">${bare("first")}</div>`
    const index = mounted(`<p>${bare(region("<!--herb-slot:5-->five<!--/herb-slot:5-->"), LEFT)}</p><p><!--herb-slot:1-->${bare(kept, RIGHT)}<!--/herb-slot:1--></p>`)

    index.update(index.slot(FILE, 1)!, bare(kept, INNER))

    expect(files(index.surrounding(index.slot(PARTIAL, 5)!))).toEqual([LEFT])
    expect(files(index.surrounding(index.slot(PARTIAL, 0)!))).toEqual([INNER, FILE])
  })
})

test("finds the slot around a partial that was scanned before the page", () => {
  document.body.innerHTML = `<!--herb-region:${FILE}:aaaaaaaa:0--><div><!--herb-slot:0--><p>${bare("first")}</p><!--/herb-slot:0--></div><!--/herb-region:${FILE}-->`

  const index = new Slots()
  index.scan(document.querySelector("p")!)
  index.scan(document.body)

  expect(index.surrounding(index.slot(PARTIAL, 0)!)).toEqual([index.slot(FILE, 0)])
})

test("registers elements added to different partials with their own partial", () => {
  const container = `<section data-herb-slot="0:child"></section>`

  document.body.innerHTML = region(container) + region(container, INNER)

  const index = new Slots()
  index.scan(document.body)

  const added = [...document.querySelectorAll("section")].map((section) => {
    section.innerHTML = `<b data-herb-slot="1:child">added</b>`

    return section.firstElementChild!
  })

  index.scan(added)

  expect([PARTIAL, INNER].map((file) => index.slot(file, 1)?.anchor)).toEqual(added.map((element) => ({ kind: "content", element })))
  expect([PARTIAL, INNER].map((file) => index.slot(file, 1)?.parent)).toEqual([index.slot(PARTIAL, 0), index.slot(INNER, 0)])
})

describe("an element that is a slot and holds the content of another", () => {
  function shared(content: string): Slots {
    return mounted(`<section data-herb-slot="0:element 1:child">${content}</section>`)
  }

  test("surrounds a partial with both slots", () => {
    const index = shared(bare("first"))

    expect(index.surrounding(index.slot(PARTIAL, 0)!)).toEqual([index.slot(FILE, 1), index.slot(FILE, 0)])
  })

  test("writes a queued change to its content before the partial inside", () => {
    const index = shared(bare("first"))
    const outer = index.slot(FILE, 1)!

    onceWritten(index, () => {
      index.update(outer, bare("outer"))
      index.update(index.slot(PARTIAL, 0)!, "inner")
    })

    index.update(outer, bare("written"))

    expect(text(index, outer)).toBe("inner")
  })

  test("links its content to the slot of the element", () => {
    const index = shared("<!--herb-slot:2-->first<!--/herb-slot:2-->")

    expect([0, 1, 2].map((slot) => parentOf(index, slot))).toEqual([null, 0, 1])
  })

  test("keeps those links when a slot is added to its content", () => {
    const index = shared("")
    const section = document.querySelector("section")!

    section.innerHTML = "<!--herb-slot:2-->first<!--/herb-slot:2-->"
    index.scan([...section.childNodes])

    expect([0, 1, 2].map((slot) => parentOf(index, slot))).toEqual([null, 0, 1])
  })
})

describe("the content of an element that was moved out of a slot, scanned on its own", () => {
  function moved(html: string, target: string): Slots {
    const index = mounted(html)
    const section = document.querySelector("section")!
    const [open, , close] = [...document.querySelector("div")!.childNodes]

    document.querySelector(target)!.append(section)
    section.replaceChildren(open, "second", close)
    index.scan([...section.childNodes])

    return index
  }

  const PAGE = `<div><!--herb-slot:0--><section data-herb-slot="1:child">first</section><!--/herb-slot:0--></div>`

  test("links the slot to the element", () => {
    const index = moved(PAGE, "div")
    const inner = index.slot(FILE, 0)!
    const outer = index.slot(FILE, 1)!

    expect([outer.parent, inner.parent]).toEqual([null, outer])
    expect([outer.children, inner.children]).toEqual([[inner], []])

    index.update(outer, "third")

    expect(text(index, outer)).toBe("third")
  })

  test("links the element to the slot it was moved to", () => {
    const index = moved(`${PAGE}<p data-herb-slot="2:child"></p>`, "p")

    expect([0, 1, 2].map((slot) => parentOf(index, slot))).toEqual([1, 2, null])
  })
})

test("an update whose markup holds the slot that used to be around it links both the right way", () => {
  const index = mounted(`<div><!--herb-slot:0--><section data-herb-slot="1:child">first</section><!--/herb-slot:0--></div>`)
  const outer = index.slot(FILE, 1)!

  document.querySelector("div")!.replaceChildren(document.querySelector("section")!)
  index.update(outer, "<!--herb-slot:0-->second<!--/herb-slot:0-->")

  const inner = index.slot(FILE, 0)!

  expect([outer.parent, inner.parent]).toEqual([null, outer])
  expect([outer.children, inner.children]).toEqual([[inner], []])

  index.update(outer, "third")

  expect(text(index, outer)).toBe("third")
})

describe("markup that is replaced on the page and scanned again", () => {
  const keyed = (key: string) => `<!--herb-slot:0:keyed:${key}--><b data-herb-slot="1:child">${key}</b><!--/herb-slot:0-->`
  const item = (key: string, content = key) => `<!--herb-item:0:${key}--><b data-herb-slot="1:child">${content}</b><!--/herb-item:0-->`
  const list = (items: string) => `<!--herb-slot:0:collection-->${items}<!--/herb-slot:0-->`

  function held(index: Slots): { keys: string[]; children: string[] } {
    const slot = index.slot(FILE, 0)!

    return { keys: [...slot.items.keys()], children: slot.children.map((child) => text(index, child)!) }
  }

  test.each([
    ["a keyed slot", (key: string) => keyed(key)],
    ["a collection", (key: string) => list(item(key))],
  ])("leaves only the new item in %s", (_, markup) => {
    const index = mounted(`<div>${markup("a")}</div>`)
    const element = document.querySelector("div")!

    for (const key of ["b", "c"]) {
      element.innerHTML = markup(key)
      index.scan(element)
    }

    expect(held(index)).toEqual({ keys: ["c"], children: ["c"] })
  })

  test("leaves only the new content of an item that kept its key", () => {
    const index = mounted(`<div>${list(item("a", "first"))}</div>`)
    const element = document.querySelector("div")!

    for (const content of ["second", "third"]) {
      const range = index.rangeOf(index.slot(FILE, 0)!)

      range.deleteContents()
      range.insertNode(range.createContextualFragment(item("a", content)))
      index.scan([...element.childNodes])
    }

    expect(held(index)).toEqual({ keys: ["a"], children: ["third"] })
  })

  test("leaves nothing of the collections inside a replaced item", () => {
    const nested = (key: string) => `<!--herb-slot:2:collection--><!--herb-item:2:${key}--><i data-herb-slot="3:child">${key}</i><!--/herb-item:2--><!--/herb-slot:2-->`
    const markup = (key: string) => list(`<!--herb-item:0:${key}-->${nested(key)}<!--/herb-item:0-->`)
    const index = mounted(`<div>${markup("a")}</div>`)
    const before = index.slotInItem(FILE, 0, "a", 2)!
    const element = document.querySelector("div")!

    element.innerHTML = markup("b")
    index.scan(element)

    expect(before.children).toEqual([])
    expect(held(index)).toEqual({ keys: ["b"], children: ["b"] })
  })

  describe.each([
    ["a keyed slot", (key: string, content: string) => `<!--herb-slot:0:keyed:${key}-->${content}<!--/herb-slot:0-->`],
    ["a collection", (key: string, content: string) => list(`<!--herb-item:0:${key}-->${content}<!--/herb-item:0-->`)],
  ])("with an element kept in %s", (_, wrap) => {
    function moved(content: string): { index: Slots; before: Slot; kept: Element } {
      const index = mounted(`<div>${wrap("a", content)}</div>`)
      const before = index.slotInItem(FILE, 0, "a", 1)!
      const element = document.querySelector("div")!
      const kept = element.firstElementChild!

      element.innerHTML = wrap("b", "<u></u>")
      element.firstElementChild!.replaceWith(kept)
      index.scan(element)

      return { index, before, kept }
    }

    test.each([
      ["on the element", `<b data-herb-slot="1:child">first</b>`],
      ["inside the element", `<b><!--herb-slot:1-->first<!--/herb-slot:1--></b>`],
    ])("moves the slot %s to the new item", (_, content) => {
      const { index, before, kept } = moved(content)
      const slot = index.slotInItem(FILE, 0, "b", 1)

      expect(slot).toBe(before)
      expect(slot!.item).toBe(index.slot(FILE, 0)!.items.get("b"))
      expect(held(index)).toEqual({ keys: ["b"], children: ["first"] })

      index.update(slot!, "changed")

      expect(kept.textContent).toBe("changed")
    })

    test("moves a partial inside the element to the new item", () => {
      const { index } = moved(`<b data-herb-slot="1:child">${bare("first")}</b>`)
      const partial = index.region(PARTIAL)!

      expect(partial.item).toBe(index.slot(FILE, 0)!.items.get("b"))
      expect(partial.slot).toBe(index.slotInItem(FILE, 0, "b", 1))
    })
  })
})
