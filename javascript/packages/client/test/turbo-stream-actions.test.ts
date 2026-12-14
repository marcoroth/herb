import { describe, test, expect, beforeEach, afterEach } from "vitest"

import { Runtime } from "../src/runtime"
import { resetReport } from "../src/shared/report"
import { HERB_STATE_STREAM_ACTION, registerStreamActions } from "../src/turbo"

import type { StreamActions, StreamElement } from "../src/turbo"
import type { RuntimeDiagnostic } from "../src/shared/types"

const FILE = "app/views/posts/_reactions.html.erb"

function reactions(occurrence: number): string {
  return (
    `<article id="post-${occurrence}">` +
    `<!--herb-region:${FILE}:aaaaaaaa:${occurrence}-->` +
    `<div class="reactions" id="reactions-${occurrence}">` +
    `<button><!--herb-slot:0:conditional--><!--herb-branch:0:1-->Like<!--/herb-slot:0--></button>` +
    `<span class="count"><!--herb-slot:1-->0<!--/herb-slot:1--></span>` +
    `<span class="label"><!--herb-slot:2--><!--/herb-slot:2--></span>` +
    `</div>` +
    `<template data-herb-region="${FILE}:aaaaaaaa"><!--herb-branch:0:0-->Liked<!--herb-branch:0:1-->Like</template>` +
    `<!--/herb-region:${FILE}-->` +
    `</article>`
  )
}

const DEPENDENCIES = `<template data-herb-dependencies>${JSON.stringify({
  state: {},
  states: {
    [FILE]: {
      version: "aaaaaaaa",
      declarations: [
        { name: "count", kind: "integer", default: "0", value: 0, scope: "region" },
        { name: "liked", kind: "boolean", default: "false", value: false, scope: "region" },
        { name: "label", kind: "string", default: '""', value: "", scope: "region" },
      ],
      reads: { count: [1], label: [2] },
      conditionals: { 0: { arms: [{ branch: 0, condition: ["liked", null] }], else: 1 } },
    },
  },
})}</template>`

interface FakeDevTools {
  entries: RuntimeDiagnostic[]
  report(input: RuntimeDiagnostic | RuntimeDiagnostic[]): void
}

let runtime: Runtime | null
let actions: StreamActions
let devTools: FakeDevTools

function stream(values: string | null, targets: Element[]): StreamElement {
  const element = document.createElement("turbo-stream")

  element.setAttribute("action", HERB_STATE_STREAM_ACTION)

  if (values !== null) {
    element.setAttribute("values", values)
  }

  return Object.assign(element, { targetElements: targets })
}

function perform(values: string | null, ...selectors: string[]): void {
  const targets = selectors.flatMap((selector) => [...document.querySelectorAll(selector)])

  actions[HERB_STATE_STREAM_ACTION].call(stream(values, targets))
}

function text(selector: string): string {
  return document.querySelector(selector)!.textContent ?? ""
}

beforeEach(() => {
  resetReport()
  devTools = { entries: [], report(input) { devTools.entries.push(...(Array.isArray(input) ? input : [input])) } }
  ;(window as unknown as { HerbDevTools?: FakeDevTools }).HerbDevTools = devTools

  document.body.innerHTML = reactions(0) + reactions(1) + DEPENDENCIES

  runtime = Runtime.start({ state: {} })
  runtime.slots.scan(document.body)
  runtime.state.adopt()

  actions = {}
  registerStreamActions(actions)
})

afterEach(() => {
  runtime?.stop()
  delete (window as unknown as { HerbDevTools?: FakeDevTools }).HerbDevTools
  delete (globalThis as { Turbo?: unknown }).Turbo
})

describe("registerStreamActions", () => {
  test("adds the herb_state action to the given actions", () => {
    expect(Object.keys(actions)).toEqual([HERB_STATE_STREAM_ACTION])
  })

  test("falls back to the global Turbo.StreamActions", () => {
    const global: StreamActions = {}

    ;(globalThis as { Turbo?: unknown }).Turbo = { StreamActions: global }

    expect(registerStreamActions()).toBe(true)
    expect(Object.keys(global)).toEqual([HERB_STATE_STREAM_ACTION])
  })

  test("returns false when Turbo is not on the page", () => {
    expect(registerStreamActions()).toBe(false)
  })
})

describe("the herb_state stream action", () => {
  test("sets the state of the template around the target", () => {
    perform(`{"count":3}`, "#reactions-0")

    expect(text("#post-0 .count")).toBe("3")
    expect(text("#post-1 .count")).toBe("0")
  })

  test("sets the state around every target", () => {
    perform(`{"count":7}`, ".reactions")

    expect(text("#post-0 .count")).toBe("7")
    expect(text("#post-1 .count")).toBe("7")
  })

  test("leaves the states the stream does not name to the client", () => {
    runtime!.state.setState({ liked: true }, { scope: document.querySelector("#reactions-0")! })

    perform(`{"count":4}`, ".reactions")

    expect(text("#post-0 button")).toBe("Liked")
    expect(text("#post-1 button")).toBe("Like")
    expect(text("#post-0 .count")).toBe("4")
    expect(text("#post-1 .count")).toBe("4")
  })

  test("escapes the values it writes", () => {
    perform(`{"label":"<img src=x onerror=alert(1)>"}`, "#reactions-0")

    expect(document.querySelector("#post-0 .label img")).toBeNull()
    expect(text("#post-0 .label")).toBe("<img src=x onerror=alert(1)>")
  })

  test("reports a state the template does not declare and writes nothing", () => {
    perform(`{"count":2,"votes":5}`, "#reactions-0")

    expect(text("#post-0 .count")).toBe("0")
    expect(devTools.entries.map((entry) => [entry.code, entry.value])).toEqual([["herb-unknown-state", "votes"]])
  })

  test("reports a target outside any template", () => {
    document.body.insertAdjacentHTML("beforeend", `<p id="outside"></p>`)

    perform(`{"count":2}`, "#outside")

    expect(text("#post-0 .count")).toBe("0")
    expect(devTools.entries.map((entry) => [entry.code, entry.value])).toEqual([["herb-unknown-state", "count"]])
  })

  test("does nothing when the runtime is not started", () => {
    runtime!.stop()
    runtime = null

    expect(() => perform(`{"count":9}`, "#reactions-0")).not.toThrow()
    expect(text("#post-0 .count")).toBe("0")
    expect(devTools.entries).toEqual([])
  })

  test.each([
    ["a missing values attribute", null, "has no `values` attribute"],
    ["values that are not JSON", "{count:1}", "has a `values` attribute that is not JSON: {count:1}"],
    ["values that are not an object", "[1]", "needs a JSON object in `values`, got [1]"],
    ["a value that is not a state value", `{"count":{"n":1}}`, 'can only set strings, numbers, booleans and null, got {"n":1} for `count`'],
  ])("reports %s and writes nothing", (_name, values, message) => {
    perform(values, "#reactions-0")

    expect(text("#post-0 .count")).toBe("0")
    expect(devTools.entries.map((entry) => [entry.code, entry.message])).toEqual([
      ["herb-invalid-stream", `the \`herb_state\` Turbo Stream ${message}`],
    ])
  })
})
