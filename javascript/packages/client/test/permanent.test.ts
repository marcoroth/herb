import { describe, test, expect, beforeEach } from "vitest"

import { Slots } from "../src/slots/slots"
import type { Payload } from "../src/types"

const FILE = "app/views/posts/_form.html.erb"

const EDITOR = `<div id="post_body_editor" data-herb-permanent="">server</div>`
const FIELD = `<label>Body</label>${EDITOR}`
const INVALID = `<label>Body</label>${EDITOR}<p class="error">can't be blank</p>`

function region(html: string): string {
  return `<!--herb-region:${FILE}:aaaaaaaa:0-->${html}<!--/herb-region:${FILE}-->`
}

function mounted(html: string): Slots {
  document.body.innerHTML = region(html)

  const index = new Slots()
  index.scan(document.body)

  return index
}

function payload(slots: Payload["slots"]): Payload {
  return { template: FILE, version: "aaaaaaaa", occurrence: 0, slots }
}

function typeInto(editor: Element): void {
  editor.innerHTML = `<div class="toolbar"></div><div contenteditable="true">typed</div>`
}

describe("a permanent element inside a slot", () => {
  beforeEach(() => {
    document.body.innerHTML = ""
  })

  test("keeps the same element while the content around it updates", () => {
    const index = mounted(`<div class="field"><!--herb-slot:0-->${FIELD}<!--/herb-slot:0--></div>`)
    const editor = document.getElementById("post_body_editor")!

    typeInto(editor)

    const report = index.apply(payload({ 0: INVALID }))

    expect(report.applied).toBe(1)
    expect(document.getElementById("post_body_editor")).toBe(editor)
    expect(editor.textContent).toBe("typed")
    expect(document.querySelector(".error")?.textContent).toBe("can't be blank")
    expect(index.slot(FILE, 0)).not.toBeNull()
  })

  test("keeps it in a slot that is the whole content of an element", () => {
    const index = mounted(`<div class="field" data-herb-slot="0:child">${FIELD}</div>`)
    const editor = document.getElementById("post_body_editor")!

    typeInto(editor)

    const report = index.apply(payload({ 0: INVALID }))

    expect(report.applied).toBe(1)
    expect(document.getElementById("post_body_editor")).toBe(editor)
    expect(editor.textContent).toBe("typed")
    expect(document.querySelector(".field .error")?.textContent).toBe("can't be blank")
  })

  test("writes nothing when only the permanent element differs from the payload", () => {
    const index = mounted(`<div class="field"><!--herb-slot:0-->${FIELD}<!--/herb-slot:0--></div>`)
    const editor = document.getElementById("post_body_editor")!
    const label = document.querySelector("label")!

    typeInto(editor)

    const report = index.apply(payload({ 0: FIELD }))

    expect(report.applied).toBe(0)
    expect(report.deferred).toEqual([])
    expect(document.querySelector("label")).toBe(label)
    expect(editor.textContent).toBe("typed")
  })

  test("writes nothing for a bare attribute the browser reads back with an empty value", () => {
    const bare = `<label>Body</label><div id="post_body_editor" data-herb-permanent>server</div>`
    const index = mounted(`<div class="field"><!--herb-slot:0-->${bare}<!--/herb-slot:0--></div>`)

    typeInto(document.getElementById("post_body_editor")!)

    expect(index.apply(payload({ 0: bare })).applied).toBe(0)
  })

  test("removes it when the payload no longer has an element with its id", () => {
    const index = mounted(`<div class="field"><!--herb-slot:0-->${FIELD}<!--/herb-slot:0--></div>`)

    typeInto(document.getElementById("post_body_editor")!)

    const report = index.apply(payload({ 0: `<label>Body</label><p>Read only</p>` }))

    expect(report.applied).toBe(1)
    expect(document.getElementById("post_body_editor")).toBeNull()
    expect(document.querySelector(".field")?.textContent).toBe("BodyRead only")
  })

  test("keeps a permanent element inside another one where it was", () => {
    const nested = `<div id="post_body_field" data-herb-permanent="">${EDITOR}</div>`
    const index = mounted(`<div class="field"><!--herb-slot:0--><label>Body</label>${nested}<!--/herb-slot:0--></div>`)
    const field = document.getElementById("post_body_field")!
    const editor = document.getElementById("post_body_editor")!

    typeInto(editor)

    index.apply(payload({ 0: `<label>Body</label>${nested}<p class="error">can't be blank</p>` }))

    expect(document.getElementById("post_body_field")).toBe(field)
    expect(field.contains(editor)).toBe(true)
    expect(editor.textContent).toBe("typed")
  })

  test("keeps focus inside it when the content around it updates", () => {
    const index = mounted(`<div class="field"><!--herb-slot:0--><label>Tags</label><div id="post_tags" data-herb-permanent=""><input></div><!--/herb-slot:0--></div>`)
    const input = document.querySelector("input")!

    input.focus()

    index.apply(payload({ 0: `<label>Tags</label><div id="post_tags" data-herb-permanent=""><input></div><p class="error">is invalid</p>` }))

    expect(document.querySelector("input")).toBe(input)
    expect(document.activeElement).toBe(input)
  })
})

