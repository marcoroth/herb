import { DEV_SERVER_ORIGIN } from "../src/dev-server/diagnostics"

import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { stripAnsiColors } from "@herb-tools/highlighter"
import { diagnosticsFromError, diagnosticsFromBrokenFile } from "../src/dev-server/diagnostics"

import { HerbClient } from "../src/dev-server/client"
import { RuntimePanel } from "../src/runtime/panel"

import type { BrokenFile, ErrorMessage, WelcomeMessage } from "../src/dev-server/types"

let panels: RuntimePanel[] = []

beforeEach(() => {
  document.body.innerHTML = ""
  sessionStorage.clear()
  panels = []
})

afterEach(() => {
  panels.forEach(panel => panel.destroy())

  document.body.innerHTML = ""
  sessionStorage.clear()
})

function createPanel() {
  const panel = new RuntimePanel()

  panels.push(panel)

  return panel
}

async function waitFor<T>(read: () => T | null, what: string): Promise<T> {
  const deadline = Date.now() + 30000

  while (Date.now() < deadline) {
    const found = read()

    if (found !== null) {
      return found
    }

    await new Promise(resolve => setTimeout(resolve, 25))
  }

  throw new Error(`Timed out waiting for ${what}`)
}

function errorMessage(overrides: Partial<ErrorMessage["errors"][number]> = {}): ErrorMessage {
  return {
    type: "error",
    file: "app/views/posts/index.html.erb",
    errors: [
      {
        name: "missing-closing-tag",
        message: "Opening tag `<form>` has no matching closing tag.",
        line: 2,
        column: 2,
        ...overrides,
      },
    ],
  } as ErrorMessage
}

describe("diagnostics from a dev server error", () => {
  test("counts the column from one, the way the payload does", () => {
    const [diagnostic] = diagnosticsFromError(errorMessage({ column: 2 }))

    expect(diagnostic.location?.start.column).toBe(3)
    expect(diagnostic.location?.start.line).toBe(2)
  })

  test("keeps a column of zero on the page instead of dropping below one", () => {
    const [diagnostic] = diagnosticsFromError(errorMessage({ column: 0 }))

    expect(diagnostic.location?.start.column).toBe(1)
  })

  test("names the file as the template so cards group by it", () => {
    const [diagnostic] = diagnosticsFromError(errorMessage())

    expect(diagnostic.template).toBe("app/views/posts/index.html.erb")
  })

  test("asks for a dismissible screen, since the page on screen still works", () => {
    const [diagnostic] = diagnosticsFromError(errorMessage())

    expect(diagnostic.overlay).toBe("dismissible")
    expect(diagnostic.phase).toBe("compile")
    expect(diagnostic.severity).toBe("error")
  })

  test("names whoever found it, not the road it took here", () => {
    const message = errorMessage()

    message.errors[0].origin = "Herb Parser"
    message.errors[0].code = "missing-closing-tag"
    message.errors[0].suggestion = "Close the `<form>` before the `</div>`."

    const [diagnostic] = diagnosticsFromError(message)

    expect(diagnostic.origin).toBe("Herb Parser")
    expect(diagnostic.code).toBe("missing-closing-tag")
    expect(diagnostic.suggestion).toBe("Close the `<form>` before the `</div>`.")
  })

  test("falls back to the dev server when it did not say who found it", () => {
    const [diagnostic] = diagnosticsFromError(errorMessage())

    expect(diagnostic.origin).toBe(DEV_SERVER_ORIGIN)
    expect(diagnostic.code).toBe("missing-closing-tag")
  })

  test("leaves the suggestion off when there is none", () => {
    const [diagnostic] = diagnosticsFromError(errorMessage())

    expect("suggestion" in diagnostic).toBe(false)
  })

  test("carries the source the server sent, so the panel can draw a frame", () => {
    const message = errorMessage()

    message.source = "<div>\n  <form>\n</div>\n"

    const [diagnostic] = diagnosticsFromError(message)

    expect(diagnostic.source).toBe("<div>\n  <form>\n</div>\n")
  })

  test("leaves the source off when the server sent none", () => {
    const [diagnostic] = diagnosticsFromError(errorMessage())

    expect("source" in diagnostic).toBe(false)
  })

  test("carries every error the message holds", () => {
    const message = errorMessage()

    message.errors.push({ name: "second", message: "another", line: 9, column: 4 })

    expect(diagnosticsFromError(message)).toHaveLength(2)
  })
})

