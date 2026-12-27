import { describe, test, expect, beforeEach, afterEach } from "vitest"
import { Slots } from "../src/slots/slots"
import { Outbox } from "../src/outbox/outbox"
import { State } from "../src/state/state"

import type { Payload } from "../src/types"
import type { MutationRequest } from "../src/outbox/types"

const FILE = "app/views/conversations/show.html.erb"

const NAME_MANIFEST = { file: FILE, identifier: FILE, version: "aaaaaaaa", names: { messages: 0, body: 2, note: 4 }, parts: {}, states: null }
const MANIFEST_TAG = `<template data-herb-manifests>${JSON.stringify({ [`${FILE}:aaaaaaaa`]: NAME_MANIFEST })}</template>`

const PAGE =
  `<!--herb-region:${FILE}:aaaaaaaa:0-->` +
  `<ul data-herb-name="messages"><!--herb-slot:0:collection-->` +
  `<!--herb-item:0:message_1--><li id="message_1" data-herb-slot="1:attribute:id">` +
  `<span data-herb-name="body" data-herb-slot="2:child">hello</span>` +
  `<em><!--herb-slot:3:conditional--><!--herb-branch:3:2-->Sent<!--/herb-slot:3--></em></li><!--/herb-item:0-->` +
  `<!--/herb-slot:0--></ul>` +
  `<template data-herb-region="${FILE}:aaaaaaaa">` +
  `<!--herb-branch:3:0-->Sending…<!--herb-branch:3:1-->Not sent<!--herb-branch:3:2-->Sent` +
  `</template>` +
  `<!--/herb-region:${FILE}-->` + MANIFEST_TAG +
  `<template data-herb-dependencies>${JSON.stringify({
    state: {},
    states: {
      [FILE]: {
        version: "aaaaaaaa",
        declarations: [
          { name: "pending", kind: "boolean", default: "false", scope: 0 },
          { name: "failed", kind: "boolean", default: "false", scope: 0 },
        ],
        reads: {},
        conditionals: { 3: { arms: [["pending", null, 0], ["failed", null, 1]], else: 2 } },
      },
    },
  })}</template>`

function confirmPayload(key: string, body: string): Payload {
  return {
    template: FILE,
    version: "aaaaaaaa",
    occurrence: 0,
    slots: { 0: { items: { [key]: { 1: key, 2: body } } }, 9: "unrelated" },
  }
}

let slots: Slots
let state: State

function build(transport: (request: MutationRequest, signal: AbortSignal) => Promise<Payload | null>): Outbox {
  return new Outbox(slots, state, { transport })
}

beforeEach(() => {
  document.body.innerHTML = PAGE

  slots = new Slots()
  slots.scan(document.body)

  state = new State(slots, {})
  state.adopt()
})