describe("a slot inside a permanent element", () => {
  test("is not written from a payload", () => {
    const index = mounted(`<div id="post_body_editor" data-herb-permanent=""><!--herb-slot:0-->server<!--/herb-slot:0--></div>`)
    const editor = document.getElementById("post_body_editor")!

    const report = index.apply(payload({ 0: "other" }))

    expect(report.applied).toBe(0)
    expect(editor.textContent).toBe("server")
  })
})

describe("a slot kept inside a permanent element", () => {
  const WRAPPED = `<div id="post_body_editor" data-herb-permanent=""><!--herb-slot:1-->server<!--/herb-slot:1--></div>`
  const ANCHORED = `<div id="post_body_editor" data-herb-permanent=""><span data-herb-slot="1:child">server</span></div>`

  test("stays registered when the slot around it updates", () => {
    const index = mounted(`<div class="field"><!--herb-slot:0--><label>Body</label>${WRAPPED}<!--/herb-slot:0--></div>`)
    const inner = index.slot(FILE, 1)

    const report = index.apply(payload({ 0: `<label>Body</label>${WRAPPED}<p class="error">can't be blank</p>` }))

    expect(report.applied).toBe(1)
    expect(index.slot(FILE, 1)).toBe(inner)
    expect(inner?.parent).toBe(index.slot(FILE, 0))
    expect(index.slot(FILE, 0)?.children).toEqual([inner])
    expect(index.apply(payload({ 1: "other" }))).toEqual({ applied: 0, deferred: [] })
  })

  test("stays registered when it is anchored on an element", () => {
    const index = mounted(`<div class="field"><!--herb-slot:0--><label>Body</label>${ANCHORED}<!--/herb-slot:0--></div>`)
    const inner = index.slot(FILE, 1)

    index.apply(payload({ 0: `<label>Body</label>${ANCHORED}<p class="error">can't be blank</p>` }))

    expect(index.slot(FILE, 1)).toBe(inner)
    expect(inner?.parent).toBe(index.slot(FILE, 0))
    expect(index.apply(payload({ 1: "other" }))).toEqual({ applied: 0, deferred: [] })
  })

  test("is linked to the slot that replaces its parent", () => {
    const field = (error: string) => `<!--herb-slot:2--><label>Body</label>${WRAPPED}${error}<!--/herb-slot:2-->`
    const index = mounted(`<div class="field"><!--herb-slot:0-->${field("")}<!--/herb-slot:0--></div>`)
    const inner = index.slot(FILE, 1)

    index.apply(payload({ 0: field(`<p class="error">can't be blank</p>`) }))

    const parent = index.slot(FILE, 2)

    expect(index.slot(FILE, 1)).toBe(inner)
    expect(inner?.parent).toBe(parent)
    expect(parent?.children).toEqual([inner])
    expect(index.slot(FILE, 0)?.children).toEqual([parent])
  })
})

describe("a slot kept inside a permanent element in a collection row", () => {
  const row = (editor: string, error: string) =>
    `<ul><!--herb-slot:2:collection--><!--herb-item:2:a--><li>${editor}</li><!--/herb-item:2--><!--/herb-slot:2--></ul>${error}`

  test("moves to the row built in its place", () => {
    const editor = `<div id="post_body_editor" data-herb-permanent=""><!--herb-slot:1-->server<!--/herb-slot:1--></div>`
    const index = mounted(`<!--herb-slot:0-->${row(editor, "")}<!--/herb-slot:0-->`)
    const inner = index.slotInItem(FILE, 2, "a", 1)

    index.apply(payload({ 0: row(editor, `<p class="error">can't be blank</p>`) }))

    const item = index.itemsFor(FILE, 2).get("a")

    expect(inner).not.toBeNull()
    expect(index.slotInItem(FILE, 2, "a", 1)).toBe(inner)
    expect(inner?.item).toBe(item)
  })

  test("moves to the row built in its place when it is anchored on an element", () => {
    const editor = `<div id="post_body_editor" data-herb-permanent=""><span data-herb-slot="1:child">server</span></div>`
    const index = mounted(`<!--herb-slot:0-->${row(editor, "")}<!--/herb-slot:0-->`)
    const inner = index.slotInItem(FILE, 2, "a", 1)

    index.apply(payload({ 0: row(editor, `<p class="error">can't be blank</p>`) }))

    expect(inner).not.toBeNull()
    expect(index.slotInItem(FILE, 2, "a", 1)).toBe(inner)
    expect(inner?.item).toBe(index.itemsFor(FILE, 2).get("a"))
  })
})

