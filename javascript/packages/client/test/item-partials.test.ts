import { describe, test, expect, beforeEach } from "vitest"

import { Slots } from "../src/slots/slots"
import type { Payload, PayloadSlots } from "../src/types"

const FILE = "app/views/admin/subscriptions/index.html.erb"
const TOGGLE = "app/views/admin/subscriptions/_status_toggle.html.erb"
const BADGE = "app/views/admin/subscriptions/_badge.html.erb"
const STATUS = "app/views/admin/subscriptions/_status.html.erb"

function form(id: number, label = "Active"): string {
  return `<form action="/admin/subscriptions/${id}/toggle_active"><button id="status_toggle_subscription_${id}">${label}</button></form>`
}

function toggle(id: number, occurrence: number): string {
  return (
    `<!--herb-region:${TOGGLE}:9e91e634:${occurrence}--><!--herb-slot:0:block-->` +
    `<form action="/admin/subscriptions/${id}/toggle_active"><button id="status_toggle_subscription_${id}">` +
    `<!--herb-slot:1:conditional--><!--herb-branch:1:0-->Active<!--/herb-slot:1-->` +
    `</button></form><!--/herb-slot:0--><!--/herb-region:${TOGGLE}-->`
  )
}

function badge(text: string, occurrence: number): string {
  return `<!--herb-region:${BADGE}:bbbbbbbb:${occurrence}--><span class="badge" data-herb-slot="0:child">${text}</span><!--/herb-region:${BADGE}-->`
}

function status(occurrence: number): string {
  return `<!--herb-region:${STATUS}:cccccccc:${occurrence}--><!--herb-slot:0:conditional--><!--herb-branch:0:0--><b>Active</b><!--/herb-slot:0--><!--/herb-region:${STATUS}-->`
}

function row(id: number, name: string, partial: string): string {
  return `<!--herb-item:0:${id}--><tr><td data-herb-slot="1:child">${name}</td><td><!--herb-slot:2-->${partial}<!--/herb-slot:2--></td></tr><!--/herb-item:0-->`
}

function table(rows: string): string {
  return `<!--herb-region:${FILE}:aaaaaaaa:0--><table><tbody><!--herb-slot:0:collection-->${rows}<!--/herb-slot:0--></tbody></table><!--/herb-region:${FILE}-->`
}

function toggleValues(id: number, occurrence: number): Payload {
  return { template: TOGGLE, version: "9e91e634", occurrence, slots: { 1: { branch: 0, slots: {} }, 0: form(id) } }
}

function badgeValues(text: string, occurrence: number): Payload {
  return { template: BADGE, version: "bbbbbbbb", occurrence, slots: { 0: text } }
}

function rows(entries: [string, PayloadSlots][]): Payload {
  return {
    template: FILE,
    version: "aaaaaaaa",
    occurrence: 0,
    slots: { 0: { items: Object.fromEntries(entries), order: entries.map(([key]) => key) } },
  }
}

function mounted(html: string): Slots {
  document.body.innerHTML = html

  const index = new Slots()

  index.scan(document.body)

  return index
}

function toggles(): string[] {
  return [...document.querySelectorAll("[id^=status_toggle]")].map((button) => `${button.closest("form")!.getAttribute("action")} ${button.textContent}`)
}

function badges(): string[] {
  return [...document.querySelectorAll(".badge")].map((span) => span.textContent!)
}

beforeEach(() => {
  document.body.innerHTML = ""
})