describe("Outbox", () => {
  function insertForm(into: string): HTMLFormElement {
    const form = document.createElement("form")

    form.action = "/messages"
    form.method = "post"
    form.setAttribute("data-herb-into", into)
    form.innerHTML = `<input name="message[body]" value="from the form"><input name="authenticity_token" value="tok">`

    document.querySelector("ul")!.after(form)

    return form
  }

  test("a submitted form derives the whole send from itself", async () => {
    let seen: MutationRequest | null = null
    const outbox = build((request) => {
      seen = request

      return Promise.resolve(confirmPayload("message_9", "from the server"))
    })

    outbox.observe(document)

    const form = insertForm("messages")

    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))

    const rows = document.querySelectorAll("li")

    expect(rows).toHaveLength(2)
    expect(rows[1].textContent).toContain("from the form")

    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(seen!.url).toBe("/messages")
    expect(seen!.method).toBe("POST")
    expect(document.querySelector("#message_9")?.textContent).toContain("from the server")

    outbox.unobserve()
  })

  test("a submitted form returns its bound states to what the server rendered", async () => {
    document.body.innerHTML = PAGE.replace(
      "</ul>",
      '</ul><input value="" data-herb-slot="5:attribute:value">',
    ).replace('"reads":{}', '"reads":{"draft":[5]}').replace(
      '"conditionals"',
      '"bound":{"draft":[5]},"conditionals"',
    ).replace('"declarations":[', '"declarations":[{"name":"draft","kind":"string","default":"\\"\\"","scope":"region"},')
    slots = new Slots()
    slots.scan(document.body)
    state = new State(slots, {})
    state.adopt()
    state.observe()

    const input = document.querySelector<HTMLInputElement>("input[data-herb-slot]")!

    input.value = "typed"
    input.dispatchEvent(new Event("input", { bubbles: true }))

    expect(state.getState("draft")).toBe("typed")

    const outbox = build(() => Promise.resolve(confirmPayload("message_9", "sent")))

    outbox.observe(document)

    const form = insertForm("messages")

    form.append(input)
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))

    expect(state.getState("draft")).toBe("")
    expect(input.value).toBe("")

    await new Promise((resolve) => setTimeout(resolve, 0))

    outbox.unobserve()
    state.disconnect()
  })

  test("a form naming no collection reports and sends nothing", () => {
    const entries: { code: string }[] = []

    ;(window as unknown as { HerbDevTools?: unknown }).HerbDevTools = {
      report: (input: unknown) => entries.push(input as { code: string }),
    }

    const outbox = build(() => Promise.reject(new Error("must not be called")))

    outbox.observe(document)

    const form = insertForm("missing")

    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))

    expect(document.querySelectorAll("li")).toHaveLength(1)
    expect(entries.map((entry) => entry.code)).toEqual(["herb-unknown-collection"])

    outbox.unobserve()
    delete (window as unknown as { HerbDevTools?: unknown }).HerbDevTools
  })

  test("retrying something it never sent says so, rather than doing nothing quietly", () => {
    const entries: { code: string }[] = []

    ;(window as unknown as { HerbDevTools?: unknown }).HerbDevTools = {
      report: (input: unknown) => entries.push(input as { code: string }),
    }

    const outbox = build(() => Promise.reject(new Error("must not be called")))

    expect(outbox.retry("never-sent")).toBeNull()
    expect(outbox.discard("never-sent")).toBe(false)

    expect(entries.map((entry) => entry.code)).toEqual(["herb-unsent-mutation", "herb-unsent-mutation"])

    delete (window as unknown as { HerbDevTools?: unknown }).HerbDevTools
  })

  test("a form naming a slot that is not a collection reports it", () => {
    document.body.innerHTML = PAGE.replace("</ul>", '</ul><p data-herb-name="note"><!--herb-slot:4-->x<!--/herb-slot:4--></p>')
    slots = new Slots()
    slots.scan(document.body)
    state = new State(slots, {})
    state.adopt()

    const entries: { code: string }[] = []

    ;(window as unknown as { HerbDevTools?: unknown }).HerbDevTools = {
      report: (input: unknown) => entries.push(input as { code: string }),
    }

    const outbox = build(() => Promise.reject(new Error("must not be called")))

    outbox.observe(document)

    const form = insertForm("note")

    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))

    expect(entries).toHaveLength(1)
    expect((entries[0] as { message?: string }).message).toContain("a send needs a collection")

    outbox.unobserve()
    delete (window as unknown as { HerbDevTools?: unknown }).HerbDevTools
  })

  test("the row appears pending before the request resolves, and the node survives the confirm", async () => {
    let release!: (payload: Payload) => void
    const outbox = build(() => new Promise((resolve) => (release = resolve)))

    const result = outbox.submit({
      url: "/messages",
      body: { body: "typed" },
      into: { file: FILE, name: "messages" },
      values: { body: "typed" },
    })

    await Promise.resolve()

    const pendingRow = document.querySelectorAll("li")[1]

    expect(pendingRow.textContent).toContain("typed")
    expect(pendingRow.textContent).toContain("Sending…")

    release(confirmPayload("message_42", "stored"))

    const outcome = await result

    expect(outcome.status).toBe("confirmed")
    expect(outcome.key).toBe("message_42")
    expect(document.querySelector("#message_42")).toBe(pendingRow)
    expect(pendingRow.textContent).toContain("stored")
    expect(pendingRow.textContent).toContain("Sent")
    expect(document.querySelectorAll("li")).toHaveLength(2)
  })

  test("two rapid sends both land, in order, with neither aborted", async () => {
    const seen: string[] = []
    const outbox = build((request) => {
      const body = (request.body as Record<string, string>).body

      seen.push(body)

      return Promise.resolve(confirmPayload(`message_${body}`, body))
    })

    const first = outbox.submit({ url: "/messages", body: { body: "one" }, into: { file: FILE, name: "messages" }, values: { body: "one" } })
    const second = outbox.submit({ url: "/messages", body: { body: "two" }, into: { file: FILE, name: "messages" }, values: { body: "two" } })

    const outcomes = await Promise.all([first, second])

    expect(outcomes.map((outcome) => outcome.status)).toEqual(["confirmed", "confirmed"])
    expect(seen).toEqual(["one", "two"])
    expect(document.querySelectorAll("li")).toHaveLength(3)
  })

  test("a failed send keeps the row, marks it, and retry recovers it", async () => {
    let attempts = 0
    const outbox = build(() => {
      attempts += 1

      if (attempts === 1) return Promise.reject(new Error("boom"))

      return Promise.resolve(confirmPayload("message_9", "recovered"))
    })

    const failed = await outbox.submit({
      url: "/messages",
      body: { body: "flaky" },
      into: { file: FILE, name: "messages" },
      values: { body: "flaky" },
    })

    expect(failed.status).toBe("failed")

    const rows = document.querySelectorAll("li")

    expect(rows).toHaveLength(2)
    expect(rows[1].textContent).toContain("Not sent")

    const retried = await outbox.retry(failed.key)!

    expect(retried.status).toBe("confirmed")
    expect(document.querySelector("#message_9")?.textContent).toContain("Sent")
  })

  test("a throwing `confirmKey` rejects after the response is applied, and retry does not send the write again", async () => {
    let sent = 0

    const outbox = build(() => {
      sent += 1

      return Promise.resolve(confirmPayload("message_2", "from the server"))
    })

    const submitted = outbox.submit({
      url: "/messages",
      body: {},
      key: "temporary",
      into: { file: FILE, index: 0 },
      values: { body: "draft" },
      confirmKey: () => {
        throw new Error("no key in the response")
      },
    })

    await expect(submitted).rejects.toThrow("no key in the response")

    const slot = slots.slot(FILE, 0, 0)!

    expect([...slot.items.keys()]).toEqual(["message_1", "temporary", "message_2"])
    expect(document.querySelector("#message_2 span")?.textContent).toBe("from the server")
    expect(document.querySelectorAll("em")[1].textContent).toBe("Sent")
    expect(outbox.retry("temporary")).toBeNull()
    expect(sent).toBe(1)
  })

  test("a failed row survives a refetch that does not list it, and retry and discard still reach it", async () => {
    let attempts = 0
    const outbox = build(() => {
      attempts += 1

      if (attempts === 1) return Promise.reject(new Error("boom"))

      return Promise.resolve(confirmPayload("message_9", "recovered"))
    })

    const failed = await outbox.submit({
      url: "/messages",
      body: { body: "flaky" },
      into: { file: FILE, name: "messages" },
      values: { body: "flaky" },
    })

    slots.apply({
      template: FILE,
      version: "aaaaaaaa",
      occurrence: 0,
      slots: { 0: { items: { message_1: { 1: "message_1", 2: "refetched" } }, order: ["message_1"] } },
    })

    const rows = document.querySelectorAll("li")

    expect(rows).toHaveLength(2)
    expect(rows[0].textContent).toContain("refetched")
    expect(rows[1].textContent).toContain("flaky")
    expect(rows[1].textContent).toContain("Not sent")

    const retried = await outbox.retry(failed.key)!

    expect(retried.status).toBe("confirmed")
    expect(document.querySelector("#message_9")?.textContent).toContain("Sent")

    slots.apply({
      template: FILE,
      version: "aaaaaaaa",
      occurrence: 0,
      slots: { 0: { items: { message_1: { 1: "message_1", 2: "refetched" } }, order: ["message_1"] } },
    })

    expect(document.querySelectorAll("li")).toHaveLength(1)
  })

  test("a pending row survives a refetch that lands before its confirm", async () => {
    let resolve!: (payload: Payload) => void
    const outbox = build(() => new Promise<Payload>((done) => (resolve = done)))

    const sending = outbox.submit({
      url: "/messages",
      body: { body: "in flight" },
      into: { file: FILE, name: "messages" },
      values: { body: "in flight" },
    })

    await new Promise((done) => setTimeout(done, 0))

    slots.apply({
      template: FILE,
      version: "aaaaaaaa",
      occurrence: 0,
      slots: { 0: { items: { message_1: { 1: "message_1", 2: "hello" } }, order: ["message_1"] } },
    })

    expect(document.querySelectorAll("li")).toHaveLength(2)
    expect(document.querySelectorAll("li")[1].textContent).toContain("in flight")

    resolve(confirmPayload("message_9", "in flight"))

    expect((await sending).status).toBe("confirmed")
    expect(document.querySelectorAll("li")).toHaveLength(2)
    expect(document.querySelector("#message_9")?.textContent).toContain("Sent")
  })

  test("a discarded row is not kept by a later refetch", async () => {
    const outbox = build(() => Promise.reject(new Error("down")))
    const failed = await outbox.submit({
      url: "/messages",
      body: {},
      into: { file: FILE, name: "messages" },
      values: { body: "gone" },
    })

    outbox.discard(failed.key)

    slots.apply({
      template: FILE,
      version: "aaaaaaaa",
      occurrence: 0,
      slots: { 0: { items: { message_1: { 1: "message_1", 2: "hello" } }, order: ["message_1"] } },
    })

    expect(document.querySelectorAll("li")).toHaveLength(1)
  })

  test("retry and discard accept the element inside the row", async () => {
    let attempts = 0
    const outbox = build(() => {
      attempts += 1

      if (attempts === 1) return Promise.reject(new Error("boom"))

      return Promise.resolve(confirmPayload("message_9", "recovered"))
    })

    const failed = await outbox.submit({
      url: "/messages",
      body: { body: "flaky" },
      into: { file: FILE, name: "messages" },
      values: { body: "flaky" },
    })

    const row = document.querySelectorAll("li")[1]!
    const retried = await outbox.retry(row)!

    expect(failed.status).toBe("failed")
    expect(retried.status).toBe("confirmed")

    const second = await outbox.submit({
      url: "/messages",
      body: {},
      into: { file: FILE, name: "messages" },
      values: { body: "oops" },
    })

    expect(second.status).toBe("confirmed")
    expect(outbox.discard(document.querySelector("section")!)).toBe(false)
  })

  test("a row discarded when it becomes pending leaves the page", () => {
    const outbox = build(() => new Promise(() => {}))
    const discarded: boolean[] = []

    const stop = state.on("pending", () => void discarded.push(outbox.discard("message_2")))

    void outbox.submit({ url: "/messages", into: { file: FILE, index: 0 }, key: "message_2" })
    stop()

    expect(discarded).toEqual([true])
    expect([...slots.itemsFor(FILE, 0).keys()]).toEqual(["message_1"])
  })

  test("discard reverts the optimistic row", async () => {
    const outbox = build(() => Promise.reject(new Error("down")))
    const failed = await outbox.submit({
      url: "/messages",
      body: {},
      into: { file: FILE, name: "messages" },
      values: { body: "gone" },
    })

    expect(outbox.discard(failed.key)).toBe(true)
    expect(document.querySelectorAll("li")).toHaveLength(1)
  })

  test("the confirm is narrowed to the collection", async () => {
    const outbox = build(() => Promise.resolve(confirmPayload("message_5", "narrow")))

    const outcome = await outbox.submit({
      url: "/messages",
      body: {},
      into: { file: FILE, name: "messages" },
      values: { body: "narrow" },
    })

    expect(outcome.report?.deferred).toEqual([])
  })

  test("a stale version surfaces as its own status", async () => {
    const stale: Payload = { ...confirmPayload("message_6", "old"), version: "bbbbbbbb" }
    const outbox = build(() => Promise.resolve(stale))

    const outcome = await outbox.submit({
      url: "/messages",
      body: {},
      into: { file: FILE, name: "messages" },
      values: { body: "old" },
    })

    expect(outcome.status).toBe("stale")
    expect(document.querySelectorAll("li")[1]?.textContent).not.toContain("Sending…")
  })

  test("a confirm carrying several rows reports the ambiguity", async () => {
    const entries: { code: string }[] = []

    ;(window as unknown as { HerbDevTools?: unknown }).HerbDevTools = {
      report: (input: unknown) => {
        if (Array.isArray(input)) entries.push(...(input as { code: string }[]))
        else entries.push(input as { code: string })
      },
    }

    const wide: Payload = {
      template: FILE,
      version: "aaaaaaaa",
      occurrence: 0,
      slots: { 0: { items: { message_1: { 2: "kept" }, message_2: { 2: "also kept" } } } },
    }

    const outbox = build(() => Promise.resolve(wide))

    const outcome = await outbox.submit({
      url: "/messages",
      body: {},
      into: { file: FILE, name: "messages" },
      values: { body: "typed" },
    })

    expect(outcome.key).not.toBe("message_1")
    expect(entries.map((entry) => entry.code)).toContain("herb-ambiguous-confirm")

    delete (window as unknown as { HerbDevTools?: unknown }).HerbDevTools
  })

  test("an optimistic value renders as text, never as markup", async () => {
    const outbox = build(() => Promise.resolve(null))

    await outbox.submit({
      url: "/messages",
      body: {},
      into: { file: FILE, name: "messages" },
      values: { body: '<img src="x" onerror="window.__pwned = true">' },
    })

    const fresh = document.querySelectorAll("li")[1]

    expect(fresh.querySelector("img")).toBeNull()
    expect(fresh.textContent).toContain('<img src="x"')
  })

  test("a submit with no reachable collection is detached but still sends", async () => {
    const outbox = build(() => Promise.resolve(null))

    const outcome = await outbox.submit({ url: "/messages", body: {}, into: { file: "missing.html.erb", index: 0 } })

    expect(outcome.status).toBe("detached")
    expect(document.querySelectorAll("li")).toHaveLength(1)
  })

  test("the request carries the verb, the accept header, and the csrf token", async () => {
    document.head.innerHTML = `<meta name="csrf-token" content="tok123">`

    let captured: MutationRequest | null = null
    const outbox = build((request) => {
      captured = request

      return Promise.resolve(null)
    })

    await outbox.submit({ url: "/messages", body: {}, into: { file: FILE, name: "messages" } })

    expect(captured!.method).toBe("POST")
    expect(captured!.headers.Accept).toBe("application/vnd.herb.slots+json")
    expect(captured!.headers["X-CSRF-Token"]).toBe("tok123")
  })
})