describe("a partial inside a permanent element in a collection row", () => {
  const PARTIAL = "app/views/posts/_editor.html.erb"

  const row = (error: string) =>
    `<ul><!--herb-slot:2:collection--><!--herb-item:2:a--><li><!--herb-slot:3-->` +
    `<div id="post_body_editor" data-herb-permanent=""><!--herb-region:${PARTIAL}:bbbbbbbb:0-->server<!--/herb-region:${PARTIAL}--></div>` +
    `<!--/herb-slot:3--></li><!--/herb-item:2--><!--/herb-slot:2--></ul>${error}`

  test("belongs to the row and slot built in its place", () => {
    const index = mounted(`<!--herb-slot:0-->${row("")}<!--/herb-slot:0-->`)
    const partial = index.region(PARTIAL)

    index.apply(payload({ 0: row(`<p class="error">can't be blank</p>`) }))

    expect(partial).not.toBeNull()
    expect(index.region(PARTIAL)).toBe(partial)
    expect(partial?.item).toBe(index.itemsFor(FILE, 2).get("a"))
    expect(partial?.slot).toBe(index.slotInItem(FILE, 2, "a", 3))
  })

  test("belongs to a kept slot that is inside the same permanent element", () => {
    const kept = (error: string) =>
      `<ul><!--herb-slot:2:collection--><!--herb-item:2:a--><li>` +
      `<div id="post_body_editor" data-herb-permanent=""><!--herb-slot:3--><!--herb-region:${PARTIAL}:bbbbbbbb:0-->server<!--/herb-region:${PARTIAL}--><!--/herb-slot:3--></div>` +
      `</li><!--/herb-item:2--><!--/herb-slot:2--></ul>${error}`
    const index = mounted(`<!--herb-slot:0-->${kept("")}<!--/herb-slot:0-->`)
    const partial = index.region(PARTIAL)
    const slot = index.slotInItem(FILE, 2, "a", 3)

    index.apply(payload({ 0: kept(`<p class="error">can't be blank</p>`) }))

    expect(slot).not.toBeNull()
    expect(index.slotInItem(FILE, 2, "a", 3)).toBe(slot)
    expect(partial?.slot).toBe(slot)
    expect(partial?.item).toBe(index.itemsFor(FILE, 2).get("a"))
  })
})

describe("a partial inside a permanent element of a partial that is rendered again", () => {
  const CALLER = "app/views/posts/_field.html.erb"
  const PARTIAL = "app/views/posts/_editor.html.erb"

  const caller = (error: string) =>
    `<!--herb-region:${CALLER}:cccccccc:0--><!--herb-slot:0-->` +
    `<div id="post_body_editor" data-herb-permanent=""><!--herb-region:${PARTIAL}:dddddddd:0-->server<!--/herb-region:${PARTIAL}--></div>` +
    `<!--/herb-slot:0-->${error}<!--/herb-region:${CALLER}-->`

  test("belongs to the caller built in its place", () => {
    const index = mounted(`<!--herb-slot:0-->${caller("")}<!--/herb-slot:0-->`)
    const partial = index.region(PARTIAL)
    const before = index.region(CALLER)

    index.apply(payload({ 0: caller(`<p class="error">can't be blank</p>`) }))

    const after = index.region(CALLER)

    expect(after).not.toBe(before)
    expect(index.region(PARTIAL)).toBe(partial)
    expect(partial?.parent).toBe(after)
    expect(partial?.slot).toBe(index.slot(CALLER, 0))
  })
})