describe("a partial inside a keyed row the response brings in", () => {
  test("fills the partial of a new row from its entry in the values", () => {
    const index = mounted(table(row(14, "Ada", toggle(14, 0))))

    const report = index.apply(rows([
      ["14", { 1: "Ada", 2: toggleValues(14, 0) }],
      ["15", { 1: "Grace", 2: toggleValues(15, 1) }],
    ]))

    expect(toggles()).toEqual([
      "/admin/subscriptions/14/toggle_active Active",
      "/admin/subscriptions/15/toggle_active Active",
    ])
    expect(report.deferred).toEqual([{ file: TOGGLE, occurrence: 1, index: 1, reason: "no-slot" }])
  })

  test("fills the partials of rows that come back after the collection emptied", () => {
    const index = mounted(table(row(14, "Ada", toggle(14, 0)) + row(15, "Grace", toggle(15, 1))))

    index.apply(rows([]))

    expect(toggles()).toEqual([])

    index.apply(rows([
      ["14", { 1: "Ada", 2: toggleValues(14, 0) }],
      ["15", { 1: "Grace", 2: toggleValues(15, 1) }],
    ]))

    expect(toggles()).toEqual([
      "/admin/subscriptions/14/toggle_active Active",
      "/admin/subscriptions/15/toggle_active Active",
    ])
    expect(document.body.innerHTML).not.toContain("<!--herb-slot:2--><!--/herb-slot:2-->")
  })

  test("indexes the partial it builds so later values reach it", () => {
    const index = mounted(table(row(14, "Ada", badge("Active", 0))))

    index.apply(rows([
      ["14", { 1: "Ada", 2: badgeValues("Active", 0) }],
      ["15", { 1: "Grace", 2: badgeValues("Paused", 1) }],
    ]))

    expect(badges()).toEqual(["Active", "Paused"])

    const report = index.apply(rows([
      ["14", { 1: "Ada", 2: badgeValues("Active", 0) }],
      ["15", { 1: "Grace", 2: badgeValues("Resumed", 1) }],
    ]))

    expect(badges()).toEqual(["Active", "Resumed"])
    expect(report).toEqual({ applied: 1, deferred: [] })
  })

  test("does not merge a new row's partial into a kept row's partial with the same occurrence", () => {
    const index = mounted(table(row(14, "Ada", badge("Active", 0)) + row(15, "Grace", badge("Active", 1))))

    index.apply(rows([
      ["15", { 1: "Grace", 2: badgeValues("Active", 0) }],
      ["16", { 1: "Linus", 2: badgeValues("Paused", 1) }],
    ]))

    expect(badges()).toEqual(["Active", "Paused"])

    index.apply(rows([
      ["15", { 1: "Grace", 2: badgeValues("Cancelled", 0) }],
      ["16", { 1: "Linus", 2: badgeValues("Resumed", 1) }],
    ]))

    expect(badges()).toEqual(["Cancelled", "Resumed"])
    index.prune()

    expect(index.regionsFor(BADGE).map((region) => region.occurrence).sort()).toEqual([1, 2])
  })

  test("leaves the slot empty when the page has never rendered the partial", () => {
    const index = mounted(
      table("") +
      `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:item-->` +
      `<!--herb-item:0:--><tr><td data-herb-slot="1:child"></td><td><!--herb-slot:2--><!--/herb-slot:2--></td></tr><!--/herb-item:0--></template>`
    )

    const report = index.apply(rows([["15", { 1: "Grace", 2: badgeValues("Paused", 0) }]]))

    expect(document.querySelector("td")!.textContent).toBe("Grace")
    expect(badges()).toEqual([])
    expect(report.deferred).toEqual([{ file: BADGE, occurrence: 0, index: null, reason: "no-region" }])
  })
})

describe("a partial routed through the slot that holds it", () => {
  test("reaches a kept row whose partial the response numbers differently", () => {
    const index = mounted(table(row(14, "Ada", badge("Active", 0)) + row(15, "Grace", badge("Active", 1))))

    index.apply(rows([["15", { 1: "Grace", 2: badgeValues("Paused", 0) }]]))

    expect(badges()).toEqual(["Paused"])
  })
})

describe("a partial with a conditional of its own", () => {
  test("shows the branch the entry picks in a new row", () => {
    const index = mounted(table(row(14, "Ada", status(0))))

    index.apply(rows([
      ["14", { 1: "Ada", 2: { template: STATUS, version: "cccccccc", occurrence: 0, slots: { 0: { branch: 0, slots: {} } } } }],
      ["15", { 1: "Grace", 2: { template: STATUS, version: "cccccccc", occurrence: 1, slots: { 0: { branch: 0, slots: {} } } } }],
      ["16", { 1: "Linus", 2: { template: STATUS, version: "cccccccc", occurrence: 2, slots: { 0: { branch: 1, statics: `<!--herb-branch:0:1--><i>Paused</i>`, slots: {} } } } }],
    ]))

    expect([...document.querySelectorAll("tr")].map((tr) => tr.textContent)).toEqual(["AdaActive", "GraceActive", "LinusPaused"])
  })
})