describe("a submit that names no occurrence", () => {
  const PARTIAL = "app/views/conversations/_thread.html.erb"
  const PARTIAL_MANIFEST = { file: PARTIAL, identifier: PARTIAL, version: "cccccccc", names: { messages: 0, notices: 3 }, parts: {}, states: null }

  function thread(occurrence: string): string {
    return (
      `<!--herb-region:${PARTIAL}:cccccccc:${occurrence}-->` +
      `<ul data-herb-name="messages"><!--herb-slot:0:collection-->` +
      `<!--herb-item:0:message_${occurrence}--><li id="message_${occurrence}">${occurrence}</li><!--/herb-item:0-->` +
      `<!--/herb-slot:0--></ul>` +
      `<p><!--herb-slot:2-->before<!--/herb-slot:2--></p>` +
      `<ol data-herb-name="notices"><!--herb-slot:3:collection-->` +
      `<!--herb-item:3:notice_1--><li>notice</li><!--/herb-item:3-->` +
      `<!--/herb-slot:3--></ol>` +
      `<!--/herb-region:${PARTIAL}-->`
    )
  }

  function crowded(occurrence: string): Payload {
    return {
      template: PARTIAL,
      version: "cccccccc",
      occurrence,
      slots: { 0: { items: { message_9: {} } }, 3: { items: { notice_2: {} } } },
    }
  }

  function mount(...occurrences: string[]): void {
    document.body.innerHTML =
      occurrences.map(thread).join("") +
      `<template data-herb-manifests>${JSON.stringify({ [`${PARTIAL}:cccccccc`]: PARTIAL_MANIFEST })}</template>`

    slots = new Slots()
    slots.scan(document.body)

    state = new State(slots, {})
    state.adopt()
  }

  let entries: { code: string }[]

  beforeEach(() => {
    entries = []

    ;(window as unknown as { HerbDevTools?: unknown }).HerbDevTools = {
      report: (input: unknown) => entries.push(input as { code: string }),
    }
  })

  afterEach(() => {
    delete (window as unknown as { HerbDevTools?: unknown }).HerbDevTools
  })

  test("finds the one collection on the page when its region is keyed", async () => {
    mount("conversation_7.4c1d2e.0")

    const outbox = build(() => new Promise(() => {}))

    outbox.submit({ url: "/messages", body: {}, into: { file: PARTIAL, name: "messages" }, values: {} })

    expect(document.querySelector("ul")!.querySelectorAll("li")).toHaveLength(2)
  })

  test("reports and leaves every copy alone when several copies hold the collection", async () => {
    mount("conversation_7.4c1d2e.0", "conversation_8.4c1d2e.0")

    const outbox = build(() => Promise.resolve(null))
    const outcome = await outbox.submit({ url: "/messages", body: {}, into: { file: PARTIAL, name: "messages" }, values: {} })

    expect(outcome.status).toBe("detached")
    expect(Array.from(document.querySelectorAll("ul")).map((list) => list.querySelectorAll("li").length)).toEqual([1, 1])
    expect(entries.map((entry) => entry.code)).toEqual(["herb-ambiguous-mutation-target"])
  })

  test("applies only the collection from the confirm when several copies hold it", async () => {
    mount("conversation_7.4c1d2e.0", "conversation_8.4c1d2e.0")

    const outbox = build(() =>
      Promise.resolve({
        template: PARTIAL,
        version: "cccccccc",
        occurrence: "conversation_8.4c1d2e.0",
        slots: { 0: { items: { message_9: {} } }, 2: "after" },
      }),
    )

    const outcome = await outbox.submit({ url: "/messages", body: {}, into: { file: PARTIAL, name: "messages" }, values: {} })

    expect(outcome.status).toBe("detached")
    expect(outcome.key).toBe("message_9")
    expect(Array.from(document.querySelectorAll("ul")).map((list) => list.querySelectorAll("li").length)).toEqual([1, 2])
    expect(Array.from(document.querySelectorAll("p")).map((paragraph) => paragraph.textContent)).toEqual(["before", "before"])
  })

  test("a throwing `confirmKey` still applies the confirm when several copies hold the collection", async () => {
    mount("conversation_7.4c1d2e.0", "conversation_8.4c1d2e.0")

    let sent = 0

    const outbox = build(() => {
      sent += 1

      return Promise.resolve({
        template: PARTIAL,
        version: "cccccccc",
        occurrence: "conversation_8.4c1d2e.0",
        slots: { 0: { items: { message_9: {} } } },
      })
    })

    const submitted = outbox.submit({
      url: "/messages",
      body: {},
      key: "temporary",
      into: { file: PARTIAL, name: "messages" },
      values: {},
      confirmKey: () => {
        throw new Error("no key in the response")
      },
    })

    await expect(submitted).rejects.toThrow("no key in the response")

    expect(Array.from(document.querySelectorAll("ul")).map((list) => list.querySelectorAll("li").length)).toEqual([1, 2])
    expect(outbox.retry("temporary")).toBeNull()
    expect(sent).toBe(1)
  })

  test("takes the key from the named collection when the confirm lists another one first", async () => {
    mount("conversation_7.4c1d2e.0")

    const outbox = build(() => Promise.resolve(crowded("conversation_7.4c1d2e.0")))
    const outcome = await outbox.submit({ url: "/messages", body: {}, into: { file: PARTIAL, name: "notices" }, values: {} })

    expect(outcome.status).toBe("confirmed")
    expect(outcome.key).toBe("notice_2")
    expect(document.querySelectorAll("ol li")).toHaveLength(2)
    expect(document.querySelectorAll("ul li")).toHaveLength(1)
  })

  test("takes the key from the named collection when several copies hold it", async () => {
    mount("conversation_7.4c1d2e.0", "conversation_8.4c1d2e.0")

    const outbox = build(() => Promise.resolve(crowded("conversation_8.4c1d2e.0")))
    const outcome = await outbox.submit({ url: "/messages", body: {}, into: { file: PARTIAL, name: "notices" }, values: {} })

    expect(outcome.status).toBe("detached")
    expect(outcome.key).toBe("notice_2")
    expect(Array.from(document.querySelectorAll("ol")).map((list) => list.querySelectorAll("li").length)).toEqual([1, 2])
  })

  test("keeps the temporary key when the confirm leaves out the named collection", async () => {
    mount("conversation_7.4c1d2e.0")

    const outbox = build(() =>
      Promise.resolve({
        template: PARTIAL,
        version: "cccccccc",
        occurrence: "conversation_7.4c1d2e.0",
        slots: { 0: { items: { message_9: {} } } },
      }),
    )

    const outcome = await outbox.submit({ url: "/messages", body: {}, into: { file: PARTIAL, name: "notices" }, values: {}, key: "temp" })
    const [region] = slots.regionsFor(PARTIAL)

    expect(outcome.key).toBe("temp")
    expect([...region.slots.get(0)!.items.keys()]).toEqual(["message_conversation_7.4c1d2e.0", "message_9"])
    expect([...region.slots.get(3)!.items.keys()]).toEqual(["notice_1", "temp"])
  })

  test("finds the named collection in the copy that responds when template versions number it differently", async () => {
    const older = { ...PARTIAL_MANIFEST, version: "dddddddd", names: { notices: 0 } }

    document.body.innerHTML =
      `<!--herb-region:${PARTIAL}:dddddddd:conversation_7.4c1d2e.0-->` +
      `<ol data-herb-name="notices"><!--herb-slot:0:collection-->` +
      `<!--herb-item:0:notice_1--><li>notice</li><!--/herb-item:0-->` +
      `<!--/herb-slot:0--></ol>` +
      `<!--/herb-region:${PARTIAL}-->` +
      thread("conversation_8.4c1d2e.0") +
      `<template data-herb-manifests>${JSON.stringify({ [`${PARTIAL}:dddddddd`]: older, [`${PARTIAL}:cccccccc`]: PARTIAL_MANIFEST })}</template>`

    slots = new Slots()
    slots.scan(document.body)

    state = new State(slots, {})
    state.adopt()

    const outbox = build(() => Promise.resolve(crowded("conversation_8.4c1d2e.0")))
    const outcome = await outbox.submit({ url: "/messages", body: {}, into: { file: PARTIAL, name: "notices" }, values: {} })

    expect(outcome.key).toBe("notice_2")
    expect(Array.from(document.querySelectorAll("ol")).map((list) => list.querySelectorAll("li").length)).toEqual([1, 2])
    expect(document.querySelectorAll("ul li")).toHaveLength(1)
  })

  test("keeps the temporary key when the response comes from another template version", async () => {
    mount("conversation_7.4c1d2e.0")

    const outbox = build(() => Promise.resolve({ ...crowded("conversation_7.4c1d2e.0"), version: "bbbbbbbb" }))
    const outcome = await outbox.submit({ url: "/messages", body: {}, into: { file: PARTIAL, name: "notices" }, values: {}, key: "temp" })
    const [region] = slots.regionsFor(PARTIAL)

    expect(outcome.status).toBe("stale")
    expect(outcome.key).toBe("temp")
    expect([...region.slots.get(3)!.items.keys()]).toEqual(["notice_1", "temp"])
  })

  test("keeps the temporary key when several copies hold the collection and the response comes from another template version", async () => {
    mount("conversation_7.4c1d2e.0", "conversation_8.4c1d2e.0")

    const outbox = build(() => Promise.resolve({ ...crowded("conversation_8.4c1d2e.0"), version: "bbbbbbbb" }))
    const outcome = await outbox.submit({ url: "/messages", body: {}, into: { file: PARTIAL, name: "notices" }, values: {}, key: "temp" })

    expect(outcome.status).toBe("stale")
    expect(outcome.key).toBe("temp")
  })

  test("takes the key from the only collection when the response comes from another template version", async () => {
    mount("conversation_7.4c1d2e.0")

    const outbox = build(() =>
      Promise.resolve({
        template: PARTIAL,
        version: "bbbbbbbb",
        occurrence: "conversation_7.4c1d2e.0",
        slots: { 1: "after", 5: { items: { notice_2: {} } } },
      }),
    )

    const outcome = await outbox.submit({ url: "/messages", body: {}, into: { file: PARTIAL, name: "notices" }, values: {}, key: "temp" })
    const [region] = slots.regionsFor(PARTIAL)

    expect(outcome.status).toBe("stale")
    expect(outcome.key).toBe("notice_2")
    expect([...region.slots.get(3)!.items.keys()]).toEqual(["notice_1", "notice_2"])
  })

  test("keeps the temporary key when no optimistic row was added and the response comes from another template version", async () => {
    mount("conversation_7.4c1d2e.0", "conversation_8.4c1d2e.0")

    const outbox = build(() =>
      Promise.resolve({
        template: PARTIAL,
        version: "bbbbbbbb",
        occurrence: "conversation_8.4c1d2e.0",
        slots: { 0: { items: { message_9: {} } } },
      }),
    )

    const outcome = await outbox.submit({ url: "/messages", body: {}, into: { file: PARTIAL, index: 3 }, values: {}, key: "temp" })

    expect(outcome.status).toBe("stale")
    expect(outcome.key).toBe("temp")
  })

  test("finds the named collection again when a newer template version replaced the region before the response", async () => {
    const older = { ...PARTIAL_MANIFEST, version: "dddddddd", names: { notices: 0 } }

    document.body.innerHTML =
      `<main><!--herb-region:${PARTIAL}:dddddddd:conversation_7.4c1d2e.0-->` +
      `<ol data-herb-name="notices"><!--herb-slot:0:collection-->` +
      `<!--herb-item:0:notice_1--><li>notice</li><!--/herb-item:0-->` +
      `<!--/herb-slot:0--></ol>` +
      `<!--/herb-region:${PARTIAL}--></main>` +
      `<template data-herb-manifests>${JSON.stringify({ [`${PARTIAL}:dddddddd`]: older, [`${PARTIAL}:cccccccc`]: PARTIAL_MANIFEST })}</template>`

    slots = new Slots()
    slots.scan(document.body)

    state = new State(slots, {})
    state.adopt()

    const outbox = build(() => {
      document.querySelector("main")!.innerHTML = thread("conversation_7.4c1d2e.0")

      slots.prune()
      slots.scan(document.body)

      return Promise.resolve(crowded("conversation_7.4c1d2e.0"))
    })

    const outcome = await outbox.submit({ url: "/messages", body: {}, into: { file: PARTIAL, name: "notices" }, values: {}, key: "temp" })
    const [region] = slots.regionsFor(PARTIAL)

    expect(outcome.status).toBe("confirmed")
    expect(outcome.key).toBe("notice_2")
    expect([...region.slots.get(0)!.items.keys()]).toEqual(["message_conversation_7.4c1d2e.0"])
    expect([...region.slots.get(3)!.items.keys()]).toEqual(["notice_1", "notice_2"])
  })

  test("applies the whole response when it addresses another copy and no optimistic row could be added", async () => {
    document.body.innerHTML =
      thread("conversation_7.4c1d2e.0").replace(`<!--herb-item:3:notice_1--><li>notice</li><!--/herb-item:3-->`, "") +
      thread("conversation_8.4c1d2e.0") +
      `<template data-herb-manifests>${JSON.stringify({ [`${PARTIAL}:cccccccc`]: PARTIAL_MANIFEST })}</template>`

    slots = new Slots()
    slots.scan(document.body)

    state = new State(slots, {})
    state.adopt()

    const [origin, addressed] = slots.regionsFor(PARTIAL)

    const outbox = build(() =>
      Promise.resolve({
        ...crowded("conversation_8.4c1d2e.0"),
        slots: { 2: "after", 3: { items: { notice_2: {} } } },
      }),
    )

    const outcome = await outbox.submit({
      url: "/messages",
      body: {},
      into: { file: PARTIAL, name: "notices", occurrence: "conversation_7.4c1d2e.0" },
      values: {},
      key: "temp",
    })

    expect(outcome.status).toBe("detached")
    expect(outcome.key).toBe("temp")
    expect([...origin.slots.get(3)!.items.keys()]).toEqual([])
    expect([...addressed.slots.get(3)!.items.keys()]).toEqual(["notice_1", "notice_2"])
    expect(Array.from(document.querySelectorAll("p")).map((paragraph) => paragraph.textContent)).toEqual(["before", "after"])
  })

  test("applies the whole response and keeps the temporary key when it addresses another region", async () => {
    mount("conversation_7.4c1d2e.0", "conversation_8.4c1d2e.0")

    const outbox = build(() =>
      Promise.resolve({
        ...crowded("conversation_8.4c1d2e.0"),
        slots: { 2: "after", 3: { items: { notice_2: {} } } },
      }),
    )

    const outcome = await outbox.submit({
      url: "/messages",
      body: {},
      into: { file: PARTIAL, name: "notices", occurrence: "conversation_7.4c1d2e.0" },
      values: {},
      key: "temp",
    })

    const [origin, addressed] = slots.regionsFor(PARTIAL)

    expect(outcome.key).toBe("temp")
    expect([...origin.slots.get(3)!.items.keys()]).toEqual(["notice_1", "temp"])
    expect([...addressed.slots.get(3)!.items.keys()]).toEqual(["notice_1", "notice_2"])
    expect(Array.from(document.querySelectorAll("p")).map((paragraph) => paragraph.textContent)).toEqual(["before", "after"])
  })

  test("goes into the copy it names when it passes an occurrence", async () => {
    mount("conversation_7.4c1d2e.0", "conversation_8.4c1d2e.0")

    const outbox = build(() => new Promise(() => {}))

    outbox.submit({ url: "/messages", body: {}, into: { file: PARTIAL, name: "messages", occurrence: "conversation_8.4c1d2e.0" }, values: {} })

    expect(Array.from(document.querySelectorAll("ul")).map((list) => list.querySelectorAll("li").length)).toEqual([1, 2])
  })
})

