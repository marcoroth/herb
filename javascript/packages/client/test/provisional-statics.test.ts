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

describe("a provisional fallback holding a slot", () => {
  const LIVE =
    `<!--herb-region:${FILE}:${VERSION}:0--><div><!--herb-slot:2:conditional--><!--herb-branch:2:0--><p id="card">located</p><!--/herb-slot:2--></div><!--/herb-region:${FILE}-->` +
    `<template data-herb-region="${FILE}:${VERSION}"><!--herb-branch:2:0--><p id="card">located</p><!--herb-branch:2:1:provisional--><p id="card">Looking up <!--herb-slot:3--><!--/herb-slot:3--></p></template>`

  test("leaves its empty values behind once an evaluated fallback replaces it", () => {
    document.body.innerHTML = LIVE

    const slots = new Slots()

    slots.scan(document.body)
    slots.switchBranch(slots.slot(FILE, 2)!, 1)

    expect(document.getElementById("card")!.textContent).toBe("Looking up ")

    slots.switchBranch(slots.slot(FILE, 2)!, 0)
    document.body.append(...page(`<!--herb-branch:2:1--><p id="card">Looking up <!--herb-slot:3-->Basel<!--/herb-slot:3--></p>`).childNodes)
    slots.scan(document.body)
    slots.switchBranch(slots.slot(FILE, 2)!, 1)

    expect(document.getElementById("card")!.textContent).toBe("Looking up Basel")
  })

  test("keeps a value supplied to it while no evaluated fallback has arrived", () => {
    document.body.innerHTML = LIVE

    const slots = new Slots()

    slots.scan(document.body)
    slots.switchBranch(slots.slot(FILE, 2)!, 1, { 3: "Zurich" })
    slots.switchBranch(slots.slot(FILE, 2)!, 0)
    slots.switchBranch(slots.slot(FILE, 2)!, 1)

    expect(document.getElementById("card")!.textContent).toBe("Looking up Zurich")
  })
})

describe("a provisional fallback inside another branch", () => {
  const PARTIAL = "app/views/_card.html.erb"
  const FRAGMENT = `<!--herb-slot:2:conditional--><!--herb-branch:2:0--><p id="card">located</p><!--/herb-slot:2-->`

  function live(inner: string, statics: string): string {
    return (
      `<!--herb-region:${FILE}:${VERSION}:0--><div><!--herb-slot:1:conditional--><!--herb-branch:1:0--><section>${inner}</section><!--/herb-slot:1--></div><!--/herb-region:${FILE}-->` +
      statics
    )
  }

  function parked(file: string, markup: string, version = VERSION): string {
    return `<template data-herb-region="${file}:${version}">${markup}</template>`
  }

  function restored(file: string, inner: string, arriving: string | null, version = VERSION): string {
    document.body.innerHTML = live(inner, parked(file, `<!--herb-branch:2:0--><p id="card">located</p>${PROVISIONAL}`))

    const slots = new Slots()

    slots.scan(document.body)
    slots.switchBranch(slots.slot(file, 2)!, 1)
    slots.switchBranch(slots.slot(FILE, 1)!, null)

    expect(document.getElementById("card")).toBeNull()

    if (arriving) {
      document.body.insertAdjacentHTML("beforeend", parked(file, arriving, version))
      slots.scan(document.body)
    }

    slots.switchBranch(slots.slot(FILE, 1)!, 0)

    expect(slots.slot(file, 2)!.branch).toBe(1)
    expect(slots.slot(file, 2)!.provisional).toBe(arriving === null || version !== VERSION)

    return document.getElementById("card")!.textContent!
  }

  test("comes back evaluated when the outer branch is restored", () => {
    expect(restored(FILE, FRAGMENT, EVALUATED)).toBe("Looking up private report")
  })

  test("comes back evaluated when it belongs to a partial inside the outer branch", () => {
    const partial = `<!--herb-region:${PARTIAL}:${VERSION}:0-->${FRAGMENT}<!--/herb-region:${PARTIAL}-->`

    expect(restored(PARTIAL, partial, EVALUATED)).toBe("Looking up private report")
  })

  test("ignores an evaluated fallback from another version of its partial", () => {
    const partial = `<!--herb-region:${PARTIAL}:${VERSION}:0-->${FRAGMENT}<!--/herb-region:${PARTIAL}-->`

    expect(restored(PARTIAL, partial, EVALUATED, "d91f8183")).toBe("Looking up ")
  })

  test("comes back provisional when no evaluated fallback arrived", () => {
    expect(restored(FILE, FRAGMENT, null)).toBe("Looking up ")
  })
})