describe("a partial inside a conditional branch of a new row", () => {
  test("builds the branch and fills the partial inside it", () => {
    const index = mounted(table(
      `<!--herb-item:0:14--><tr><td data-herb-slot="1:child">Ada</td><td><!--herb-slot:2:conditional--><!--herb-branch:2:0-->` +
      `<!--herb-slot:3-->${badge("Active", 0)}<!--/herb-slot:3--><!--/herb-slot:2--></td></tr><!--/herb-item:0-->`
    ))

    const report = index.apply(rows([
      ["14", { 1: "Ada", 2: { branch: 0, slots: { 3: badgeValues("Active", 0) } } }],
      ["15", { 1: "Grace", 2: { branch: 0, statics: `<!--herb-branch:2:0--><!--herb-slot:3--><!--/herb-slot:3-->`, slots: { 3: badgeValues("Paused", 1) } } }],
    ]))

    expect([...document.querySelectorAll("tr")].map((tr) => tr.textContent)).toEqual(["AdaActive", "GracePaused"])
    expect(report.deferred).toEqual([])
  })
})

describe("a partial holding a collection of its own", () => {
  const LIST = "app/views/admin/subscriptions/_plans.html.erb"

  function plans(keys: string[], occurrence: number): string {
    const items = keys.map((key) => `<!--herb-item:0:${key}--><li data-herb-slot="1:child">${key}</li><!--/herb-item:0-->`).join("")

    return `<!--herb-region:${LIST}:dddddddd:${occurrence}--><ul class="plans"><!--herb-slot:0:collection-->${items}<!--/herb-slot:0--></ul><!--/herb-region:${LIST}-->`
  }

  function planValues(keys: string[], occurrence: number): Payload {
    return { template: LIST, version: "dddddddd", occurrence, slots: { 0: { items: Object.fromEntries(keys.map((key) => [key, { 1: key }])), order: keys } } }
  }

  test("builds the rows of the inner collection in a new row", () => {
    const index = mounted(table(row(14, "Ada", plans(["basic"], 0))))

    const report = index.apply(rows([
      ["14", { 1: "Ada", 2: planValues(["basic"], 0) }],
      ["15", { 1: "Grace", 2: planValues(["pro", "team"], 1) }],
    ]))

    expect([...document.querySelectorAll(".plans")].map((list) => list.textContent)).toEqual(["basic", "proteam"])
    expect(report.deferred).toEqual([])
  })
})

describe("a partial holding a keyed slot", () => {
  const CARD = "app/views/admin/subscriptions/_card.html.erb"

  function card(key: string, text: string, occurrence: number): string {
    return `<!--herb-region:${CARD}:eeeeeeee:${occurrence}--><!--herb-slot:0:keyed:${key}--><p class="card" data-herb-slot="1:child">${text}</p><!--/herb-slot:0--><!--/herb-region:${CARD}-->`
  }

  function cardValues(key: string, text: string, occurrence: number): Payload {
    return { template: CARD, version: "eeeeeeee", occurrence, slots: { 0: { key, slots: { 1: text } } } }
  }

  test("fills a new row's keyed slot under the same key", () => {
    const index = mounted(table(row(14, "Ada", card("k", "Ada's card", 0))))

    const report = index.apply(rows([
      ["14", { 1: "Ada", 2: cardValues("k", "Ada's card", 0) }],
      ["15", { 1: "Grace", 2: cardValues("k", "Grace's card", 1) }],
    ]))

    expect([...document.querySelectorAll(".card")].map((card) => card.textContent)).toEqual(["Ada's card", "Grace's card"])
    expect(report.deferred).toEqual([])
  })

  test("fills a new row's keyed slot under a different key", () => {
    const index = mounted(table(row(14, "Ada", card("k", "Ada's card", 0))))

    const report = index.apply(rows([
      ["14", { 1: "Ada", 2: cardValues("k", "Ada's card", 0) }],
      ["15", { 1: "Grace", 2: cardValues("j", "Grace's card", 1) }],
    ]))

    expect([...document.querySelectorAll(".card")].map((card) => card.textContent)).toEqual(["Ada's card", "Grace's card"])
    expect(report.deferred).toEqual([])
  })
})

