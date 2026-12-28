import { test, expect, afterEach, vi } from "vitest"

import { Runtime } from "../src/runtime"

import type { Payload } from "../src/types"

const FILE = "app/views/notes/index.html.erb"
const PAGE = "<!--herb-region:app/views/notes/index.html.erb:a6cb8273:0-->\n<!--herb-seeds:{\"query\":\"\"}-->\n<label for=\"search-query\">Search</label>\n<input id=\"search-query\" type=\"search\" value=\"\" autocomplete=\"off\" data-herb-slot=\"0:attribute:value\">\n\n<!--herb-slot:1:conditional--><!--herb-branch:1:0-->\n  <ul>\n    <!--herb-slot:2:collection--><!--herb-item:2:1-->\n      \n      <li>\n        <strong data-herb-slot=\"3:child\">Herb Fragment</strong>\n        <span data-herb-slot=\"4:child\">The smallest note that returns from Fallback</span>\n      </li>\n    <!--/herb-item:2--><!--herb-item:2:2-->\n      \n      <li>\n        <strong data-herb-slot=\"3:child\">Rails Note</strong>\n        <span data-herb-slot=\"4:child\">A result returned by the server</span>\n      </li>\n    <!--/herb-item:2--><!--/herb-slot:2-->\n  </ul>\n  \n<!--/herb-slot:1-->\n<!--/herb-region:app/views/notes/index.html.erb--><template data-herb-region=\"app/views/notes/index.html.erb:a6cb8273\"><!--herb-branch:1:0-->\n  <ul>\n    <!--herb-slot:2:collection--><!--/herb-slot:2-->\n  </ul>\n  \n<!--herb-branch:1:1-->\n    <p>Loading...</p>\n  </template>" + `<template data-herb-dependencies>${JSON.stringify({ state: {}, states: { [FILE]: {"version": "a6cb8273", "declarations": [{"name": "query", "kind": "string", "default": "\"\"", "derived": null, "line": 2, "column": 16, "scope": "region", "value": ""}], "reads": {"query": [0]}, "conditionals": {}, "presence": {}, "computed": {}, "server": {"branches": {}, "reads": {"query": [{"index": 2, "node_path": [8, 1, 1]}]}}, "fragments": {"1": {"fallback": 1, "reads": [2], "delay": 150, "hold": 300}}} } })}</template>`
const PAYLOADS = {"h": {"template": "app/views/notes/index.html.erb", "version": "a6cb8273", "occurrence": 0, "slots": {"0": "H", "1": {"branch": 0, "slots": {"2": {"items": {"1": {"3": "Herb Fragment", "4": "The smallest note that returns from Fallback"}, "2": {"3": "Rails Note", "4": "A result returned by the server"}}, "order": ["1", "2"]}}}}}, "he": {"template": "app/views/notes/index.html.erb", "version": "a6cb8273", "occurrence": 0, "slots": {"0": "He", "1": {"branch": 0, "slots": {"2": {"items": {"1": {"3": "Herb Fragment", "4": "The smallest note that returns from Fallback"}, "2": {"3": "Rails Note", "4": "A result returned by the server"}}, "order": ["1", "2"]}}}}}, "her": {"template": "app/views/notes/index.html.erb", "version": "a6cb8273", "occurrence": 0, "slots": {"0": "Her", "1": {"branch": 0, "slots": {"2": {"items": {"1": {"3": "Herb Fragment", "4": "The smallest note that returns from Fallback"}}, "order": ["1"]}}}}}, "herb": {"template": "app/views/notes/index.html.erb", "version": "a6cb8273", "occurrence": 0, "slots": {"0": "Herb", "1": {"branch": 0, "slots": {"2": {"items": {"1": {"3": "Herb Fragment", "4": "The smallest note that returns from Fallback"}}, "order": ["1"]}}}}}} as unknown as Record<string, Payload>

let runtime: Runtime | null = null

afterEach(() => {
  runtime?.stop()
  runtime = null
  document.body.innerHTML = ""
})

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function rows(): string[][] {
  return [...document.querySelectorAll("li")].map((li) => [li.querySelector("strong")!.textContent!, li.querySelector("span")!.textContent!])
}

function respondAfter(ms: number) {
  return vi.fn(async (state: Record<string, Record<string, unknown>>, signal?: AbortSignal) => {
    await sleep(ms)

    if (signal?.aborted) {
      throw new DOMException("aborted", "AbortError")
    }

    return PAYLOADS[String(state[FILE]?.query ?? "").toLowerCase()]
  })
}

async function typeInto(input: HTMLInputElement, text: string, every: number): Promise<void> {
  for (const character of text) {
    input.value += character
    input.dispatchEvent(new Event("input", { bubbles: true }))

    await sleep(every)
  }
}

test("typing into a delayed fragment while its fallback shows ends with the matching item", async () => {
  document.body.innerHTML = PAGE

  const transport = respondAfter(800)

  runtime = Runtime.start({ state: { refetchTransport: transport } })

  expect(rows()).toEqual([
    ["Herb Fragment", "The smallest note that returns from Fallback"],
    ["Rails Note", "A result returned by the server"],
  ])

  await typeInto(document.querySelector<HTMLInputElement>("#search-query")!, "Herb", 120)

  await vi.waitFor(() => expect(document.body.innerHTML).not.toContain("Loading..."), { timeout: 3000 })
  await sleep(100)

  expect(transport.mock.calls.map(([state]) => state[FILE]?.query)).toEqual(["He", "Herb"])
  expect(rows()).toEqual([["Herb Fragment", "The smallest note that returns from Fallback"]])
})