describe("a provisional fallback holding an attribute slot", () => {
  const LIVE =
    `<!--herb-region:${FILE}:${VERSION}:0--><div><!--herb-slot:2:conditional--><!--herb-branch:2:0--><p id="card">located</p><!--/herb-slot:2--></div><!--/herb-region:${FILE}-->` +
    `<template data-herb-region="${FILE}:${VERSION}"><!--herb-branch:2:0--><p id="card">located</p><!--herb-branch:2:1:provisional--><p id="card" title="" data-herb-slot="3:attribute:title">Looking up</p></template>`

  function start(): Slots {
    document.body.innerHTML = LIVE

    const slots = new Slots()

    slots.scan(document.body)

    return slots
  }

  test("keeps a value supplied to it while no evaluated fallback has arrived", () => {
    const slots = start()

    slots.switchBranch(slots.slot(FILE, 2)!, 1, { 3: "Zurich" })
    slots.switchBranch(slots.slot(FILE, 2)!, 0)
    slots.switchBranch(slots.slot(FILE, 2)!, 1)

    expect(document.getElementById("card")!.outerHTML).toBe(`<p id="card" title="Zurich" data-herb-slot="3:attribute:title">Looking up</p>`)
  })

  test("carries a value supplied to it into an evaluated fallback", () => {
    const slots = start()

    slots.switchBranch(slots.slot(FILE, 2)!, 1, { 3: "Zurich" })
    slots.switchBranch(slots.slot(FILE, 2)!, 0)
    document.body.append(...page(`<!--herb-branch:2:1--><p id="card" title="Basel" data-herb-slot="3:attribute:title">Looking up private report</p>`).childNodes)
    slots.scan(document.body)
    slots.switchBranch(slots.slot(FILE, 2)!, 1)

    expect(document.getElementById("card")!.outerHTML).toBe(`<p id="card" title="Zurich" data-herb-slot="3:attribute:title">Looking up private report</p>`)
  })
})

describe("a provisional fallback the page showed before another version of its template arrived", () => {
  test("comes back as it was shown", () => {
    document.body.innerHTML =
      `<!--herb-region:${FILE}:${VERSION}:0--><div><!--herb-slot:2:conditional--><!--herb-branch:2:0--><p id="card">located</p><!--/herb-slot:2--></div><!--/herb-region:${FILE}-->` +
      `<template data-herb-region="${FILE}:${VERSION}"><!--herb-branch:2:0--><p id="card">located</p>${PROVISIONAL}</template>`

    const slots = new Slots()

    slots.scan(document.body)
    slots.switchBranch(slots.slot(FILE, 2)!, 1)
    slots.switchBranch(slots.slot(FILE, 2)!, null)
    document.body.insertAdjacentHTML("beforeend", `<template data-herb-region="${FILE}:d91f8183"><!--herb-branch:2:1--><p id="card">Looking up a newer report</p></template>`)
    slots.scan(document.body)
    slots.switchBranch(slots.slot(FILE, 2)!, 1)

    expect(document.getElementById("card")!.outerHTML).toBe(`<p id="card" class="pulse">Looking up </p>`)
  })
})

