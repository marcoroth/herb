import { describe, test, expect } from "vitest"

import { Slots } from "../src/slots/slots"

const CARD = "app/views/posts/_card.html.erb"
const CHIP = "app/views/posts/_chip.html.erb"
const VERSION = "aaaaaaaa"

const PARKED = `<!--herb-branch:0:1--><i><!--herb-region:${CHIP}:${VERSION}:.fallback.27fa2a.0--><button data-herb-slot="0:child">1</button><!--/herb-region:${CHIP}--></i>`

function card(occurrence: number): string {
  return `<!--herb-region:${CARD}:${VERSION}:${occurrence}--><div><!--herb-slot:0:conditional--><!--herb-branch:0:0--><p>located</p><!--/herb-slot:0--></div><!--/herb-region:${CARD}-->`
}

function start(): Slots {
  document.body.innerHTML = `${card(0)}${card(1)}<template data-herb-region="${CARD}:${VERSION}"><!--herb-branch:0:0--><p>located</p>${PARKED}</template>`

  const slots = new Slots()

  slots.scan(document.body)

  return slots
}

function chips(): (string | null)[] {
  return [...document.querySelectorAll("button")].map((chip) => chip.textContent)
}

function show(slots: Slots, occurrence: number, branch: number): void {
  slots.switchBranch(slots.slot(CARD, 0, occurrence)!, branch)
}

describe("a partial inside a fallback shown by two copies of a template", () => {
  test("is its own region in each copy", () => {
    const slots = start()

    show(slots, 0, 1)
    show(slots, 1, 1)

    expect(slots.regionsFor(CHIP).map((region) => [region.occurrence, region.ranges.length, region.parent?.occurrence])).toEqual([
      [".fallback.27fa2a.0-1", 1, 0],
      [".fallback.27fa2a.0-2", 1, 1],
    ])
  })

  test("is updated in the copy the payload names only", () => {
    const slots = start()

    show(slots, 0, 1)
    show(slots, 1, 1)

    const { occurrence } = slots.regionsFor(CHIP)[0]

    slots.apply({ template: CHIP, version: VERSION, occurrence, slots: { 0: "2" } })

    expect(chips()).toEqual(["2", "1"])
  })

  test("keeps its region and its value when its copy switches away and back", () => {
    const slots = start()

    show(slots, 0, 1)
    show(slots, 1, 1)

    const { occurrence } = slots.regionsFor(CHIP)[0]

    slots.apply({ template: CHIP, version: VERSION, occurrence, slots: { 0: "2" } })

    show(slots, 0, 0)
    show(slots, 0, 1)

    expect(chips()).toEqual(["2", "1"])
    expect(slots.region(CHIP, occurrence)!.parent!.occurrence).toBe(0)
  })
})

describe("a fallback shown after the client restarts on the same page", () => {
  const OTHER = `<!--herb-branch:0:2--><i><!--herb-region:${CHIP}:${VERSION}:.fallback.27fa2a.0--><button data-herb-slot="0:child">1</button><!--/herb-region:${CHIP}--></i>`

  function restart(): Slots {
    document.body.insertAdjacentHTML("beforeend", `<template data-herb-region="${CARD}:${VERSION}">${PARKED}${OTHER}</template>`)

    const slots = new Slots()

    slots.scan(document.body)

    return slots
  }

  test("has a region apart from the one still on the page", () => {
    show(start(), 0, 1)

    const slots = restart()

    show(slots, 1, 2)

    expect(slots.regionsFor(CHIP).map((region) => [region.occurrence, region.ranges.length, region.parent?.occurrence])).toEqual([
      [".fallback.27fa2a.0-1", 1, 0],
      [".fallback.27fa2a.0-2", 1, 1],
    ])
  })

  test("leaves updates to the copy still on the page to that copy", () => {
    show(start(), 0, 1)

    const slots = restart()

    show(slots, 1, 2)

    slots.apply({ template: CHIP, version: VERSION, occurrence: ".fallback.27fa2a.0-1", slots: { 0: "2" } })

    expect(chips()).toEqual(["2", "1"])
  })
})

describe("a partial with its own key inside a fallback", () => {
  const KEYED = "post_3.0f060f.0"

  function keyed(occurrence: string): Slots {
    document.body.innerHTML = `${card(0)}<template data-herb-region="${CARD}:${VERSION}">${PARKED.replace(".fallback.27fa2a.0", occurrence)}</template>`

    const slots = new Slots()

    slots.scan(document.body)

    return slots
  }

  test("keeps the occurrence its values response names", () => {
    const slots = keyed(KEYED)

    show(slots, 0, 1)

    expect(slots.apply({ template: CHIP, version: VERSION, occurrence: KEYED, slots: { 0: "2" } })).toEqual({ applied: 1, deferred: [] })
    expect(chips()).toEqual(["2"])
  })

  test("is its own region in each copy when only the template around the fallback has a key", () => {
    const slots = keyed("post_3.0f060f.fallback.27fa2a.0")

    show(slots, 0, 1)

    expect(slots.regionsFor(CHIP).map((region) => region.occurrence)).toEqual(["post_3.0f060f.fallback.27fa2a.0-1"])
  })

  test("keeps the occurrence when its key is named fallback", () => {
    const slots = keyed("fallback.0f060f.0")

    show(slots, 0, 1)

    expect(slots.regionsFor(CHIP).map((region) => region.occurrence)).toEqual(["fallback.0f060f.0"])
  })
})

describe("a partial a payload value renders into a parked branch", () => {
  test("keeps the occurrence the server gave it", () => {
    document.body.innerHTML = `${card(0)}<template data-herb-region="${CARD}:${VERSION}"><!--herb-branch:0:1--><i data-herb-slot="1:child"></i></template>`

    const slots = new Slots()

    slots.scan(document.body)
    slots.switchBranch(slots.slot(CARD, 0)!, 1, { 1: `<!--herb-region:${CHIP}:${VERSION}:4--><button data-herb-slot="0:child">1</button><!--/herb-region:${CHIP}-->` })

    expect(slots.regionsFor(CHIP).map((region) => region.occurrence)).toEqual([4])
  })
})