describe("a slot kept inside a permanent element of a partial that is rendered again", () => {
  const PARTIAL = "app/views/posts/_field.html.erb"

  const partial = (editor: string, error: string) =>
    `<!--herb-region:${PARTIAL}:cccccccc:0--><div id="post_body_editor" data-herb-permanent="">${editor}</div>${error}<!--/herb-region:${PARTIAL}-->`

  function rendered(editor: string): { index: Slots; kept: ReturnType<Slots["slot"]> } {
    const index = mounted(`<!--herb-slot:0-->${partial(editor, "")}<!--/herb-slot:0-->`)
    const kept = index.slot(PARTIAL, 1)

    index.apply(payload({ 0: partial(editor, `<p class="error">can't be blank</p>`) }))

    return { index, kept }
  }

  test("stays registered in the partial built in its place", () => {
    const { index, kept } = rendered(`<!--herb-slot:1-->server<!--/herb-slot:1-->`)

    expect(kept).not.toBeNull()
    expect(index.slot(PARTIAL, 1)).toBe(kept)
    expect(kept?.region).toBe(index.region(PARTIAL))
    expect(index.apply({ template: PARTIAL, version: "cccccccc", occurrence: 0, slots: { 1: "other" } })).toEqual({ applied: 0, deferred: [] })
  })

  test("stays registered in the partial built in its place when it is anchored on an element", () => {
    const { index, kept } = rendered(`<span data-herb-slot="1:child">server</span>`)

    expect(kept).not.toBeNull()
    expect(index.slot(PARTIAL, 1)).toBe(kept)
    expect(kept?.region).toBe(index.region(PARTIAL))
    expect(index.apply({ template: PARTIAL, version: "cccccccc", occurrence: 0, slots: { 1: "other" } })).toEqual({ applied: 0, deferred: [] })
  })
})

describe("a slot kept inside a permanent element when another partial takes its place", () => {
  const BEFORE = "app/views/posts/_draft.html.erb"
  const AFTER = "app/views/posts/_published.html.erb"
  const EDITOR = `<div id="post_body_editor" data-herb-permanent=""><!--herb-slot:1-->server<!--/herb-slot:1--></div>`

  test("leaves the slot of the new partial registered", () => {
    const index = mounted(`<!--herb-slot:0--><!--herb-region:${BEFORE}:cccccccc:0-->${EDITOR}<!--/herb-region:${BEFORE}--><!--/herb-slot:0-->`)
    const kept = index.slot(BEFORE, 1)

    index.apply(payload({ 0: `<!--herb-region:${AFTER}:dddddddd:0-->${EDITOR}<p><!--herb-slot:1-->draft<!--/herb-slot:1--></p><!--/herb-region:${AFTER}-->` }))

    const fresh = index.slot(AFTER, 1)

    expect(kept).not.toBeNull()
    expect(fresh).not.toBe(kept)
    expect(index.apply({ template: AFTER, version: "dddddddd", occurrence: 0, slots: { 1: "published" } }).applied).toBe(1)
    expect(document.querySelector("p")?.textContent).toBe("published")
    expect(document.getElementById("post_body_editor")?.textContent).toBe("server")
  })
})

describe("a partial kept inside a moved range of its caller", () => {
  const CALLER = "app/views/posts/_layout.html.erb"
  const OTHER = "app/views/posts/_sidebar.html.erb"
  const PARTIAL = "app/views/posts/_editor.html.erb"

  const caller = (error: string) =>
    `<!--herb-region:${CALLER}:cccccccc:0-->main` +
    `<!--herb-region:${OTHER}:dddddddd:0-->` +
    `<!--herb-region:${CALLER}:cccccccc:0--><div id="post_body_editor" data-herb-permanent=""><!--herb-region:${PARTIAL}:eeeeeeee:0-->server<!--/herb-region:${PARTIAL}--></div><!--/herb-region:${CALLER}-->` +
    `<!--/herb-region:${OTHER}-->${error}<!--/herb-region:${CALLER}-->`

  test("belongs to the caller and not to the partial between the ranges", () => {
    const index = mounted(`<!--herb-slot:0-->${caller("")}<!--/herb-slot:0-->`)
    const partial = index.region(PARTIAL)

    expect(partial?.parent).toBe(index.region(CALLER))

    index.apply(payload({ 0: caller(`<p class="error">can't be blank</p>`) }))

    expect(index.region(PARTIAL)).toBe(partial)
    expect(partial?.parent).toBe(index.region(CALLER))
  })
})