describe("a provisional fallback inside another branch, holding a slot", () => {
  const PARTIAL = "app/views/_card.html.erb"
  const FRAGMENT = `<!--herb-slot:2:conditional--><!--herb-branch:2:0--><p id="card">located</p><!--/herb-slot:2-->`

  function restored(file: string, inner: string, arriving: (slots: Slots) => void): string {
    document.body.innerHTML =
      `<!--herb-region:${FILE}:${VERSION}:0--><div><!--herb-slot:1:conditional--><!--herb-branch:1:0--><section>${inner}</section><!--/herb-slot:1--></div><!--/herb-region:${FILE}-->` +
      `<template data-herb-region="${file}:${VERSION}"><!--herb-branch:2:0--><p id="card">located</p><!--herb-branch:2:1:provisional--><p id="card">Looking up <!--herb-slot:3--><!--/herb-slot:3--></p></template>`

    const slots = new Slots()

    slots.scan(document.body)
    slots.switchBranch(slots.slot(file, 2)!, 1, { 3: "Zurich" })
    slots.switchBranch(slots.slot(FILE, 1)!, null)
    arriving(slots)
    slots.switchBranch(slots.slot(FILE, 1)!, 0)

    expect(slots.slot(file, 2)!.branch).toBe(1)

    return document.getElementById("card")!.textContent!
  }

  function adopted(file: string): (slots: Slots) => void {
    return (slots) => {
      document.body.insertAdjacentHTML("beforeend", `<template data-herb-region="${file}:${VERSION}"><!--herb-branch:2:1--><p id="card">Looking up <!--herb-slot:3-->Basel<!--/herb-slot:3--></p></template>`)
      slots.scan(document.body)
    }
  }

  test("keeps the value supplied to it when an evaluated fallback replaces it", () => {
    expect(restored(FILE, FRAGMENT, adopted(FILE))).toBe("Looking up Zurich")
  })

  test("keeps the value supplied to it when it belongs to a partial inside the outer branch", () => {
    const partial = `<!--herb-region:${PARTIAL}:${VERSION}:0-->${FRAGMENT}<!--/herb-region:${PARTIAL}-->`

    expect(restored(PARTIAL, partial, adopted(PARTIAL))).toBe("Looking up Zurich")
  })

  test("keeps its branch when payload statics without a branch marker replace it", () => {
    const statics = (slots: Slots) => {
      slots.holdStatics({ file: FILE, version: VERSION }, { "2:1": `<p id="card">Looking up <!--herb-slot:3-->Basel<!--/herb-slot:3--></p>` })
    }

    expect(restored(FILE, FRAGMENT, statics)).toBe("Looking up Zurich")
  })
})

describe("a provisional fallback holding an interpolated textarea", () => {
  const MANIFEST = { file: FILE, identifier: FILE, version: VERSION, names: {}, parts: { 3: ["", "11"] }, states: null }

  const LIVE =
    `<!--herb-region:${FILE}:${VERSION}:0--><div><!--herb-slot:2:conditional--><!--herb-branch:2:0--><p id="card">located</p><!--/herb-slot:2--></div><!--/herb-region:${FILE}-->` +
    `<template data-herb-region="${FILE}:${VERSION}"><!--herb-branch:2:0--><p id="card">located</p><!--herb-branch:2:1:provisional--><textarea id="card" data-herb-slot="3:raw_text_interpolation">11</textarea></template>` +
    `<template data-herb-manifests>${JSON.stringify({ [`${FILE}:${VERSION}`]: MANIFEST })}</template>`

  function restored(supplied: boolean): string {
    document.body.innerHTML = LIVE

    const slots = new Slots()

    slots.scan(document.body)
    slots.switchBranch(slots.slot(FILE, 2)!, 1, supplied ? { 3: ["Zurich"] } : {})
    slots.switchBranch(slots.slot(FILE, 2)!, 0)
    document.body.append(...page(`<!--herb-branch:2:1--><textarea id="card" data-herb-slot="3:raw_text_interpolation">Basel11</textarea>`).childNodes)
    slots.scan(document.body)
    slots.switchBranch(slots.slot(FILE, 2)!, 1)

    return document.getElementById("card")!.textContent!
  }

  test("carries the content supplied to it into an evaluated fallback", () => {
    expect(restored(true)).toBe("Zurich11")
  })

  test("leaves its empty content behind once an evaluated fallback replaces it", () => {
    expect(restored(false)).toBe("Basel11")
  })
})

