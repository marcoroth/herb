import { describe, test, expect, beforeEach } from "vitest"

import { Slots } from "../src/slots/slots"
import { buildSubtree } from "../src/slots/build"
import { blankSlots, fillSlots, valuesIn } from "../src/markup/fragments"

const FILE = "app/views/test.html.erb"
const PARTIAL = "app/views/_tag.html.erb"

const TAG = `<!--herb-region:${PARTIAL}:c80e7072:0--><b id="tag"><!--herb-slot:3-->new<!--/herb-slot:3--></b><!--/herb-region:${PARTIAL}-->`
const CARD = `<p id="card">Looking up <!--herb-slot:3-->Basel<!--/herb-slot:3--> ${TAG}</p>`

const PAGE =
  `<!--herb-region:${FILE}:aaaaaaaa:0--><div>` +
  `<!--herb-slot:2:conditional--><!--herb-branch:2:0--><i id="idle">idle</i><!--/herb-slot:2-->` +
  `</div><template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:2:1-->${CARD}</template><!--/herb-region:${FILE}-->`

const SHOWN =
  `<!--herb-region:${FILE}:aaaaaaaa:0--><div>` +
  `<!--herb-slot:2:conditional--><!--herb-branch:2:1-->${CARD}<!--/herb-slot:2-->` +
  `</div><template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:2:0--><i id="idle">idle</i></template><!--/herb-region:${FILE}-->`

function mounted(html: string): Slots {
  document.body.innerHTML = html

  const slots = new Slots()
  slots.scan(document.body)

  return slots
}

function fragmentOf(html: string): DocumentFragment {
  return document.createRange().createContextualFragment(html)
}

function htmlOf(fragment: DocumentFragment): string {
  const holder = document.createElement("div")

  holder.append(fragment)

  return holder.innerHTML
}

function text(id: string): string | null {
  return document.getElementById(id)?.textContent ?? null
}