describe("a partial with an element slot next to its region markers", () => {
  const PARTIAL = "app/views/posts/_title.html.erb"

  test("keeps the slot that renders it when the element slot updates", () => {
    const index = mounted(`<!--herb-slot:0--><div><!--herb-region:${PARTIAL}:bbbbbbbb:0--><span data-herb-slot="0:element">old</span><!--/herb-region:${PARTIAL}--></div><!--/herb-slot:0-->`)
    const partial = index.region(PARTIAL)

    const report = index.apply({ template: PARTIAL, version: "bbbbbbbb", occurrence: 0, slots: { 0: `<span data-herb-slot="0:element">new</span>` } })

    expect(report.applied).toBe(1)
    expect(document.querySelector("span")?.textContent).toBe("new")
    expect(partial?.parent).toBe(index.region(FILE))
    expect(partial?.slot).toBe(index.slot(FILE, 0))
  })
})

describe("a slot kept inside a permanent element in a keyed slot", () => {
  const keyed = (editor: string, error: string) => `<!--herb-slot:2:keyed:post:1-->${editor}<!--/herb-slot:2-->${error}`

  test("moves to the item built in its place", () => {
    const editor = `<div id="post_body_editor" data-herb-permanent=""><!--herb-slot:1-->server<!--/herb-slot:1--></div>`
    const index = mounted(`<!--herb-slot:0-->${keyed(editor, "")}<!--/herb-slot:0-->`)
    const inner = index.slotInItem(FILE, 2, "post:1", 1)

    index.apply(payload({ 0: keyed(editor, `<p class="error">can't be blank</p>`) }))

    expect(inner).not.toBeNull()
    expect(index.slotInItem(FILE, 2, "post:1", 1)).toBe(inner)
    expect(inner?.item).toBe(index.itemsFor(FILE, 2).get("post:1"))
  })

  test("moves to the item built in its place when it is anchored on an element", () => {
    const editor = `<div id="post_body_editor" data-herb-permanent=""><span data-herb-slot="1:child">server</span></div>`
    const index = mounted(`<!--herb-slot:0-->${keyed(editor, "")}<!--/herb-slot:0-->`)
    const inner = index.slotInItem(FILE, 2, "post:1", 1)

    index.apply(payload({ 0: keyed(editor, `<p class="error">can't be blank</p>`) }))

    expect(inner).not.toBeNull()
    expect(index.slotInItem(FILE, 2, "post:1", 1)).toBe(inner)
    expect(inner?.item).toBe(index.itemsFor(FILE, 2).get("post:1"))
  })
})

describe("a permanent element moved out of another permanent element", () => {
  test("links the slot inside it to the slot that now encloses it", () => {
    const inner = `<div id="q" data-herb-permanent=""><!--herb-slot:2-->x<!--/herb-slot:2--></div>`
    const index = mounted(`<!--herb-slot:0--><div id="p" data-herb-permanent=""><!--herb-slot:1-->${inner}<!--/herb-slot:1--></div><!--/herb-slot:0-->`)
    const outer = index.slot(FILE, 0)
    const middle = index.slot(FILE, 1)
    const moved = index.slot(FILE, 2)

    index.apply(payload({ 0: `<div id="p" data-herb-permanent=""><!--herb-slot:1--><!--/herb-slot:1--></div>${inner}` }))

    expect(document.getElementById("q")?.parentElement).toBe(document.body)
    expect(moved?.parent).toBe(outer)
    expect(middle?.children).toEqual([])
    expect(outer?.children).toContain(moved)
  })
})

describe("a permanent element directly inside an svg slot", () => {
  test("keeps the same input and its value", () => {
    const foreign = `<foreignObject id="chart_note" data-herb-permanent="" width="100" height="20"><input value="server"></foreignObject>`
    const index = mounted(`<svg><!--herb-slot:0--><rect width="1" height="1"></rect>${foreign}<!--/herb-slot:0--></svg>`)
    const kept = document.getElementById("chart_note")!
    const input = kept.querySelector("input")!

    input.focus()
    input.value = "typed"

    const report = index.apply(payload({ 0: `<circle r="1"></circle>${foreign}` }))

    expect(report.applied).toBe(1)
    expect(document.querySelector("svg circle")).not.toBeNull()
    expect(document.getElementById("chart_note")).toBe(kept)
    expect(document.querySelector("input")).toBe(input)
    expect(input.value).toBe("typed")
    expect(document.activeElement).toBe(input)
  })
})