describe("a provisional fallback switched back to with explicit values after an evaluated fallback arrived", () => {
  function switchedBack(fallback: string, evaluated: string, values: Record<number, string | null>): HTMLElement {
    document.body.innerHTML =
      `<!--herb-region:${FILE}:${VERSION}:0--><div><!--herb-slot:2:conditional--><!--herb-branch:2:0--><p id="card">located</p><!--/herb-slot:2--></div><!--/herb-region:${FILE}-->` +
      `<template data-herb-region="${FILE}:${VERSION}"><!--herb-branch:2:0--><p id="card">located</p><!--herb-branch:2:1:provisional-->${fallback}</template>`

    const slots = new Slots()

    slots.scan(document.body)
    slots.switchBranch(slots.slot(FILE, 2)!, 1, { 3: "Zurich" })
    slots.switchBranch(slots.slot(FILE, 2)!, 0)
    document.body.append(...page(`<!--herb-branch:2:1-->${evaluated}`).childNodes)
    slots.scan(document.body)

    expect(slots.switchBranch(slots.slot(FILE, 2)!, 1, values)).toBe(true)

    return document.getElementById("card")!
  }

  test("shows an empty value supplied for a slot", () => {
    const card = switchedBack(
      `<p id="card">Looking up <!--herb-slot:3--><!--/herb-slot:3--></p>`,
      `<p id="card">Looking up <!--herb-slot:3-->Basel<!--/herb-slot:3--></p>`,
      { 3: "" },
    )

    expect(card.textContent).toBe("Looking up ")
  })

  test("removes an attribute supplied as null", () => {
    const card = switchedBack(
      `<p id="card" title="" data-herb-slot="3:attribute:title">Looking up</p>`,
      `<p id="card" title="Basel" data-herb-slot="3:attribute:title">Looking up</p>`,
      { 3: null },
    )

    expect(card.outerHTML).toBe(`<p id="card" data-herb-slot="3:attribute:title">Looking up</p>`)
  })
})

describe("a provisional fallback replaced after a newer version of its template's manifest arrived", () => {
  const NEWER = "d91f8183"

  function manifest(version: string, parts: string[]) {
    return { file: FILE, identifier: FILE, version, names: {}, parts: { 3: parts }, states: null }
  }

  test("tells supplied values apart with the manifest of its own version", () => {
    document.body.innerHTML =
      `<!--herb-region:${FILE}:${VERSION}:0--><div><!--herb-slot:2:conditional--><!--herb-branch:2:0--><p id="card">located</p><!--/herb-slot:2--></div><!--/herb-region:${FILE}-->` +
      `<template data-herb-region="${FILE}:${VERSION}"><!--herb-branch:2:0--><p id="card">located</p><!--herb-branch:2:1:provisional--><p id="card" class="card " data-herb-slot="3:attribute_interpolation:class">Looking up</p></template>` +
      `<template data-herb-manifests>${JSON.stringify({ [`${FILE}:${VERSION}`]: manifest(VERSION, ["card ", ""]) })}</template>`

    const slots = new Slots()

    slots.scan(document.body)
    slots.switchBranch(slots.slot(FILE, 2)!, 1)
    slots.switchBranch(slots.slot(FILE, 2)!, 0)
    slots.adoptManifests({ [`${FILE}:${NEWER}`]: manifest(NEWER, ["tile ", ""]) })
    document.body.append(...page(`<!--herb-branch:2:1--><p id="card" class="card warm" data-herb-slot="3:attribute_interpolation:class">Looking up</p>`).childNodes)
    slots.scan(document.body)
    slots.switchBranch(slots.slot(FILE, 2)!, 1)

    expect(document.getElementById("card")!.outerHTML).toBe(`<p id="card" class="card warm" data-herb-slot="3:attribute_interpolation:class">Looking up</p>`)
  })
})

