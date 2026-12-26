import { describe, test, expect, beforeEach, afterEach, vi } from "vitest"

import { Runtime } from "../src/runtime"

const PARENT = "app/views/overlays/show.html.erb"
const CHILD = "app/views/shared/_card.html.erb"
const NESTED = "app/views/shared/_badge.html.erb"
const PARENT_VERSION = "aaaa0001"
const CHILD_VERSION = "bbbb0002"
const NESTED_VERSION = "cccc0003"

function manifest(file: string, version: string, states: object, bindings: object = {}) {
  return { file, identifier: file, version, names: {}, parts: {}, bindings, states: { version, reads: {}, conditionals: {}, presence: {}, computed: {}, ...states } }
}

const MANIFESTS = {
  [`${PARENT}:${PARENT_VERSION}`]: manifest(
    PARENT,
    PARENT_VERSION,
    {
      declarations: [
        { name: "modal_open", kind: "boolean", default: "false", derived: null, scope: "region", value: false },
        { name: "title", kind: "string", default: '""', derived: null, scope: "region", value: "" },
      ],
      server: { branches: {}, reads: { title: [{ index: 1, node_path: [0] }] } },
      fragments: { 0: { fallback: 1, reads: [1], delay: 0, hold: 0 } },
    },
    { 2: { identifier: CHILD, partial: "shared/card", states: { open: "modal_open" } } },
  ),
  [`${CHILD}:${CHILD_VERSION}`]: manifest(
    CHILD,
    CHILD_VERSION,
    {
      declarations: [
        { name: "open", kind: "boolean", default: "false", derived: null, scope: "region", value: false },
        { name: "closed", kind: "boolean", default: "!open", derived: ["open", null, "blank"], scope: "region" },
      ],
      reads: { open: [0], closed: [3] },
      conditionals: { 1: { arms: [{ branch: 0, condition: ["open", null] }], else: 1 } },
    },
    { 2: { identifier: NESTED, partial: "shared/badge", states: { active: "open" } } },
  ),
  [`${NESTED}:${NESTED_VERSION}`]: manifest(NESTED, NESTED_VERSION, {
    declarations: [{ name: "active", kind: "boolean", default: "false", derived: null, scope: "region", value: false }],
    reads: { active: [0] },
  }),
}

const PAGE =
  `<!--herb-region:${PARENT}:${PARENT_VERSION}:0-->` +
  `<!--herb-slot:0:conditional--><!--herb-branch:0:0--><p id="loaded"><!--herb-slot:1-->BASEL<!--/herb-slot:1--></p><!--/herb-slot:0-->` +
  `<!--/herb-region:${PARENT}-->` +
  `<template data-herb-region="${PARENT}:${PARENT_VERSION}">` +
  `<!--herb-branch:0:0--><p id="loaded"><!--herb-slot:1--><!--/herb-slot:1--></p>` +
  `<!--herb-branch:0:1--><!--herb-slot:2-->` +
  `<!--herb-region:${CHILD}:${CHILD_VERSION}:0-->` +
  `<span id="open"><!--herb-slot:0-->false<!--/herb-slot:0--></span>` +
  `<span id="closed"><!--herb-slot:3-->true<!--/herb-slot:3--></span>` +
  `<span id="branch"><!--herb-slot:1:conditional--><!--herb-branch:1:1-->shut<!--/herb-slot:1--></span>` +
  `<button id="show" data-herb-set="open=true">show</button>` +
  `<!--herb-slot:2--><!--herb-region:${NESTED}:${NESTED_VERSION}:0--><i id="active"><!--herb-slot:0-->false<!--/herb-slot:0--></i><!--/herb-region:${NESTED}--><!--/herb-slot:2-->` +
  `<!--/herb-region:${CHILD}-->` +
  `<!--/herb-slot:2-->` +
  `</template>` +
  `<template data-herb-region="${CHILD}:${CHILD_VERSION}"><!--herb-branch:1:0-->open<!--herb-branch:1:1-->shut</template>` +
  `<template data-herb-manifests>${JSON.stringify(MANIFESTS)}</template>`

let runtime: Runtime

function text(id: string): string | undefined {
  return document.getElementById(id)?.textContent ?? undefined
}

function shown() {
  return { open: text("open"), closed: text("closed"), branch: text("branch"), active: text("active") }
}

const OPEN = { open: "true", closed: "false", branch: "open", active: "true" }
const SHUT = { open: "false", closed: "true", branch: "shut", active: "false" }

function switchTo(branch: number): void {
  runtime.slots.switchBranch(runtime.slots.slot(PARENT, 0)!, branch)
}

function modalOpen() {
  return runtime.state.getState("modal_open", { scope: { region: runtime.slots.region(PARENT)!, item: null } })
}

describe("a bound partial inside a parked fallback", () => {
  beforeEach(() => {
    document.body.innerHTML = PAGE

    runtime = Runtime.start({ state: { refetchTransport: vi.fn(() => new Promise<never>(() => {})) as never, refetchDebounce: 0 } })
  })

  afterEach(() => {
    runtime.stop()
    document.body.innerHTML = ""
  })

  test("shows the values the server rendered while the caller's state is unchanged", () => {
    runtime.state.setState({ title: "zurich" })

    expect(shown()).toEqual(SHUT)
  })

  test("shows the value the caller's state took on while the fallback was parked", () => {
    runtime.state.setState({ modal_open: true })
    runtime.state.setState({ title: "zurich" })

    expect(shown()).toEqual(OPEN)
  })

  test("follows the caller while the fallback is showing", () => {
    runtime.state.setState({ title: "zurich" })
    runtime.state.setState({ modal_open: true })

    expect(shown()).toEqual(OPEN)
  })

  test("writes the caller's state from inside the fallback", async () => {
    runtime.state.setState({ title: "zurich" })
    await new Promise((resolve) => setTimeout(resolve))

    document.getElementById("show")!.click()

    expect(shown()).toEqual(OPEN)
    expect(modalOpen()).toBe(true)
  })

  test("shows the caller's current value when the fallback returns", () => {
    switchTo(1)
    runtime.state.setState({ modal_open: true })
    switchTo(0)
    runtime.state.setState({ modal_open: false })
    switchTo(1)

    expect(shown()).toEqual(SHUT)
  })
})