describe("a script in the same slot as a permanent element", () => {
  test("writes nothing when its text holds the element's markup", () => {
    const typed = `<div id="post_body_editor" data-herb-permanent=""><div class="toolbar"></div><div contenteditable="true">typed</div></div>`
    const script = `<script type="text/plain">${typed}</script>`
    const index = mounted(`<div class="field"><!--herb-slot:0-->${script}${FIELD}<!--/herb-slot:0--></div>`)
    const editor = document.getElementById("post_body_editor")!

    typeInto(editor)

    expect(editor.outerHTML).toBe(typed)
    expect(index.apply(payload({ 0: `${script}${FIELD}` })).applied).toBe(0)
    expect(document.getElementById("post_body_editor")).toBe(editor)
  })
})

describe("a block around a permanent element", () => {
  test("is covered by its interior when only the permanent element differs", () => {
    const index = mounted(`<!--herb-slot:0:block--><form><!--herb-slot:1-->${FIELD}<!--/herb-slot:1--></form><!--/herb-slot:0-->`)
    const editor = document.getElementById("post_body_editor")!

    typeInto(editor)

    const report = index.apply(payload({ 0: `<form>${FIELD}</form>`, 1: FIELD }))

    expect(report.deferred).toEqual([])
    expect(report.applied).toBe(0)
    expect(editor.textContent).toBe("typed")
  })
})

describe("a widget that keeps its value in a hidden input", () => {
  const INPUT = `<input type="hidden" name="post[body]" id="post_body_input" value="server">`
  const WIDGET = `<div id="post_body_field" data-herb-permanent="">${INPUT}<div id="post_body_editor">server</div></div>`

  function typeIntoWidget(): void {
    ;(document.getElementById("post_body_input") as HTMLInputElement).value = "typed"
    document.getElementById("post_body_editor")!.textContent = "typed"
  }

  test("keeps the input's value when a permanent element wraps both", () => {
    const index = mounted(`<div class="field"><!--herb-slot:0--><label>Body</label>${WIDGET}<!--/herb-slot:0--></div>`)
    const input = document.getElementById("post_body_input") as HTMLInputElement

    typeIntoWidget()

    const report = index.apply(payload({ 0: `<label>Body</label>${WIDGET}<p class="error">can't be blank</p>` }))

    expect(report.applied).toBe(1)
    expect(document.getElementById("post_body_input")).toBe(input)
    expect(input.value).toBe("typed")
    expect(document.querySelector(".error")?.textContent).toBe("can't be blank")
  })

  test("writes nothing when only the input inside the wrapper differs", () => {
    const index = mounted(`<div class="field"><!--herb-slot:0--><label>Body</label>${WIDGET}<!--/herb-slot:0--></div>`)

    typeIntoWidget()

    expect(index.apply(payload({ 0: `<label>Body</label>${WIDGET}` })).applied).toBe(0)
    expect((document.getElementById("post_body_input") as HTMLInputElement).value).toBe("typed")
  })
})