describe("a provisional fallback with an entity in the static part of an interpolated attribute", () => {
  test("leaves its blank value behind when its manifest arrived as JSON", () => {
    document.body.innerHTML =
      `<!--herb-region:${FILE}:${VERSION}:0--><div><!--herb-slot:2:conditional--><!--herb-branch:2:0--><p id="card">located</p><!--/herb-slot:2--></div><!--/herb-region:${FILE}-->` +
      `<template data-herb-region="${FILE}:${VERSION}"><!--herb-branch:2:0--><p id="card">located</p><!--herb-branch:2:1:provisional--><p id="card" title="&amp; " data-herb-slot="3:attribute_interpolation:title">Looking up</p></template>`

    const slots = new Slots()

    slots.adoptManifests({ [`${FILE}:${VERSION}`]: { file: FILE, identifier: FILE, version: VERSION, names: {}, parts: { 3: ["&amp; ", ""] }, states: null } })
    slots.scan(document.body)
    slots.switchBranch(slots.slot(FILE, 2)!, 1)
    slots.switchBranch(slots.slot(FILE, 2)!, 0)
    document.body.append(...page(`<!--herb-branch:2:1--><p id="card" title="&amp; Artist" data-herb-slot="3:attribute_interpolation:title">Looking up</p>`).childNodes)
    slots.scan(document.body)
    slots.switchBranch(slots.slot(FILE, 2)!, 1)

    expect(document.getElementById("card")!.getAttribute("title")).toBe("& Artist")
  })
})

describe("a provisional fallback holding a partial with slots of the same index", () => {
  const PARTIAL = "app/views/_tag.html.erb"

  function tag(inner: string, occurrence = ".fallback.27fa2a.0"): string {
    return `<!--herb-region:${PARTIAL}:${VERSION}:${occurrence}-->${inner}<!--/herb-region:${PARTIAL}-->`
  }

  function replaced(fallback: string, evaluated: string, supplied: Record<number, string>, values: Record<number, string> = {}): string {
    document.body.innerHTML =
      `<!--herb-region:${FILE}:${VERSION}:0--><div><!--herb-slot:2:conditional--><!--herb-branch:2:0--><i id="idle">idle</i><!--/herb-slot:2--></div><!--/herb-region:${FILE}-->` +
      `<template data-herb-region="${FILE}:${VERSION}"><!--herb-branch:2:0--><i id="idle">idle</i><!--herb-branch:2:1:provisional-->${fallback}</template>`

    const slots = new Slots()

    slots.scan(document.body)
    slots.switchBranch(slots.slot(FILE, 2)!, 1, supplied)
    slots.switchBranch(slots.slot(FILE, 2)!, 0)
    document.body.append(...page(`<!--herb-branch:2:1-->${evaluated}`).childNodes)
    slots.scan(document.body)
    slots.switchBranch(slots.slot(FILE, 2)!, 1, values)

    return document.getElementById("card")!.outerHTML
  }

  test("carries a supplied attribute value to its own slot only", () => {
    const partial = (title: string, occurrence?: string) => tag(`<b id="tag" title="${title}" data-herb-slot="3:attribute:title">tag</b>`, occurrence)

    expect(
      replaced(
        `<p id="card" title="" data-herb-slot="3:attribute:title">Looking up ${partial("")}</p>`,
        `<p id="card" title="Basel" data-herb-slot="3:attribute:title">Looking up ${partial("partial")}</p>`,
        { 3: "Zurich" },
      ),
    ).toBe(`<p id="card" title="Zurich" data-herb-slot="3:attribute:title">Looking up ${partial("partial", ".fallback.27fa2a.0-2")}</p>`)
  })

  test("carries a supplied value to its own slot only", () => {
    const partial = (value: string, occurrence?: string) => tag(`<b id="tag"><!--herb-slot:3-->${value}<!--/herb-slot:3--></b>`, occurrence)

    expect(
      replaced(
        `<p id="card">Looking up <!--herb-slot:3--><!--/herb-slot:3--> ${partial("new")}</p>`,
        `<p id="card">Looking up <!--herb-slot:3-->Basel<!--/herb-slot:3--> ${partial("old")}</p>`,
        { 3: "Zurich" },
      ),
    ).toBe(`<p id="card">Looking up <!--herb-slot:3-->Zurich<!--/herb-slot:3--> ${partial("old", ".fallback.27fa2a.0-2")}</p>`)
  })

  test("fills the values passed to the switch into its own slots only", () => {
    const partial = (value: string, occurrence?: string) => tag(`<b id="tag"><!--herb-slot:3-->${value}<!--/herb-slot:3--></b>`, occurrence)

    expect(
      replaced(
        `<p id="card">Looking up <!--herb-slot:3--><!--/herb-slot:3--> ${partial("new")}</p>`,
        `<p id="card">Looking up <!--herb-slot:3-->Basel<!--/herb-slot:3--> ${partial("old")}</p>`,
        { 3: "Zurich" },
        { 3: "" },
      ),
    ).toBe(`<p id="card">Looking up <!--herb-slot:3--><!--/herb-slot:3--> ${partial("old", ".fallback.27fa2a.0-2")}</p>`)
  })
})

