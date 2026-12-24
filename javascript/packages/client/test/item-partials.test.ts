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

function statusValues(occurrence: number, version = "cccccccc"): Payload {
  return { template: STATUS, version, occurrence, slots: { 0: { branch: 0, slots: {} } } }
}

function statusAt(version: string, branch: number, text: string, occurrence: number): string {
  return `<!--herb-region:${STATUS}:${version}:${occurrence}--><!--herb-slot:0:conditional--><!--herb-branch:0:${branch}--><b>${text}</b><!--/herb-slot:0--><!--/herb-region:${STATUS}-->`
}

function rowTexts(): string[] {
  return [...document.querySelectorAll("tr")].map((tr) => tr.textContent!)
}

function occurrences(index: Slots, file: string): [number, number][] {
  index.prune()

  return index.regionsFor(file).map((region): [number, number] => [region.occurrence, region.ranges.length]).sort(([left], [right]) => left - right)
}

describe("a slot that shows one partial and then another", () => {
  test("builds the first partial again after the second one replaced it", () => {
    const index = mounted(table(row(14, "Ada", status(0)) + row(15, "Grace", badge("Active", 0))))

    index.apply(rows([
      ["14", { 1: "Ada", 2: badgeValues("Paused", 0) }],
      ["15", { 1: "Grace", 2: badgeValues("Active", 1) }],
    ]))

    expect(rowTexts()).toEqual(["AdaPaused", "GraceActive"])

    const report = index.apply(rows([
      ["14", { 1: "Ada", 2: statusValues(0) }],
      ["15", { 1: "Grace", 2: badgeValues("Active", 0) }],
    ]))

    expect(rowTexts()).toEqual(["AdaActive", "GraceActive"])
    expect(report.deferred).toEqual([])
  })
})

describe("two versions of a partial on one page", () => {
  const LIST = "app/views/admin/subscriptions/_plans.html.erb"

  function plans(version: string, tag: string, key: string, occurrence: number): string {
    return `<!--herb-region:${LIST}:${version}:${occurrence}--><div class="plans"><!--herb-slot:0:collection--><!--herb-item:0:${key}--><${tag}><q data-herb-slot="1:child">${key}</q></${tag}><!--/herb-item:0--><!--/herb-slot:0--></div><!--/herb-region:${LIST}-->`
  }

  test("builds a new inner row from the version the collection renders", () => {
    const index = mounted(table(row(14, "Ada", plans("eeeeeeee", "s", "old", 0))) + `<div id="current">${plans("dddddddd", "b", "basic", 1)}</div>`)

    index.apply(rows([]))
    index.apply({ template: LIST, version: "dddddddd", occurrence: 1, slots: { 0: { items: { basic: { 1: "basic" }, pro: { 1: "pro" } }, order: ["basic", "pro"] } } })

    expect([...document.querySelectorAll("#current .plans > *")].map((item) => `${item.tagName} ${item.textContent}`)).toEqual(["B basic", "B pro"])
  })

  test("keeps the branches of the version still on the page when the other one is removed", () => {
    const index = mounted(
      table(row(14, "Ada", statusAt("eeeeeeee", 0, "Old", 0))) +
      `<div id="current">${statusAt("dddddddd", 0, "Active", 1)}</div>` +
      `<template data-herb-region="${STATUS}:dddddddd"><!--herb-branch:0:1--><i>Paused</i></template>`
    )

    index.apply(rows([]))

    const current = index.regionsFor(STATUS).find((region) => region.version === "dddddddd")!

    expect(index.switchBranch(current.slots.get(0)!, 1)).toBe(true)
    expect(document.querySelector("#current")!.textContent).toBe("Paused")
  })

  test("builds a new row from the version the response names while the other one is on the page", () => {
    const index = mounted(
      table(row(14, "Ada", statusAt("dddddddd", 0, "Active", 0))) +
      `<div>${statusAt("eeeeeeee", 0, "Old", 1)}</div>` +
      `<template data-herb-region="${STATUS}:eeeeeeee"><!--herb-branch:0:1--><i>Old paused</i></template>`
    )

    const report = index.apply(rows([
      ["14", { 1: "Ada", 2: statusValues(0, "dddddddd") }],
      ["15", { 1: "Grace", 2: statusValues(1, "dddddddd") }],
    ]))

    expect(rowTexts()).toEqual(["AdaActive", "GraceActive"])
    expect(report.deferred).toEqual([])
  })
})

describe("a partial put back after another one took its occurrence", () => {
  function page(rows: string, branch: string): string {
    return `<!--herb-region:${FILE}:aaaaaaaa:0--><table><tbody><!--herb-slot:0:collection-->${rows}<!--/herb-slot:0--></tbody></table>` +
      `<p><!--herb-slot:5:conditional--><!--herb-branch:5:0-->${branch}<!--/herb-slot:5--></p><!--/herb-region:${FILE}-->`
  }

  test("stays apart from the newer row when the removal is undone", () => {
    const index = mounted(table(row(14, "Ada", badge("Active", 0)) + row(15, "Grace", badge("Active", 1))))
    const { token } = index.transaction(() => index.removeItem(index.slot(FILE, 0)!, "15"))

    index.apply(rows([
      ["14", { 1: "Ada", 2: badgeValues("Active", 0) }],
      ["16", { 1: "Linus", 2: badgeValues("Active", 1) }],
    ]))
    index.revert(token!)
    index.apply(rows([
      ["14", { 1: "Ada", 2: badgeValues("one", 0) }],
      ["15", { 1: "Grace", 2: badgeValues("two", 1) }],
      ["16", { 1: "Linus", 2: badgeValues("three", 2) }],
    ]))

    expect(rowTexts()).toEqual(["Adaone", "Gracetwo", "Linusthree"])
    expect(occurrences(index, BADGE)).toEqual([[0, 1], [1, 1], [2, 1]])
  })

  test("stays apart from the newer rows when a hidden branch is shown again", () => {
    const index = mounted(page(
      row(14, "Ada", badge("Active", 0)),
      `<!--herb-slot:6-->${badge("first", 1)}<!--/herb-slot:6--><!--herb-slot:7-->${badge("second", 2)}<!--/herb-slot:7-->`,
    ))

    index.switchBranch(index.slot(FILE, 5)!, null)
    index.apply(rows([
      ["14", { 1: "Ada", 2: badgeValues("Active", 0) }],
      ["15", { 1: "Grace", 2: badgeValues("Active", 1) }],
      ["16", { 1: "Linus", 2: badgeValues("Active", 2) }],
    ]))
    index.switchBranch(index.slot(FILE, 5)!, 0)

    expect(occurrences(index, BADGE)).toEqual([[0, 1], [1, 1], [2, 1], [3, 1], [4, 1]])

    index.apply({ template: FILE, version: "aaaaaaaa", occurrence: 0, slots: { 5: { branch: 0, slots: { 6: badgeValues("one", 3), 7: badgeValues("two", 4) } } } })

    expect(badges()).toEqual(["Active", "Active", "Active", "one", "two"])
  })

  test("keeps its occurrence when only the branch it replaces used it", () => {
    const index = mounted(
      page("", `<!--herb-slot:6-->${badge("Active", 0)}<!--/herb-slot:6-->`) +
      `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:5:1--><i><!--herb-slot:7-->${badge("Paused", 0)}<!--/herb-slot:7--></i></template>`
    )

    index.switchBranch(index.slot(FILE, 5)!, 1)

    expect(badges()).toEqual(["Paused"])
    expect(occurrences(index, BADGE)).toEqual([[0, 1]])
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