describe("templates the server says were already broken", () => {
  function collectingSink() {
    const reported: Array<[string, number]> = []
    const calls: string[] = []

    return {
      reported,
      calls,
      sink: {
        report: (file: string, diagnostics: unknown[]) => {
          reported.push([file, diagnostics.length])
          calls.push(`report ${file}`)
        },
        clear: (file: string) => {
          calls.push(`clear ${file}`)
        },
        clearAll: () => {},
      },
    }
  }

  function welcome(broken?: BrokenFile[], instance?: string): WelcomeMessage {
    return {
      type: "welcome",
      project: "/app",
      ...(instance === undefined ? {} : { instance }),
      ...(broken === undefined ? {} : { broken_files: broken }),
    } as WelcomeMessage
  }

  test("reports one diagnostic for every template the welcome names", () => {
    const { reported, sink } = collectingSink()
    const client = new HerbClient({ diagnostics: () => sink })

    const errors = errorMessage().errors

    client["handleWelcome"](welcome([{ file: "a.html.erb", errors }, { file: "b.html.erb", errors }]))

    expect(reported).toEqual([["a.html.erb", 1], ["b.html.erb", 1]])
  })

  test("reports nothing when the project has nothing broken", () => {
    const { reported, sink } = collectingSink()
    const client = new HerbClient({ diagnostics: () => sink })

    client["handleWelcome"](welcome([]))

    expect(reported).toEqual([])
  })

  test("reports nothing when the server is old enough not to say", () => {
    const { reported, sink } = collectingSink()
    const client = new HerbClient({ diagnostics: () => sink })

    client["handleWelcome"](welcome())

    expect(reported).toEqual([])
  })

  test("a reconnect to the same server clears the templates its welcome no longer names", () => {
    const { calls, sink } = collectingSink()
    const client = new HerbClient({ diagnostics: () => sink })
    const errors = errorMessage().errors

    client["handleWelcome"](welcome([{ file: "a.html.erb", errors }, { file: "b.html.erb", errors }], "one"))
    client["handleWelcome"](welcome([{ file: "a.html.erb", errors }], "one"))

    expect(calls).toEqual(["report a.html.erb", "report b.html.erb", "clear b.html.erb", "report a.html.erb"])
  })

  test("a reconnect to the same server clears a template a schema reported", () => {
    const { calls, sink } = collectingSink()
    const client = new HerbClient({ diagnostics: () => sink })
    const diagnostics = [{ template: "c.html.erb", message: "slot outside a region", severity: "error" as const }]

    client["handleWelcome"](welcome([], "one"))
    client["handleSchema"]({ type: "schema", file: "c.html.erb", diagnostics } as never)
    client["handleWelcome"](welcome([], "one"))

    expect(calls).toEqual(["report c.html.erb", "clear c.html.erb"])
  })

  test("a reconnect to the same server leaves reports the client did not make alone", () => {
    const { calls, sink } = collectingSink()
    const client = new HerbClient({ diagnostics: () => sink })

    client["handleWelcome"](welcome([], "one"))
    sink.report("herb-dev-server-capability-statics", [{}])
    client["handleWelcome"](welcome([], "one"))

    expect(calls).toEqual(["report herb-dev-server-capability-statics"])
  })

  test("a welcome from a restarted server keeps earlier reports", () => {
    const { calls, sink } = collectingSink()
    const client = new HerbClient({ diagnostics: () => sink })

    client["handleWelcome"](welcome([], "one"))
    client["handleWelcome"](welcome([], "two"))

    expect(calls).toEqual([])
  })

  test("a second welcome from a restarted server keeps the earlier server's reports", () => {
    const { calls, sink } = collectingSink()
    const client = new HerbClient({ diagnostics: () => sink })

    client["handleWelcome"](welcome([{ file: "a.html.erb", errors: errorMessage().errors }], "one"))
    client["handleWelcome"](welcome([], "two"))
    client["handleWelcome"](welcome([], "two"))

    expect(calls).toEqual(["report a.html.erb"])
  })

  test("a welcome without an instance keeps earlier reports", () => {
    const { calls, sink } = collectingSink()
    const client = new HerbClient({ diagnostics: () => sink })

    client["handleWelcome"](welcome([]))
    client["handleWelcome"](welcome([]))

    expect(calls).toEqual([])
  })

  test("a welcome without a snapshot keeps earlier reports", () => {
    const { calls, sink } = collectingSink()
    const client = new HerbClient({ diagnostics: () => sink })

    client["handleWelcome"](welcome(undefined, "one"))
    client["handleWelcome"](welcome(undefined, "one"))

    expect(calls).toEqual([])
  })

  test("turns a parse failure into the same diagnostics a live error would", () => {
    const message = errorMessage()
    const broken = { file: message.file, source: "<div>\n  <form>\n</div>\n", errors: message.errors }

    expect(diagnosticsFromBrokenFile(broken)).toEqual(diagnosticsFromError({ ...message, source: broken.source }))
  })

  test("passes a compiled template's diagnostics through untouched", () => {
    const diagnostics = [{ template: "b.html.erb", message: "slot outside a region", severity: "error" as const }]

    expect(diagnosticsFromBrokenFile({ file: "b.html.erb", diagnostics })).toEqual(diagnostics)
  })

  test("reports nothing for an entry carrying neither errors nor diagnostics", () => {
    expect(diagnosticsFromBrokenFile({ file: "a.html.erb" })).toEqual([])
  })

  test("opens a card with the real error, not a placeholder", () => {
    const panel = createPanel()
    const message = errorMessage()

    panel.report(diagnosticsFromBrokenFile({ file: message.file, source: "<div>\n  <form>\n</div>\n", errors: message.errors }))

    const card = document.querySelector(".herb-dev-tools-card")?.textContent

    expect(card).toContain("missing-closing-tag")
    expect(card).toContain("has no matching closing tag")

    panel.clear(DEV_SERVER_ORIGIN)

    expect(document.querySelector(".herb-dev-tools-card")).toBeNull()
  })
})