describe("a template that declares no mutation states", () => {
  const PLAIN_FILE = "app/views/conversations/plain.html.erb"

  const PLAIN_PAGE =
    `<!--herb-region:${PLAIN_FILE}:bbbbbbbb:0-->` +
    `<ul data-herb-name="messages"><!--herb-slot:0:collection-->` +
    `<!--herb-item:0:message_1--><li id="message_1" data-herb-slot="1:attribute:id">` +
    `<span data-herb-name="body" data-herb-slot="2:child">hello</span></li><!--/herb-item:0-->` +
    `<!--/herb-slot:0--></ul>` +
    `<template data-herb-region="${PLAIN_FILE}:bbbbbbbb">` +
    `<!--herb-branch:0:item--><!--herb-item:0:--><li id="" data-herb-slot="1:attribute:id">` +
    `<span data-herb-name="body" data-herb-slot="2:child"></span></li><!--/herb-item:0-->` +
    `</template>` +
    `<!--/herb-region:${PLAIN_FILE}-->` +
    `<template data-herb-dependencies>${JSON.stringify({
      state: {},
      states: {
        [PLAIN_FILE]: {
          version: "bbbbbbbb",
          declarations: [{ name: "filter", kind: "string", default: '"all"', value: "all", scope: "region" }],
          reads: {},
          conditionals: {},
        },
      },
    })}</template>` +
    `<template data-herb-manifests>${JSON.stringify({
      [`${PLAIN_FILE}:bbbbbbbb`]: { file: PLAIN_FILE, identifier: PLAIN_FILE, version: "bbbbbbbb", names: { messages: 0, body: 2 }, parts: {}, states: null },
    })}</template>`

  test("sends the row without asking for a state the template does not have", async () => {
    const entries: { code?: string }[] = []

    ;(window as unknown as { HerbDevTools?: unknown }).HerbDevTools = {
      report(input: unknown) {
        entries.push(...(Array.isArray(input) ? input : [input]))
      },
      clear() {},
    }

    document.body.innerHTML = PLAIN_PAGE

    const plainSlots = new Slots()
    plainSlots.scan(document.body)

    const plainState = new State(plainSlots, { transport: async () => null })
    plainState.adopt()

    const plainMutations = new Outbox(plainSlots, plainState, {
      transport: async () => ({ template: PLAIN_FILE, version: "bbbbbbbb", occurrence: 0, slots: {} }) as Payload,
    })

    const result = await plainMutations.submit({
      url: "/messages",
      body: { body: "hi" },
      into: { file: PLAIN_FILE, name: "messages" },
      values: { body: "hi" },
    })

    expect(result.status).toBe("confirmed")
    expect(document.body.textContent).toContain("hi")
    expect(entries.map((entry) => entry.code)).not.toContain("herb-unknown-state")

    delete (window as unknown as { HerbDevTools?: unknown }).HerbDevTools
  })
})

  test("an optimistic insert into a marked collection runs a view transition", async () => {
    document.body.innerHTML = PAGE.replace(/<li /g, "<li data-herb-transition ")

    slots = new Slots()
    slots.scan(document.body)
    state = new State(slots)
    state.adopt()

    const doc = document as unknown as { startViewTransition?: (update: () => void) => unknown }
    const native = doc.startViewTransition
    let started = 0

    doc.startViewTransition = (update: () => void) => {
      started += 1
      update()

      return { ready: Promise.resolve(), finished: Promise.resolve(), updateCallbackDone: Promise.resolve(), skipTransition: () => {} }
    }

    try {
      let release!: (payload: Payload) => void
      const outbox = build(() => new Promise((resolve) => (release = resolve)))

      const result = outbox.submit({
        url: "/messages",
        body: { body: "typed" },
        into: { file: FILE, name: "messages" },
        values: { body: "typed" },
      })

      for (let i = 0; i < 50 && document.querySelectorAll("li").length < 2; i++) {
        await new Promise((resolve) => setTimeout(resolve, 10))
      }

      expect(document.querySelectorAll("li").length).toBe(2)

      expect(started).toBeGreaterThanOrEqual(1)

      await new Promise((resolve) => setTimeout(resolve, 10))

      release(confirmPayload("message_42", "stored"))

      const outcome = await result

      expect(outcome.status).toBe("confirmed")
    } finally {
      doc.startViewTransition = native
    }
  })