describe("a provisional fallback holding a partial at its top level", () => {
  const PARTIAL = "app/views/_tag.html.erb"
  const tag = (occurrence: string) => `<!--herb-region:${PARTIAL}:${VERSION}:${occurrence}--><!--herb-slot:2:conditional--><!--herb-branch:2:0--><b>tag</b><!--/herb-slot:2--><!--/herb-region:${PARTIAL}--><span>tail</span>`

  test("is replaced up to its own end", () => {
    document.body.innerHTML =
      `<!--herb-region:${FILE}:${VERSION}:0--><div><!--herb-slot:2:conditional--><!--herb-branch:2:0--><i>idle</i><!--/herb-slot:2--></div><!--/herb-region:${FILE}-->` +
      `<template data-herb-region="${FILE}:${VERSION}"><!--herb-branch:2:0--><i>idle</i><!--herb-branch:2:1:provisional--><p id="card"><!--herb-slot:3--><!--/herb-slot:3--></p>${tag(".fallback.27fa2a.0")}</template>`

    const slots = new Slots()

    slots.scan(document.body)
    slots.switchBranch(slots.slot(FILE, 2)!, 1, { 3: "Zurich" })
    slots.switchBranch(slots.slot(FILE, 2)!, 0)
    document.body.append(...page(`<!--herb-branch:2:1--><p id="card"><!--herb-slot:3-->Basel<!--/herb-slot:3--></p>${tag(".fallback.27fa2a.0")}`).childNodes)
    slots.scan(document.body)
    slots.switchBranch(slots.slot(FILE, 2)!, 1)

    expect(document.querySelector("div")!.innerHTML).toBe(
      `<!--herb-slot:2:conditional--><!--herb-branch:2:1--><p id="card"><!--herb-slot:3-->Zurich<!--/herb-slot:3--></p>${tag(".fallback.27fa2a.0-2")}<!--/herb-slot:2-->`,
    )
  })
})

describe("a provisional fallback in a nested rendering of the same template", () => {
  test("keeps its own values when the outer branch is restored with values of its own", () => {
    const inner = `<!--herb-region:${FILE}:${VERSION}:1--><!--herb-slot:2:conditional--><!--herb-branch:2:0--><i>idle</i><!--/herb-slot:2--><!--/herb-region:${FILE}-->`

    document.body.innerHTML =
      `<!--herb-region:${FILE}:${VERSION}:0--><div><!--herb-slot:1:conditional--><!--herb-branch:1:0--><section>${inner}</section><!--/herb-slot:1--></div><!--/herb-region:${FILE}-->` +
      `<template data-herb-region="${FILE}:${VERSION}"><!--herb-branch:2:0--><i>idle</i><!--herb-branch:2:1:provisional--><p id="card">Looking up <!--herb-slot:3--><!--/herb-slot:3--></p></template>`

    const slots = new Slots()

    slots.scan(document.body)

    const nested = [...slots.regions()].find((region) => region.occurrence === 1)!.slots.get(2)!

    slots.switchBranch(nested, 1, { 3: "Zurich" })
    slots.switchBranch(slots.slot(FILE, 1)!, null)
    document.body.append(...page(`<!--herb-branch:2:1--><p id="card">Looking up <!--herb-slot:3-->Basel<!--/herb-slot:3--></p>`).childNodes)
    slots.scan(document.body)
    slots.switchBranch(slots.slot(FILE, 1)!, 0, { 3: "outer" })

    expect(document.getElementById("card")!.textContent).toBe("Looking up Zurich")
  })
})