describe("a dev server error in the panel", () => {
  test("opens a dismissible screen and clears again by origin", () => {
    const panel = createPanel()

    panel.report(diagnosticsFromError(errorMessage()))

    expect(document.querySelector(".herb-dev-tools-overlay-focused")).not.toBeNull()
    expect(document.querySelector(".herb-dev-tools-card")?.textContent).toContain("missing-closing-tag")

    panel.clear(DEV_SERVER_ORIGIN)

    expect(document.querySelector(".herb-dev-tools-card")).toBeNull()
  })

  test("is cleared by what was reported, since it no longer answers to the dev server's name", () => {
    const panel = createPanel()
    const message = errorMessage()

    message.errors[0].origin = "Herb Parser"

    const handle = panel.report(diagnosticsFromError(message))

    expect(document.querySelector(".herb-dev-tools-card")).not.toBeNull()

    panel.clear(DEV_SERVER_ORIGIN)

    expect(document.querySelector(".herb-dev-tools-card")).not.toBeNull()

    handle.dismiss()

    expect(document.querySelector(".herb-dev-tools-card")).toBeNull()
  })

  test("renders a highlighted excerpt from the source the server sent", async () => {
    const panel = createPanel()
    const message = errorMessage()

    message.source = "<div>\n  <form>\n</div>\n"

    panel.report(diagnosticsFromError(message))

    const excerpt = await waitFor(
      () => document.querySelector(".herb-dev-tools-excerpt herb-ansi") as HTMLElement | null,
      "the excerpt to hydrate",
    )

    expect(stripAnsiColors(excerpt.textContent ?? "")).toContain("<form>")
  })

  test("shows the dev server connection on a blocking screen, not only in the badge", async () => {
    const panel = createPanel()

    panel.report(diagnosticsFromError(errorMessage()).map(diagnostic => ({ ...diagnostic, overlay: "blocking" as const })))

    const dot = document.querySelector(".herb-dev-tools-connection-dot") as HTMLElement | null
    const status = document.querySelector(".herb-dev-tools-connection-status") as HTMLElement | null

    expect(dot).not.toBeNull()
    expect(status).not.toBeNull()
    expect(status!.textContent).toBe("Dev Server")
  })

  test("leaves it off a dismissible overlay, where the page underneath still works", () => {
    const panel = createPanel()

    panel.report(diagnosticsFromError(errorMessage()))

    expect(document.querySelector(".herb-dev-tools-connection-dot")).toBeNull()
  })

  test("keeps that indicator through a re-render, since the panel rewrites its own header", () => {
    const panel = createPanel()

    panel.report(diagnosticsFromError(errorMessage()).map(diagnostic => ({ ...diagnostic, overlay: "blocking" as const })))
    panel.report(diagnosticsFromError(errorMessage({ line: 9 })).map(diagnostic => ({ ...diagnostic, overlay: "blocking" as const })))

    expect(document.querySelectorAll(".herb-dev-tools-connection-dot")).toHaveLength(1)
  })

  test("a schema with no diagnostics clears exactly the file it names", () => {
    const files: Array<[string, number]> = []
    const sink = {
      report: (file: string, diagnostics: unknown[]) => {
        files.push([file, diagnostics.length])
      },
      clear: () => {},
      clearAll: () => {},
    }

    const client = new HerbClient({ diagnostics: () => sink })

    client["handleSchema"]({
      type: "schema",
      file: "app/views/posts/index.html.erb",
      mode: "client",
      version: { from: "a", to: "b" },
      manifest: null,
      static_markup: null,
      statics: null,
      remap: null,
      diagnostics: [],
      source: null,
    })

    expect(files).toEqual([["app/views/posts/index.html.erb", 0]])
  })

  test("renders no excerpt when the server sent no source", () => {
    const panel = createPanel()

    panel.report(diagnosticsFromError(errorMessage()))

    expect(document.querySelector(".herb-dev-tools-excerpt")).toBeNull()
  })
})
