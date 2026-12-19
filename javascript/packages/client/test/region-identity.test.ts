import { describe, test, expect, beforeEach, afterEach, vi } from "vitest"

import { Runtime } from "../src/runtime"
import { Slots } from "../src/slots/slots"
import { parseMarker, regionOpenMarker } from "../src/markup/markers"

import type { Occurrence, Payload } from "../src/types"

type Steering = Record<string, Record<string, unknown>>

const PARTIAL = "app/views/posts/_reaction.html.erb"
const CARD = "app/views/posts/_card.html.erb"

const CARD_STATES = {
  version: "bbbbbbbb",
  declarations: [{ name: "open", kind: "boolean", default: "false", value: false, scope: "region" }],
  reads: {},
  conditionals: { 0: { arms: [{ branch: 0, condition: ["open", null] }], else: null } },
  presence: {},
  computed: {},
}

const chip = (count: string, occurrence: Occurrence) =>
  `<!--herb-region:${PARTIAL}:aaaaaaaa:${occurrence}--><button><!--herb-slot:0-->${count}<!--/herb-slot:0--></button><!--/herb-region:${PARTIAL}-->`

const card = (id: string) =>
  `<!--herb-region:${CARD}:bbbbbbbb:${id}.0-->` +
  `<article id="${id}"><button>Open</button><!--herb-slot:0:conditional--><!--/herb-slot:0--></article>` +
  `<!--/herb-region:${CARD}-->`

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
const settled = () => new Promise((resolve) => setTimeout(resolve, 30))

function streamed(html: string): void {
  const template = document.createElement("template")
  template.innerHTML = html
  document.querySelector("#posts")!.append(template.content)
}

describe("region identity across a Turbo Stream render", () => {
  let index: Slots
  let runtime: Runtime | null = null

  beforeEach(() => {
    document.body.innerHTML = ""
    index = new Slots()
  })

  afterEach(() => {
    index.disconnect()
    runtime?.stop()
    runtime = null
  })

  test("reads a numbered occurrence as a number and a keyed one as a string", () => {
    expect(parseMarker(regionOpenMarker(PARTIAL, "aaaaaaaa", 3))).toEqual({ kind: "region-open", file: PARTIAL, version: "aaaaaaaa", occurrence: 3 })
    expect(parseMarker(regionOpenMarker(PARTIAL, "aaaaaaaa", "post_3.0"))).toEqual({ kind: "region-open", file: PARTIAL, version: "aaaaaaaa", occurrence: "post_3.0" })
    expect(parseMarker(regionOpenMarker(PARTIAL, "aaaaaaaa", "a%3Ab.0"))).toEqual({ kind: "region-open", file: PARTIAL, version: "aaaaaaaa", occurrence: "a%3Ab.0" })
    expect(parseMarker(regionOpenMarker(PARTIAL, "aaaaaaaa", "post_7-reactions.0"))).toEqual({ kind: "region-open", file: PARTIAL, version: "aaaaaaaa", occurrence: "post_7-reactions.0" })
  })

  test("a partial a stream renders with herb:region gets a region of its own", async () => {
    document.body.innerHTML = `<ul id="posts"><li id="post_1">${chip("1", "post_1.0")}</li><li id="post_2">${chip("2", "post_2.0")}</li></ul>`
    index.observe()
    await settle()

    streamed(`<li id="post_3">${chip("3", "post_3.0")}</li>`)
    await settle()

    const contents = index.regionsFor(PARTIAL).map((region) => [region.occurrence, index.rangeOf(region.slots.get(0)!).toString()])

    expect(contents).toEqual([["post_1.0", "1"], ["post_2.0", "2"], ["post_3.0", "3"]])
    expect(index.slot(PARTIAL, 0, "post_3.0")).toBe(index.regionsFor(PARTIAL)[2].slots.get(0))
  })

  test("a streamed copy sends its own state under its keyed occurrence and takes the values for it", async () => {
    document.body.innerHTML = `<div id="posts">${card("post_1")}${card("post_2")}</div><template data-herb-dependencies>${JSON.stringify({ state: {}, states: { [CARD]: CARD_STATES } })}</template>`

    const calls: Steering[] = []
    const transport = vi.fn(async (state: Steering) => {
      calls.push(state)

      return {
        template: CARD,
        version: "bbbbbbbb",
        occurrence: "post_3.0",
        slots: { 0: { branch: 0, statics: "<!--herb-branch:0:0--><form>edit</form>", slots: {} } },
      } as unknown as Payload
    })

    runtime = Runtime.start({ state: { refetchTransport: transport, refetchDebounce: 0 } })

    streamed(card("post_3"))
    await settle()

    runtime.state.setState({ open: true }, { scope: document.querySelector("#post_3 button")! })
    await settled()

    expect(calls).toEqual([{ [CARD]: { open: false, "@occurrences": { "post_3.0": { open: true } } } }])
    expect(document.querySelector("#post_1")?.textContent).toBe("Open")
    expect(document.querySelector("#post_3")?.textContent).toBe("Openedit")
  })
})