describe("a partial holding a keyed slot under an empty key", () => {
  const CARD = "app/views/admin/subscriptions/_card.html.erb"

  test("fills a new row's keyed slot", () => {
    const index = mounted(table(row(14, "Ada", `<!--herb-region:${CARD}:eeeeeeee:0--><!--herb-slot:0:keyed:--><p class="card" data-herb-slot="1:child">Ada's card</p><!--/herb-slot:0--><!--/herb-region:${CARD}-->`)))

    const report = index.apply(rows([
      ["14", { 1: "Ada", 2: { template: CARD, version: "eeeeeeee", occurrence: 0, slots: { 0: { key: "", slots: { 1: "Ada's card" } } } } }],
      ["15", { 1: "Grace", 2: { template: CARD, version: "eeeeeeee", occurrence: 1, slots: { 0: { key: "", slots: { 1: "Grace's card" } } } } }],
    ]))

    expect([...document.querySelectorAll(".card")].map((card) => card.textContent)).toEqual(["Ada's card", "Grace's card"])
    expect(report.deferred).toEqual([])
  })
})

describe("a partial holding a collection with slots of its own in each row", () => {
  const LIST = "app/views/admin/subscriptions/_flags.html.erb"

  function flags(rows: string, occurrence: number): string {
    return `<!--herb-region:${LIST}:ffffffff:${occurrence}--><ul class="flags"><!--herb-slot:0:collection-->${rows}<!--/herb-slot:0--></ul><!--/herb-region:${LIST}-->`
  }

  function flagValues(items: Record<string, PayloadSlots>, occurrence: number): Payload {
    return { template: LIST, version: "ffffffff", occurrence, slots: { 0: { items, order: Object.keys(items) } } }
  }

  test("shows a conditional inside an inner row", () => {
    const index = mounted(table(row(14, "Ada", flags(`<!--herb-item:0:x--><li><!--herb-slot:1:conditional--><!--herb-branch:1:0--><b>on</b><!--/herb-slot:1--></li><!--/herb-item:0-->`, 0))))

    const report = index.apply(rows([
      ["14", { 1: "Ada", 2: flagValues({ x: { 1: { branch: 0, slots: {} } } }, 0) }],
      ["15", { 1: "Grace", 2: flagValues({ y: { 1: { branch: 0, slots: {} } } }, 1) }],
    ]))

    expect([...document.querySelectorAll(".flags")].map((list) => list.textContent)).toEqual(["on", "on"])
    expect(report.deferred).toEqual([])
  })

  test("fills a keyed slot inside an inner row under the same key", () => {
    const index = mounted(table(row(14, "Ada", flags(`<!--herb-item:0:x--><li><!--herb-slot:1:keyed:k--><span data-herb-slot="2:child">x</span><!--/herb-slot:1--></li><!--/herb-item:0-->`, 0))))

    const report = index.apply(rows([
      ["14", { 1: "Ada", 2: flagValues({ x: { 1: { key: "k", slots: { 2: "x" } } } }, 0) }],
      ["15", { 1: "Grace", 2: flagValues({ y: { 1: { key: "k", slots: { 2: "y" } } } }, 1) }],
    ]))

    expect([...document.querySelectorAll(".flags")].map((list) => list.textContent)).toEqual(["x", "y"])
    expect(report.deferred).toEqual([])
  })
})

describe("a partial held by a permanent element", () => {
  test("is not rebuilt over markup the page put there", () => {
    const index = mounted(
      `<!--herb-region:${FILE}:aaaaaaaa:0--><div id="editor" data-herb-permanent><!--herb-slot:0-->typed<!--/herb-slot:0--></div>` +
      `<!--herb-slot:1-->${badge("Active", 0)}<!--/herb-slot:1--><!--/herb-region:${FILE}-->`
    )

    index.apply({ template: FILE, version: "aaaaaaaa", occurrence: 0, slots: { 0: badgeValues("Paused", 1) } })

    expect(document.querySelector("#editor")!.textContent).toBe("typed")
    expect(badges()).toEqual(["Active"])
  })
})