describe("a permanent element in a conditional that switches branches", () => {
  const NEW = `<label>New post</label>${EDITOR}`
  const EDIT = `<label>Edit post</label>${EDITOR}<p class="hint">Saved drafts</p>`

  function conditional(shown: string, parked: string): string {
    return `<div class="field"><!--herb-slot:0:conditional--><!--herb-branch:0:0-->${shown}<!--/herb-slot:0--></div><template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:1-->${parked}</template>`
  }

  test("keeps the same element when the new branch is built from parked statics", () => {
    const index = mounted(conditional(NEW, EDIT))
    const editor = document.getElementById("post_body_editor")!

    typeInto(editor)

    index.apply(payload({ 0: { branch: 1 } }))

    expect(index.slot(FILE, 0)?.branch).toBe(1)
    expect(document.querySelector("label")?.textContent).toBe("Edit post")
    expect(document.querySelector(".hint")?.textContent).toBe("Saved drafts")
    expect(document.getElementById("post_body_editor")).toBe(editor)
    expect(editor.textContent).toBe("typed")
  })

  test("keeps it when switching back to a branch the page captured", () => {
    const index = mounted(conditional(NEW, EDIT))
    const editor = document.getElementById("post_body_editor")!

    index.apply(payload({ 0: { branch: 1 } }))
    typeInto(editor)
    index.apply(payload({ 0: { branch: 0 } }))

    expect(index.slot(FILE, 0)?.branch).toBe(0)
    expect(document.querySelector("label")?.textContent).toBe("New post")
    expect(document.getElementById("post_body_editor")).toBe(editor)
    expect(editor.textContent).toBe("typed")
  })

  test("keeps focus inside it", () => {
    const tags = `<div id="post_tags" data-herb-permanent=""><input></div>`
    const index = mounted(conditional(`<label>Tags</label>${tags}`, `<label>Tags</label>${tags}<p class="error">is invalid</p>`))
    const input = document.querySelector("input")!

    input.focus()

    index.apply(payload({ 0: { branch: 1 } }))

    expect(document.querySelector(".error")?.textContent).toBe("is invalid")
    expect(document.querySelector("input")).toBe(input)
    expect(document.activeElement).toBe(input)
  })

  test("keeps focus inside it when the new branch has an autofocus input", () => {
    const tags = `<div id="post_tags" data-herb-permanent=""><input></div>`
    const index = mounted(conditional(tags, `<input id="post_title" autofocus>${tags}`))
    const input = document.querySelector("input")!

    input.focus()

    index.apply(payload({ 0: { branch: 1 } }))

    expect(document.getElementById("post_title")).not.toBeNull()
    expect(document.activeElement).toBe(input)
  })

  test("holds the branch a focus handler switches to", () => {
    const tags = `<div id="post_tags" data-herb-permanent=""><input></div>`
    const index = mounted(conditional(`<label>New post</label>${tags}`, `<label>Edit post</label>${tags}`))
    const slot = index.slot(FILE, 0)!
    const input = document.querySelector("input")!

    input.focus()
    input.addEventListener("focus", () => index.switchBranch(slot, 0), { once: true })

    index.apply(payload({ 0: { branch: 1 } }))

    expect(slot.branch).toBe(0)
    expect(document.querySelector("label")?.textContent).toBe("New post")
    expect(document.activeElement).toBe(input)
  })

  test("leaves the values of the branch a focus handler switches to", () => {
    const tags = `<div id="post_tags" data-herb-permanent=""><input></div>`
    const branch = `<label data-herb-slot="2:child"></label>${tags}`
    const index = mounted(conditional(branch, branch))
    const slot = index.slot(FILE, 0)!
    const input = document.querySelector("input")!

    input.focus()
    input.addEventListener("focus", () => index.switchBranch(slot, 0, { 2: "New post" }), { once: true })

    const report = index.apply(payload({ 0: { branch: 1, slots: { 2: "Edit post" } } }))

    expect(report).toEqual({ applied: 1, deferred: [] })
    expect(slot.branch).toBe(0)
    expect(document.querySelector("label")?.textContent).toBe("New post")
  })

  test("removes it when the new branch has no element with its id", () => {
    const index = mounted(conditional(NEW, `<p>Read only</p>`))

    typeInto(document.getElementById("post_body_editor")!)

    index.apply(payload({ 0: { branch: 1 } }))

    expect(document.getElementById("post_body_editor")).toBeNull()
    expect(document.querySelector(".field")?.textContent).toBe("Read only")
  })

  test("keeps the slots inside it registered", () => {
    const wrapped = `<div id="post_body_editor" data-herb-permanent=""><!--herb-slot:1-->server<!--/herb-slot:1--></div>`
    const index = mounted(conditional(`<label>New post</label>${wrapped}`, `<label>Edit post</label>${wrapped}`))
    const inner = index.slot(FILE, 1)

    index.apply(payload({ 0: { branch: 1 } }))

    expect(document.querySelector("label")?.textContent).toBe("Edit post")
    expect(index.slot(FILE, 1)).toBe(inner)
    expect(inner?.parent).toBe(index.slot(FILE, 0))
    expect(index.slot(FILE, 0)?.children).toEqual([inner])
    expect(index.apply(payload({ 1: "other" }))).toEqual({ applied: 0, deferred: [] })
  })
})