describe("slots inside a nested region", () => {
  beforeEach(() => { document.body.innerHTML = "" })

  test("are left alone when a parked branch is materialized with the parent's values", () => {
    const slots = mounted(PAGE)

    expect(slots.switchBranch(slots.slot(FILE, 2)!, 1, { 3: "" })).toBe(true)

    expect(text("card")).toBe("Looking up  new")
    expect(text("tag")).toBe("new")
  })

  test("are left alone when a captured branch is restored with the parent's values", () => {
    const slots = mounted(SHOWN)

    expect(slots.switchBranch(slots.slot(FILE, 2)!, 0)).toBe(true)
    expect(slots.switchBranch(slots.slot(FILE, 2)!, 1, { 3: "Zurich" })).toBe(true)

    expect(text("card")).toBe("Looking up Zurich new")
    expect(text("tag")).toBe("new")
  })

  test("do not leak into the values remembered for the parent when a branch is captured", () => {
    const slots = mounted(SHOWN)

    expect(slots.switchBranch(slots.slot(FILE, 2)!, 0)).toBe(true)
    expect(slots.switchBranch(slots.slot(FILE, 2)!, 1)).toBe(true)

    expect(text("card")).toBe("Looking up Basel new")
  })

  test("are blanked when a captured branch is parked for other occurrences", () => {
    const slots = mounted(SHOWN)

    expect(slots.switchBranch(slots.slot(FILE, 2)!, 0)).toBe(true)

    expect(htmlOf(slots.parked(FILE, "2:1")!.cloneNode(true) as DocumentFragment)).toBe(
      `<!--herb-branch:2:1--><p id="card">Looking up <!--herb-slot:3--><!--/herb-slot:3--> ${TAG.replace("new", "")}</p>`,
    )
  })

  test("are left alone when a keyed slot is rebuilt from its own blanked markup", () => {
    const keyed =
      `<!--herb-region:${FILE}:aaaaaaaa:0--><div>` +
      `<!--herb-slot:0:keyed:warehouse:1--><b id="playhead" data-herb-slot="1:child">seven</b>` +
      `<!--herb-region:${PARTIAL}:c80e7072:0--><i id="pinned" data-herb-slot="1:child">pinned</i><!--/herb-region:${PARTIAL}-->` +
      `<!--/herb-slot:0--></div><!--/herb-region:${FILE}-->`

    const slots = mounted(keyed)

    expect(slots.rebuildKeyed(slots.slot(FILE, 0)!, "warehouse:2", { 1: "eight" })).toBe(true)

    expect(text("playhead")).toBe("eight")
    expect(text("pinned")).toBe("pinned")
  })

  test("are left alone when a subtree is built from a template", () => {
    document.body.innerHTML = `<span id="target"></span>`

    const target = document.getElementById("target")!

    buildSubtree({ template: fragmentOf(CARD), target, values: { 3: "Bern" } })

    expect(text("card")).toBe("Looking up Bern new")
  })

  test("are not filled, read or blanked through the parent's fragment", () => {
    const anchored =
      `<b data-herb-slot="4:child">own</b><!--herb-slot:3-->Basel<!--/herb-slot:3-->` +
      `<!--herb-region:${PARTIAL}:c80e7072:0--><i data-herb-slot="4:child">nested</i><!--herb-slot:3-->new<!--/herb-slot:3--><!--/herb-region:${PARTIAL}-->` +
      `<u data-herb-slot="5:child">after</u>`

    expect(valuesIn(fragmentOf(anchored))).toEqual({ 3: "Basel", 4: "own", 5: "after" })

    const filled = fragmentOf(anchored)

    fillSlots(filled, { 3: "Bern", 4: "mine", 5: "later" })

    expect(htmlOf(filled)).toBe(
      `<b data-herb-slot="4:child">mine</b><!--herb-slot:3-->Bern<!--/herb-slot:3-->` +
      `<!--herb-region:${PARTIAL}:c80e7072:0--><i data-herb-slot="4:child">nested</i><!--herb-slot:3-->new<!--/herb-slot:3--><!--/herb-region:${PARTIAL}-->` +
      `<u data-herb-slot="5:child">later</u>`,
    )

    const blanked = fragmentOf(anchored)

    blankSlots(blanked, true)

    expect(htmlOf(blanked)).toBe(
      `<b data-herb-slot="4:child"></b><!--herb-slot:3--><!--/herb-slot:3-->` +
      `<!--herb-region:${PARTIAL}:c80e7072:0--><i data-herb-slot="4:child">nested</i><!--herb-slot:3-->new<!--/herb-slot:3--><!--/herb-region:${PARTIAL}-->` +
      `<u data-herb-slot="5:child"></u>`,
    )
  })
  test("are all blanked unless nested values are kept", () => {
    const anchored =
      `<b data-herb-slot="4:child">own</b>` +
      `<!--herb-region:${PARTIAL}:c80e7072:0--><i data-herb-slot="4:child">nested</i><!--herb-slot:3-->new<!--/herb-slot:3--><!--/herb-region:${PARTIAL}-->`

    const blanked = fragmentOf(anchored)

    blankSlots(blanked)

    expect(htmlOf(blanked)).toBe(
      `<b data-herb-slot="4:child"></b>` +
      `<!--herb-region:${PARTIAL}:c80e7072:0--><i data-herb-slot="4:child"></i><!--herb-slot:3--><!--/herb-slot:3--><!--/herb-region:${PARTIAL}-->`,
    )
  })

  test("are not filled with the parent's values when a value inserts a nested region", () => {
    const filled = fragmentOf(`<!--herb-slot:1--><!--/herb-slot:1--><b data-herb-slot="2:attribute:title" title="">own</b>`)

    fillSlots(filled, {
      1: `<!--herb-region:${PARTIAL}:c80e7072:0--><i data-herb-slot="2:attribute:title" title="partial">nested</i><!--/herb-region:${PARTIAL}-->`,
      2: "parent",
    })

    expect(htmlOf(filled)).toBe(
      `<!--herb-slot:1--><!--herb-region:${PARTIAL}:c80e7072:0--><i data-herb-slot="2:attribute:title" title="partial">nested</i><!--/herb-region:${PARTIAL}--><!--/herb-slot:1-->` +
      `<b data-herb-slot="2:attribute:title" title="parent">own</b>`,
    )
  })
})