describe("a partial that left the page showing a provisional branch", () => {
  test("comes back with the evaluated branch another row was showing", () => {
    const provisional = `<!--herb-region:${STATUS}:cccccccc:0--><!--herb-slot:0:conditional--><!--herb-branch:0:0:provisional--><b></b><!--/herb-slot:0--><!--/herb-region:${STATUS}-->`
    const index = mounted(table(row(14, "Ada", provisional) + row(15, "Grace", status(1))))

    index.apply(rows([]))
    index.apply(rows([["16", { 1: "Linus", 2: { template: STATUS, version: "cccccccc", occurrence: 0, slots: { 0: { branch: 0, slots: {} } } } }]]))

    expect([...document.querySelectorAll("tr")].map((tr) => tr.textContent)).toEqual(["LinusActive"])
  })
})

describe("a partial that left the page with the branch holding it", () => {
  function branchRow(id: number, name: string, partial: string): string {
    return `<!--herb-item:0:${id}--><tr><td data-herb-slot="1:child">${name}</td><td><!--herb-slot:2:conditional--><!--herb-branch:2:0--><!--herb-slot:3-->${partial}<!--/herb-slot:3--><!--/herb-slot:2--></td></tr><!--/herb-item:0-->`
  }

  test("is built in a new row after the conditional hid it", () => {
    const index = mounted(table(branchRow(14, "Ada", badge("Active", 0))))

    index.apply(rows([["14", { 1: "Ada", 2: { branch: null } }]]))

    expect(badges()).toEqual([])

    const report = index.apply(rows([
      ["14", { 1: "Ada", 2: { branch: null } }],
      ["15", { 1: "Grace", 2: { branch: 0, slots: { 3: badgeValues("Paused", 0) } } }],
    ]))

    expect([...document.querySelectorAll("tr")].map((tr) => tr.textContent)).toEqual(["Ada", "GracePaused"])
    expect(report.deferred).toEqual([])
  })
})

describe("a partial rendered inside a block", () => {
  function editForm(id: number, slot: number, partial: string): string {
    return `<!--herb-slot:${slot}:block--><form action="/admin/subscriptions/${id}"><p data-herb-slot="${slot + 1}:child">${partial}</p></form><!--/herb-slot:${slot}-->`
  }

  function editFormValue(id: number, slot: number): string {
    return `<form action="/admin/subscriptions/${id}"><p><!--herb-slot:${slot + 1}--><!--/herb-slot:${slot + 1}--></p></form>`
  }

  function forms(): string[] {
    return [...document.querySelectorAll("form")].map((form) => `${form.getAttribute("action")} ${form.textContent}`)
  }

  test("fills the partial of a new row that holds the block", () => {
    const blockRow = `<!--herb-item:0:14--><tr><td>${editForm(14, 1, badge("Active", 0))}</td></tr><!--/herb-item:0-->`
    const index = mounted(table(blockRow))

    const values = (paused: string) => rows([
      ["14", { 1: editFormValue(14, 1), 2: badgeValues("Active", 0) }],
      ["15", { 1: editFormValue(15, 1), 2: badgeValues(paused, 1) }],
    ])

    index.apply(values("Paused"))

    expect(forms()).toEqual(["/admin/subscriptions/14 Active", "/admin/subscriptions/15 Paused"])

    index.apply(values("Resumed"))

    expect(forms()).toEqual(["/admin/subscriptions/14 Active", "/admin/subscriptions/15 Resumed"])
  })

  test("fills the partial when a partial of the new row holds the block", () => {
    const EDIT = "app/views/admin/subscriptions/_edit.html.erb"
    const edit = `<!--herb-region:${EDIT}:abababab:0-->${editForm(14, 0, badge("Active", 0))}<!--/herb-region:${EDIT}-->`
    const index = mounted(table(row(14, "Ada", edit)))

    const editValues = (id: number, text: string, occurrence: number): Payload => {
      return { template: EDIT, version: "abababab", occurrence, slots: { 0: editFormValue(id, 0), 1: badgeValues(text, occurrence) } }
    }

    const report = index.apply(rows([
      ["14", { 1: "Ada", 2: editValues(14, "Active", 0) }],
      ["15", { 1: "Grace", 2: editValues(15, "Paused", 1) }],
    ]))

    expect(forms()).toEqual(["/admin/subscriptions/14 Active", "/admin/subscriptions/15 Paused"])
    expect(report.deferred).toEqual([{ file: EDIT, occurrence: 0, index: 0, reason: "block" }])
  })
})