describe("which submitted forms the outbox sends", () => {
  const STATELESS_FILE = "app/views/messages/index.html.erb"

  const STATELESS_PAGE =
    `<!--herb-region:${STATELESS_FILE}:cccccccc:0-->` +
    `<ul data-herb-name="messages"><!--herb-slot:0:collection-->` +
    `<!--herb-item:0:message_1--><li id="message_1" data-herb-slot="1:attribute:id">` +
    `<span data-herb-name="body" data-herb-slot="2:child">hello</span></li><!--/herb-item:0-->` +
    `<!--/herb-slot:0--></ul>` +
    `<form action="/messages" method="post" data-herb-into="messages"><input name="message[body]" value="from the form"></form>` +
    `<template data-herb-region="${STATELESS_FILE}:cccccccc">` +
    `<!--herb-branch:0:item--><!--herb-item:0:--><li id="" data-herb-slot="1:attribute:id">` +
    `<span data-herb-name="body" data-herb-slot="2:child"></span></li><!--/herb-item:0-->` +
    `</template>` +
    `<!--/herb-region:${STATELESS_FILE}-->` +
    `<template data-herb-dependencies>${JSON.stringify({ state: {}, states: {} })}</template>` +
    `<template data-herb-manifests>${JSON.stringify({
      [`${STATELESS_FILE}:cccccccc`]: { file: STATELESS_FILE, identifier: STATELESS_FILE, version: "cccccccc", names: { messages: 0, body: 2 }, parts: {}, states: null },
    })}</template>`

  let reached: Event[]
  let entries: { code?: string; message?: string }[]

  const reach = (event: Event) => reached.push(event)

  beforeEach(() => {
    reached = []
    entries = []

    ;(window as unknown as { HerbDevTools?: unknown }).HerbDevTools = {
      report: (input: unknown) => entries.push(input as { code?: string; message?: string }),
    }

    window.addEventListener("submit", reach)
  })

  afterEach(() => {
    window.removeEventListener("submit", reach)
    delete (window as unknown as { HerbDevTools?: unknown }).HerbDevTools
  })

  function submit(form: HTMLFormElement): Event {
    const event = new Event("submit", { bubbles: true, cancelable: true })

    form.dispatchEvent(event)

    return event
  }

  function formInto(into: string, after: Element): HTMLFormElement {
    const form = document.createElement("form")

    form.action = "/messages"
    form.method = "post"
    form.setAttribute("data-herb-into", into)
    form.innerHTML = `<input name="message[body]" value="from the form">`
    after.after(form)

    return form
  }

  test("a template that declares no state still adds the row and sends the form", async () => {
    document.body.innerHTML = STATELESS_PAGE

    const statelessSlots = new Slots()
    statelessSlots.scan(document.body)

    const statelessState = new State(statelessSlots, {})
    statelessState.adopt()

    const requests: MutationRequest[] = []
    const outbox = new Outbox(statelessSlots, statelessState, {
      transport: (request) => {
        requests.push(request)

        return Promise.resolve({ template: STATELESS_FILE, version: "cccccccc", occurrence: 0, slots: { 0: { items: { message_9: { 1: "message_9", 2: "from the server" } } } } })
      },
    })

    outbox.observe(document)

    const event = submit(document.querySelector("form")!)

    expect(event.defaultPrevented).toBe(true)
    expect(reached).toEqual([])
    expect([...document.querySelectorAll("li span")].map((span) => span.textContent)).toEqual(["hello", "from the form"])

    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(requests.map((request) => [request.method, request.url])).toEqual([["POST", "/messages"]])
    expect([...document.querySelectorAll("li")].map((row) => [row.id, row.textContent])).toEqual([
      ["message_1", "hello"],
      ["message_9", "from the server"],
    ])
    expect(entries).toEqual([])

    outbox.unobserve()
  })

  test("a stateless partial inside a template that declares state sends into its own collection", async () => {
    const PARTIAL = "app/views/messages/_thread.html.erb"

    const thread =
      `<!--herb-region:${PARTIAL}:dddddddd:0-->` +
      `<ol data-herb-name="replies"><!--herb-slot:0:collection-->` +
      `<!--herb-item:0:reply_1--><li id="reply_1" data-herb-slot="1:attribute:id">` +
      `<span data-herb-name="body" data-herb-slot="2:child">first</span></li><!--/herb-item:0-->` +
      `<!--/herb-slot:0--></ol>` +
      `<form action="/replies" method="post" data-herb-into="replies"><input name="reply[body]" value="from the form"></form>` +
      `<template data-herb-region="${PARTIAL}:dddddddd">` +
      `<!--herb-branch:0:item--><!--herb-item:0:--><li id="" data-herb-slot="1:attribute:id">` +
      `<span data-herb-name="body" data-herb-slot="2:child"></span></li><!--/herb-item:0-->` +
      `</template>` +
      `<!--/herb-region:${PARTIAL}-->`

    const manifests = `<template data-herb-manifests>${JSON.stringify({
      [`${FILE}:aaaaaaaa`]: NAME_MANIFEST,
      [`${PARTIAL}:dddddddd`]: { file: PARTIAL, identifier: PARTIAL, version: "dddddddd", names: { replies: 0, body: 2 }, parts: {}, states: null },
    })}</template>`

    document.body.innerHTML = PAGE.replace("</ul>", `</ul>${thread}`).replace(MANIFEST_TAG, manifests)

    const nestedSlots = new Slots()
    nestedSlots.scan(document.body)

    const nestedState = new State(nestedSlots, {})
    nestedState.adopt()

    const requests: MutationRequest[] = []
    const outbox = new Outbox(nestedSlots, nestedState, {
      transport: (request) => {
        requests.push(request)

        return Promise.resolve({ template: PARTIAL, version: "dddddddd", occurrence: 0, slots: { 0: { items: { reply_9: { 1: "reply_9", 2: "from the server" } } } } })
      },
    })

    outbox.observe(document)

    const event = submit(document.querySelector("form")!)

    expect(event.defaultPrevented).toBe(true)
    expect(entries).toEqual([])

    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(requests.map((request) => [request.method, request.url])).toEqual([["POST", "/replies"]])
    expect([...document.querySelectorAll("ol li")].map((row) => [row.id, row.textContent])).toEqual([
      ["reply_1", "first"],
      ["reply_9", "from the server"],
    ])

    outbox.unobserve()
  })

  test("a partial with a slot of the same name still sends into the enclosing collection", async () => {
    const PARTIAL = "app/views/messages/_composer.html.erb"

    const composer =
      `<!--herb-region:${PARTIAL}:eeeeeeee:0-->` +
      `<strong data-herb-name="messages" data-herb-slot="0:child">1 message</strong>` +
      `<form action="/messages" method="post" data-herb-into="messages"><input name="message[body]" value="from the form"></form>` +
      `<!--/herb-region:${PARTIAL}-->`

    const manifests = `<template data-herb-manifests>${JSON.stringify({
      [`${FILE}:aaaaaaaa`]: NAME_MANIFEST,
      [`${PARTIAL}:eeeeeeee`]: { file: PARTIAL, identifier: PARTIAL, version: "eeeeeeee", names: { messages: 0 }, parts: {}, states: null },
    })}</template>`

    document.body.innerHTML = PAGE.replace("</ul>", `</ul>${composer}`).replace(MANIFEST_TAG, manifests)

    const nestedSlots = new Slots()
    nestedSlots.scan(document.body)

    const nestedState = new State(nestedSlots, {})
    nestedState.adopt()

    const requests: MutationRequest[] = []
    const outbox = new Outbox(nestedSlots, nestedState, {
      transport: (request) => {
        requests.push(request)

        return Promise.resolve(confirmPayload("message_9", "from the server"))
      },
    })

    outbox.observe(document)

    const event = submit(document.querySelector("form")!)

    expect(event.defaultPrevented).toBe(true)
    expect(entries).toEqual([])

    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(requests.map((request) => [request.method, request.url])).toEqual([["POST", "/messages"]])
    expect([...document.querySelectorAll("ul > li")].map((row) => row.id)).toEqual(["message_1", "message_9"])

    outbox.unobserve()
  })

  test("an empty data-herb-into leaves the submit to the browser", () => {
    const outbox = build(() => Promise.reject(new Error("must not be called")))

    outbox.observe(document)

    const form = formInto("", document.querySelector("ul")!)
    const event = submit(form)

    expect(event.defaultPrevented).toBe(false)
    expect(reached).toEqual([event])
    expect(document.querySelectorAll("li")).toHaveLength(1)
    expect(entries).toEqual([])

    outbox.unobserve()
  })

  test("a name that is no collection reports it and leaves the submit to the browser", () => {
    const outbox = build(() => Promise.reject(new Error("must not be called")))

    outbox.observe(document)

    const event = submit(formInto("missing", document.querySelector("ul")!))

    expect(event.defaultPrevented).toBe(false)
    expect(reached).toEqual([event])
    expect(document.querySelectorAll("li")).toHaveLength(1)
    expect(entries.map((entry) => entry.code)).toEqual(["herb-unknown-collection"])

    outbox.unobserve()
  })

  test("a form outside every region leaves the submit to the browser", () => {
    const outbox = build(() => Promise.reject(new Error("must not be called")))

    outbox.observe(document)

    const footer = document.createElement("footer")
    document.body.append(footer)

    const form = formInto("messages", document.querySelector("ul")!)
    footer.append(form)

    const event = submit(form)

    expect(event.defaultPrevented).toBe(false)
    expect(reached).toEqual([event])
    expect(document.querySelectorAll("li")).toHaveLength(1)
    expect(entries).toEqual([])

    outbox.unobserve()
  })
})
