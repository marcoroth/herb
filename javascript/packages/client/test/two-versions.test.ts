import { describe, test, expect, beforeEach } from "vitest"

import { Slots } from "../src/slots/slots"
import { regionsInValue } from "../src/markup/fragments"

import type { Slot } from "../src/types"

const FILE = "app/views/test.html.erb"
const PARTIAL = "app/views/_card.html.erb"
const OLD = "aaaaaaaa"
const NEW = "bbbbbbbb"

function rendering(version: string, id: string, file = FILE): string {
  return `<!--herb-region:${file}:${version}:0--><div id="${id}"><!--herb-slot:0:conditional--><!--/herb-slot:0--></div><!--/herb-region:${file}-->`
}

function parked(version: string, markup: string, file = FILE): string {
  return `<template data-herb-region="${file}:${version}">${markup}</template>`
}

function add(slots: Slots, markup: string): void {
  document.body.insertAdjacentHTML("beforeend", markup)
  slots.scan(document.body)
}

function slotOf(slots: Slots, version: string, file = FILE): Slot {
  return slots.regionsFor(file).find((region) => region.version === version)!.slots.get(0)!
}

function text(id: string): string {
  return document.getElementById(id)!.textContent!
}

describe("two versions of a template on one page", () => {
  beforeEach(() => { document.body.innerHTML = "" })

  function start(): Slots {
    const slots = new Slots()

    add(slots, rendering(OLD, "old") + parked(OLD, `<!--herb-branch:0:1--><b>old</b>`))
    add(slots, rendering(NEW, "new") + parked(NEW, `<!--herb-branch:0:1--><b>new</b>`))

    return slots
  }

  test("each rendering shows the branch its own version parked", () => {
    const slots = start()

    expect(slots.switchBranch(slotOf(slots, OLD), 1)).toBe(true)
    expect(slots.switchBranch(slotOf(slots, NEW), 1)).toBe(true)
    expect(text("old")).toBe("old")
    expect(text("new")).toBe("new")
  })

  test("a rendering does not show a branch only the other version parked", () => {
    const slots = new Slots()

    add(slots, rendering(OLD, "old"))
    add(slots, rendering(NEW, "new") + parked(NEW, `<!--herb-branch:0:1--><b>new</b>`))

    expect(slots.switchBranch(slotOf(slots, OLD), 1)).toBe(false)
    expect(text("old")).toBe("")
  })

  test("capturing a branch of one version keeps what the other version parked", () => {
    const slots = new Slots()

    add(slots, rendering(OLD, "old").replace("<!--/herb-slot:0-->", "<!--herb-branch:0:0--><i>shown</i><!--/herb-slot:0-->"))
    add(slots, rendering(NEW, "new") + parked(NEW, `<!--herb-branch:0:1--><b>new</b>`))

    expect(slots.capture(slotOf(slots, OLD))).toBe(true)
    expect(slots.switchBranch(slotOf(slots, NEW), 1)).toBe(true)
    expect(text("new")).toBe("new")
  })

  test("payload statics for one version keep what the other version parked", () => {
    const slots = start()

    slots.holdStatics({ file: FILE, version: NEW }, { "0:2": "<i>newer</i>" })

    expect(slots.switchBranch(slotOf(slots, OLD), 1)).toBe(true)
    expect(text("old")).toBe("old")
  })

  test("an evaluated fallback still replaces a provisional one after the other version parked a branch", () => {
    const slots = new Slots()

    add(slots, rendering(OLD, "old") + parked(OLD, `<!--herb-branch:0:0--><p>located</p><!--herb-branch:0:1:provisional--><p>Looking up </p>`))
    slots.switchBranch(slotOf(slots, OLD), 1)
    slots.switchBranch(slotOf(slots, OLD), 0)
    add(slots, parked(OLD, `<!--herb-branch:0:1--><p>Looking up report</p>`))
    add(slots, rendering(NEW, "new") + parked(NEW, `<!--herb-branch:0:1--><p>new</p>`))
    slots.switchBranch(slotOf(slots, OLD), 1)

    expect(text("old")).toBe("Looking up report")
  })

  test("a branch is filled with the attribute parts of its own version", () => {
    const slots = new Slots()
    const branch = `<!--herb-branch:0:1--><a href="" data-herb-slot="1:attribute_interpolation:href">x</a>`
    const manifest = (version: string) => ({ file: FILE, identifier: FILE, version, names: {}, parts: { 1: [`/${version}/`, ""] }, states: null })

    slots.adoptManifests({ [`${FILE}:${OLD}`]: manifest(OLD), [`${FILE}:${NEW}`]: manifest(NEW) })
    add(slots, rendering(OLD, "old") + parked(OLD, branch))
    add(slots, rendering(NEW, "new") + parked(NEW, branch))

    for (const version of [OLD, NEW]) {
      slots.switchBranch(slotOf(slots, version), 1, { 1: ["5"] })
    }

    expect(document.querySelector("#old a")!.getAttribute("href")).toBe(`/${OLD}/5`)
    expect(document.querySelector("#new a")!.getAttribute("href")).toBe(`/${NEW}/5`)
  })

  test("an older version is dropped once nothing on the page uses it", () => {
    const slots = start()

    slots.prune()
    expect(slots.materialize(FILE, "0:1", {}, OLD)?.textContent).toBe("old")

    document.getElementById("old")!.previousSibling!.remove()
    slots.prune()

    expect(slots.materialize(FILE, "0:1", {}, OLD)).toBeNull()
    expect(slots.materialize(FILE, "0:1", {}, NEW)?.textContent).toBe("new")
  })

  test("an older version is kept while a branch that is switched away still holds its rendering", () => {
    const slots = new Slots()

    add(
      slots,
      `<!--herb-region:${FILE}:${OLD}:0--><div><!--herb-slot:0:conditional--><!--herb-branch:0:0-->${rendering(OLD, "old", PARTIAL)}<!--/herb-slot:0--></div><!--/herb-region:${FILE}-->` +
        parked(OLD, `<!--herb-branch:0:1--><b>old</b>`, PARTIAL),
    )
    add(slots, rendering(NEW, "new", PARTIAL) + parked(NEW, `<!--herb-branch:0:1--><b>new</b>`, PARTIAL))

    slots.switchBranch(slotOf(slots, OLD), null)
    slots.prune()
    slots.switchBranch(slotOf(slots, OLD), 0)

    expect(slots.switchBranch(slotOf(slots, OLD, PARTIAL), 1)).toBe(true)
    expect(text("old")).toBe("old")
  })

  test("an older version that only its own parked branches refer to is dropped", () => {
    const slots = new Slots()

    slots.holdStatics({ file: FILE, version: OLD }, { "0:1": rendering(OLD, "old") })
    slots.holdStatics({ file: FILE, version: NEW }, { "0:1": rendering(NEW, "new") })
    slots.prune()

    expect(slots.materialize(FILE, "0:1", {}, OLD)).toBeNull()
    expect(slots.materialize(FILE, "0:1", {}, NEW)).not.toBeNull()
  })

  test("older versions that only refer to each other are dropped", () => {
    const slots = new Slots()

    slots.holdStatics({ file: FILE, version: OLD }, { "0:1": rendering(OLD, "card", PARTIAL) })
    slots.holdStatics({ file: PARTIAL, version: OLD }, { "0:1": rendering(OLD, "page") })
    slots.holdStatics({ file: FILE, version: NEW }, { "0:1": "<b>new</b>" })
    slots.holdStatics({ file: PARTIAL, version: NEW }, { "0:1": "<b>new</b>" })
    slots.prune()

    expect(slots.materialize(FILE, "0:1", {}, OLD)).toBeNull()
    expect(slots.materialize(PARTIAL, "0:1", {}, OLD)).toBeNull()
  })

  test("an older version is kept while a version in use refers to it", () => {
    const slots = new Slots()

    add(slots, rendering(OLD, "old"))
    slots.holdStatics({ file: PARTIAL, version: OLD }, { "0:1": "<b>old card</b>" })
    slots.holdStatics({ file: PARTIAL, version: NEW }, { "0:1": "<b>new card</b>" })
    slots.holdStatics({ file: FILE, version: OLD }, { "0:1": rendering(OLD, "card", PARTIAL) })
    slots.holdStatics({ file: FILE, version: NEW }, { "0:1": "<b>new</b>" })
    slots.prune()

    expect(slots.materialize(PARTIAL, "0:1", {}, OLD)?.textContent).toBe("old card")
  })

  test("an older version is kept while the latest version of another template refers to it", () => {
    const slots = new Slots()

    slots.holdStatics({ file: PARTIAL, version: OLD }, { "0:1": "<b>old card</b>" })
    slots.holdStatics({ file: PARTIAL, version: NEW }, { "0:1": "<b>new card</b>" })
    slots.holdStatics({ file: FILE, version: NEW }, { "0:1": rendering(OLD, "card", PARTIAL) })
    slots.prune()

    expect(slots.materialize(PARTIAL, "0:1", {}, OLD)?.textContent).toBe("old card")
  })

  test("capturing a branch of the older version keeps answering for the version that arrived last", () => {
    const slots = new Slots()

    add(slots, rendering(OLD, "old").replace("<!--/herb-slot:0-->", "<!--herb-branch:0:0--><i>shown</i><!--/herb-slot:0-->") + parked(OLD, `<!--herb-branch:0:1--><b>old</b>`))
    slots.holdStatics({ file: FILE, version: NEW }, { "0:1": "<b>new</b>" })
    slots.capture(slotOf(slots, OLD))

    expect(slots.parked(FILE, "0:1")?.textContent).toBe("new")
  })

  test("a branch asked for by file alone is filled with the parts of the version it came from", () => {
    const slots = new Slots()
    const branch = `<a href="" data-herb-slot="1:attribute_interpolation:href">x</a>`
    const manifest = (version: string) => ({ file: FILE, identifier: FILE, version, names: {}, parts: { 1: [`/${version}/`, ""] }, states: null })

    slots.adoptManifests({ [`${FILE}:${OLD}`]: manifest(OLD), [`${FILE}:${NEW}`]: manifest(NEW) })
    slots.holdStatics({ file: FILE, version: NEW }, { "0:1": branch })
    slots.holdStatics({ file: FILE, version: OLD }, { "0:1": branch })

    expect(slots.materialize(FILE, "0:1", { 1: ["5"] })!.querySelector("a")!.getAttribute("href")).toBe(`/${OLD}/5`)
  })

  test("an older version is kept while only a remembered value of a switched away branch holds its rendering", () => {
    const slots = new Slots()

    add(
      slots,
      `<!--herb-region:${FILE}:${NEW}:0--><div><!--herb-slot:0:conditional--><!--herb-branch:0:0--><!--herb-slot:1:output-->${rendering(OLD, "old", PARTIAL)}<!--/herb-slot:1--><!--herb-slot:2:output-->stale<!--/herb-slot:2--><!--/herb-slot:0--></div><!--/herb-region:${FILE}-->` +
        parked(OLD, `<!--herb-branch:0:1--><b>old</b>`, PARTIAL),
    )
    slots.holdStatics({ file: PARTIAL, version: NEW }, { "0:1": "<b>new</b>" })

    slots.switchBranch(slotOf(slots, NEW), null)
    slots.invalidateStale(slots.region(FILE)!, new Set([2]))
    slots.prune()
    slots.switchBranch(slotOf(slots, NEW), 0)

    expect(slots.switchBranch(slotOf(slots, OLD, PARTIAL), 1)).toBe(true)
    expect(text("old")).toBe("old")
  })

  test("an older version is dropped once the shown branch no longer holds its rendering", () => {
    const slots = new Slots()

    add(
      slots,
      `<!--herb-region:${FILE}:${NEW}:0--><div><!--herb-slot:0:conditional--><!--herb-branch:0:0--><!--herb-slot:1:output-->${rendering(OLD, "old", PARTIAL)}<!--/herb-slot:1--><!--/herb-slot:0--></div><!--/herb-region:${FILE}-->` +
        parked(OLD, `<!--herb-branch:0:1--><b>old</b>`, PARTIAL),
    )
    slots.holdStatics({ file: PARTIAL, version: NEW }, { "0:1": "<b>new</b>" })

    slots.switchBranch(slotOf(slots, NEW), null)
    slots.switchBranch(slotOf(slots, NEW), 0)
    slots.prune()
    expect(slots.materialize(PARTIAL, "0:1", {}, OLD)).not.toBeNull()

    slots.update(slots.slot(FILE, 1)!, "plain")
    slots.prune()
    expect(slots.materialize(PARTIAL, "0:1", {}, OLD)).toBeNull()
  })

  test("a rendering is found in a remembered value after an attribute that looks like a comment", () => {
    expect(regionsInValue(`<a title="<!--">x</a>${rendering(OLD, "old")}`)).toEqual([{ file: FILE, version: OLD }])
    expect(regionsInValue([rendering(OLD, "old"), rendering(NEW, "new")])).toHaveLength(2)
    expect(regionsInValue(null)).toEqual([])
  })
})