describe("a provisional fallback with an escaped entity in the static part of an interpolated attribute", () => {
  test("leaves its blank value behind when its manifest is inline", () => {
    const manifest = { file: FILE, identifier: FILE, version: VERSION, names: {}, parts: { 3: ["&amp;amp; ", ""] }, states: null }

    document.body.innerHTML =
      `<!--herb-region:${FILE}:${VERSION}:0--><div><!--herb-slot:2:conditional--><!--herb-branch:2:0--><p id="card">located</p><!--/herb-slot:2--></div><!--/herb-region:${FILE}-->` +
      `<template data-herb-region="${FILE}:${VERSION}"><!--herb-branch:2:0--><p id="card">located</p><!--herb-branch:2:1:provisional--><p id="card" title="&amp;amp; " data-herb-slot="3:attribute_interpolation:title">Looking up</p></template>` +
      `<template data-herb-manifests>${JSON.stringify({ [`${FILE}:${VERSION}`]: manifest })}</template>`

    const slots = new Slots()

    slots.scan(document.body)
    slots.switchBranch(slots.slot(FILE, 2)!, 1)
    slots.switchBranch(slots.slot(FILE, 2)!, 0)
    document.body.append(...page(`<!--herb-branch:2:1--><p id="card" title="&amp;amp; Artist" data-herb-slot="3:attribute_interpolation:title">Looking up</p>`).childNodes)
    slots.scan(document.body)
    slots.switchBranch(slots.slot(FILE, 2)!, 1)

    expect(document.getElementById("card")!.getAttribute("title")).toBe("&amp; Artist")
  })
})

describe("a parked branch rendering a partial at its top level", () => {
  test("keeps the partial's own branch markers inside it", () => {
    const statics = new Statics()
    const partial = `<!--herb-region:app/views/_tag.html.erb:${VERSION}:0--><!--herb-slot:2:conditional--><!--herb-branch:2:0--><b>tag</b><!--/herb-slot:2--><!--/herb-region:app/views/_tag.html.erb-->`

    statics.adopt(page(`<!--herb-branch:2:0--><i>idle</i><!--herb-branch:2:1--><p id="card">card</p>${partial}<span>tail</span>`))

    const holder = document.createElement("div")

    holder.append(statics.parked(FILE, "2:1")!.cloneNode(true))

    expect(holder.innerHTML).toBe(`<!--herb-branch:2:1--><p id="card">card</p>${partial}<span>tail</span>`)
  })
})