describe("a permanent element in a keyed slot that is built again", () => {
  const WRAPPED = `<div id="post_body_editor" data-herb-permanent=""><!--herb-slot:1-->server<!--/herb-slot:1--></div>`

  function keyed(inner: string): string {
    return `<div class="post"><!--herb-slot:0:keyed:post:1--><label data-herb-slot="2:child">Post 1</label>${inner}<!--/herb-slot:0--></div><template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:item--><label data-herb-slot="2:child"></label>${inner}</template>`
  }

  test("keeps the same element when the key changes", () => {
    const index = mounted(keyed(EDITOR))
    const editor = document.getElementById("post_body_editor")!

    typeInto(editor)

    index.apply(payload({ 0: { key: "post:2", slots: { 2: "Post 2" } } }))

    expect(index.slot(FILE, 0)?.key).toBe("post:2")
    expect(document.querySelector("label")?.textContent).toBe("Post 2")
    expect(document.getElementById("post_body_editor")).toBe(editor)
    expect(editor.textContent).toBe("typed")
  })

  test("keeps focus inside it", () => {
    const index = mounted(keyed(`<div id="post_tags" data-herb-permanent=""><input></div>`))
    const input = document.querySelector("input")!

    input.focus()

    index.apply(payload({ 0: { key: "post:2", slots: { 2: "Post 2" } } }))

    expect(document.querySelector("input")).toBe(input)
    expect(document.activeElement).toBe(input)
  })

  test("keeps focus inside it when the rebuilt markup has an autofocus input", () => {
    const index = mounted(keyed(`<input id="post_title" autofocus><div id="post_tags" data-herb-permanent=""><input></div>`))
    const input = document.querySelector<HTMLInputElement>("#post_tags input")!

    input.focus()

    index.apply(payload({ 0: { key: "post:2", slots: { 2: "Post 2" } } }))

    expect(document.activeElement).toBe(input)
  })

  test("holds the key a focus handler rebuilds it for", () => {
    const index = mounted(keyed(`<div id="post_tags" data-herb-permanent=""><input></div>`))
    const slot = index.slot(FILE, 0)!
    const input = document.querySelector("input")!

    input.focus()
    input.addEventListener("focus", () => index.rebuildKeyed(slot, "post:3", { 2: "Post 3" }), { once: true })

    const report = index.apply(payload({ 0: { key: "post:2", slots: { 2: "Post 2" } } }))

    expect(report).toEqual({ applied: 0, deferred: [] })
    expect(slot.key).toBe("post:3")
    expect([...slot.items.keys()]).toEqual(["post:3"])
    expect(document.querySelector("label")?.textContent).toBe("Post 3")
    expect(document.activeElement).toBe(input)
  })

  test("moves the slots inside it to the rebuilt item", () => {
    const index = mounted(keyed(WRAPPED))
    const slot = index.slot(FILE, 0)!
    const inner = index.slotInItem(FILE, 0, "post:1", 1)

    index.apply(payload({ 0: { key: "post:2", slots: { 2: "Post 2" } } }))

    const held = slot.items.get("post:2")!

    expect(index.slotInItem(FILE, 0, "post:2", 1)).toBe(inner)
    expect(inner?.item).toBe(held)
    expect(inner?.parent).toBe(slot)
    expect(slot.children).toContain(inner)
    expect(index.apply(payload({ 0: { key: "post:2", slots: { 1: "other" } } }))).toEqual({ applied: 0, deferred: [] })
    expect(document.getElementById("post_body_editor")?.textContent).toBe("server")
  })
})

describe("a focused permanent element when a subscriber throws", () => {
  const FIELD = `<div id="post_tags" data-herb-permanent=""><input></div>`

  function throwing(html: string): { index: Slots; input: HTMLInputElement } {
    const index = mounted(html)
    const input = document.querySelector("input")!
    const fail = () => {
      throw new Error("subscriber failed")
    }

    index.subscribe({ valueWritten: fail, branchSwitched: fail, keyedRebuilt: fail })
    input.focus()

    return { index, input }
  }

  test("keeps focus when a value updates", () => {
    const { index, input } = throwing(`<div><!--herb-slot:0-->${FIELD}<!--/herb-slot:0--></div>`)

    expect(() => index.update(index.slot(FILE, 0)!, `new ${FIELD}`)).toThrow("subscriber failed")
    expect(document.activeElement).toBe(input)
  })

  test("keeps focus when a conditional switches its branch", () => {
    const { index, input } = throwing(
      `<div><!--herb-slot:0:conditional--><!--herb-branch:0:0-->${FIELD}<!--/herb-slot:0--></div>` +
        `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:1-->one${FIELD}</template>`,
    )

    expect(() => index.switchBranch(index.slot(FILE, 0)!, 1)).toThrow("subscriber failed")
    expect(document.activeElement).toBe(input)
  })

  test("keeps focus when a keyed slot is rebuilt", () => {
    const { index, input } = throwing(
      `<div><!--herb-slot:0:keyed:post:1-->${FIELD}<!--/herb-slot:0--></div>` +
        `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:item-->${FIELD}</template>`,
    )

    expect(() => index.rebuildKeyed(index.slot(FILE, 0)!, "post:2")).toThrow("subscriber failed")
    expect(document.activeElement).toBe(input)
  })
})
