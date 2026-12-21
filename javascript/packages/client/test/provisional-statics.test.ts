import { describe, test, expect } from "vitest"

import { Slots } from "../src/slots/slots"
import { Statics } from "../src/slots/statics"

const FILE = "app/views/test.html.erb"
const VERSION = "c80e7072"

const PROVISIONAL = `<!--herb-branch:2:1:provisional--><p id="card" class="pulse">Looking up </p>`
const EVALUATED = `<!--herb-branch:2:1--><p id="card" class="pulse">Looking up private report</p>`
const OTHER = `<!--herb-branch:2:1--><p id="card" class="pulse">Looking up another report</p>`

function page(...parked: string[]): HTMLElement {
  const holder = document.createElement("div")

  holder.innerHTML = parked.map((markup) => `<template data-herb-region="${FILE}:${VERSION}">${markup}</template>`).join("")

  return holder
}

function fallback(statics: Statics): string | undefined {
  return statics.parked(FILE, "2:1")?.firstElementChild?.outerHTML
}

describe("a fragment fallback parked by more than one occurrence of a template", () => {
  test("an evaluated fallback replaces a provisional one", () => {
    const statics = new Statics()

    statics.adopt(page(PROVISIONAL, EVALUATED))

    expect(fallback(statics)).toBe(`<p id="card" class="pulse">Looking up private report</p>`)
  })

  test("a provisional fallback never replaces an evaluated one", () => {
    const statics = new Statics()

    statics.adopt(page(EVALUATED, PROVISIONAL))

    expect(fallback(statics)).toBe(`<p id="card" class="pulse">Looking up private report</p>`)
  })

  test("the first of two evaluated fallbacks stays", () => {
    const statics = new Statics()

    statics.adopt(page(EVALUATED, OTHER))

    expect(fallback(statics)).toBe(`<p id="card" class="pulse">Looking up private report</p>`)
  })

  test("the first of two provisional fallbacks stays", () => {
    const statics = new Statics()

    statics.adopt(page(PROVISIONAL, PROVISIONAL.replace("Looking up ", "Pending ")))

    expect(fallback(statics)).toBe(`<p id="card" class="pulse">Looking up </p>`)
  })

  test("an evaluated fallback adopted later replaces a provisional one", () => {
    const statics = new Statics()

    statics.adopt(page(PROVISIONAL))
    statics.adopt(page(EVALUATED))

    expect(fallback(statics)).toBe(`<p id="card" class="pulse">Looking up private report</p>`)
  })
})

describe("a provisional fallback the page showed", () => {
  const LIVE =
    `<!--herb-region:${FILE}:${VERSION}:0--><div><!--herb-slot:2:conditional--><!--herb-branch:2:0--><p id="card">located</p><!--/herb-slot:2--></div><!--/herb-region:${FILE}-->` +
    `<template data-herb-region="${FILE}:${VERSION}"><!--herb-branch:2:0--><p id="card">located</p>${PROVISIONAL}</template>`

  function start(): Slots {
    document.body.innerHTML = LIVE

    const slots = new Slots()

    slots.scan(document.body)

    return slots
  }

  function shown(slots: Slots, branch: number): string | undefined {
    slots.apply({ template: FILE, version: VERSION, occurrence: 0, slots: { 2: { branch } } })

    return document.getElementById("card")?.outerHTML
  }

  function adopt(slots: Slots, markup: string): void {
    document.body.append(...page(markup).childNodes)
    slots.scan(document.body)
  }

  test("stays provisional once captured, so an evaluated fallback adopted later still replaces it", () => {
    const slots = start()

    expect(shown(slots, 1)).toBe(`<p id="card" class="pulse">Looking up </p>`)
    expect(shown(slots, 0)).toBe(`<p id="card">located</p>`)

    adopt(slots, EVALUATED)

    expect(shown(slots, 1)).toBe(`<p id="card" class="pulse">Looking up private report</p>`)
  })

  test("stays provisional once captured, even when the evaluated fallback arrived while it was showing", () => {
    const slots = start()

    expect(shown(slots, 1)).toBe(`<p id="card" class="pulse">Looking up </p>`)

    adopt(slots, EVALUATED)

    expect(shown(slots, 0)).toBe(`<p id="card">located</p>`)
    expect(shown(slots, 1)).toBe(`<p id="card" class="pulse">Looking up private report</p>`)
  })
})