describe("a provisional fallback holding a textarea", () => {
  const LIVE =
    `<!--herb-region:${FILE}:${VERSION}:0--><div><!--herb-slot:2:conditional--><!--herb-branch:2:0--><p id="card">located</p><!--/herb-slot:2--></div><!--/herb-region:${FILE}-->` +
    `<template data-herb-region="${FILE}:${VERSION}"><!--herb-branch:2:0--><p id="card">located</p><!--herb-branch:2:1:provisional--><textarea id="card" data-herb-slot="3:raw_text"></textarea></template>`

  test("gets the value passed to the switch when an evaluated fallback replaces it", () => {
    document.body.innerHTML = LIVE

    const slots = new Slots()

    slots.scan(document.body)
    slots.switchBranch(slots.slot(FILE, 2)!, 1)
    slots.switchBranch(slots.slot(FILE, 2)!, 0)
    document.body.append(...page(`<!--herb-branch:2:1--><textarea id="card" data-herb-slot="3:raw_text">Basel</textarea>`).childNodes)
    slots.scan(document.body)
    slots.switchBranch(slots.slot(FILE, 2)!, 1, { 3: "Zurich" })

    expect(document.getElementById("card")!.textContent).toBe("Zurich")
  })

  test("is blanked when it is captured and parked for other occurrences", () => {
    document.body.innerHTML =
      `<!--herb-region:${FILE}:${VERSION}:0--><div><!--herb-slot:2:conditional--><!--herb-branch:2:1--><textarea id="card" data-herb-slot="3:raw_text">Basel</textarea><!--/herb-slot:2--></div><!--/herb-region:${FILE}-->`

    const slots = new Slots()

    slots.scan(document.body)
    slots.switchBranch(slots.slot(FILE, 2)!, 0)

    const holder = document.createElement("div")

    holder.append(slots.parked(FILE, "2:1")!.cloneNode(true))

    expect(holder.innerHTML).toBe(`<!--herb-branch:2:1--><textarea id="card" data-herb-slot="3:raw_text"></textarea>`)
  })
})

describe("a captured branch holding an interpolated textarea", () => {
  test("is parked with only the static text of its parts", () => {
    const manifest = { file: FILE, identifier: FILE, version: VERSION, names: {}, parts: { 3: ["Hi ", ""] }, states: null }

    document.body.innerHTML =
      `<!--herb-region:${FILE}:${VERSION}:0--><div><!--herb-slot:2:conditional--><!--herb-branch:2:1--><textarea id="card" data-herb-slot="3:raw_text_interpolation">Hi Zurich</textarea><!--/herb-slot:2--></div><!--/herb-region:${FILE}-->` +
      `<template data-herb-manifests>${JSON.stringify({ [`${FILE}:${VERSION}`]: manifest })}</template>`

    const slots = new Slots()

    slots.scan(document.body)
    slots.switchBranch(slots.slot(FILE, 2)!, 0)

    const holder = document.createElement("div")

    holder.append(slots.parked(FILE, "2:1")!.cloneNode(true))

    expect(holder.innerHTML).toBe(`<!--herb-branch:2:1--><textarea id="card" data-herb-slot="3:raw_text_interpolation">Hi </textarea>`)
  })
  test("is parked with the static text of its own region's parts inside a nested partial", () => {
    const partial = "app/views/_note.html.erb"
    const manifests = {
      [`${FILE}:${VERSION}`]: { file: FILE, identifier: FILE, version: VERSION, names: {}, parts: { 3: ["Outer ", ""] }, states: null },
      [`${partial}:${VERSION}`]: { file: partial, identifier: partial, version: VERSION, names: {}, parts: { 3: ["Inner ", ""] }, states: null },
    }

    document.body.innerHTML =
      `<!--herb-region:${FILE}:${VERSION}:0--><div><!--herb-slot:2:conditional--><!--herb-branch:2:1-->` +
      `<!--herb-region:${partial}:${VERSION}:0--><textarea id="card" data-herb-slot="3:raw_text_interpolation">Inner Zurich</textarea><!--/herb-region:${partial}-->` +
      `<!--/herb-slot:2--></div><!--/herb-region:${FILE}-->` +
      `<template data-herb-manifests>${JSON.stringify(manifests)}</template>`

    const slots = new Slots()

    slots.scan(document.body)
    slots.switchBranch(slots.slot(FILE, 2)!, 0)

    const holder = document.createElement("div")

    holder.append(slots.parked(FILE, "2:1")!.cloneNode(true))

    expect(holder.innerHTML).toBe(
      `<!--herb-branch:2:1--><!--herb-region:${partial}:${VERSION}:0--><textarea id="card" data-herb-slot="3:raw_text_interpolation">Inner </textarea><!--/herb-region:${partial}-->`,
    )
  })
})

