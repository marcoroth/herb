import { afterEach, beforeEach, expect, test } from "vitest"

import { HerbDevTools } from "../src/herb-dev-tools"
import { HerbClient } from "../src/dev-server/client"

import type { SchemaMessage, WelcomeMessage } from "../src/dev-server/types"

beforeEach(() => {
  document.body.innerHTML = ""
  sessionStorage.clear()
})

afterEach(() => {
  document.body.innerHTML = ""
  sessionStorage.clear()
})

const WIRE_DIAGNOSTIC = {
  template: "app/views/chat/show.html.erb",
  message: "`draft.reverse.upcase` computes with a state. The client cannot evaluate Ruby.",
  code: "slots-read",
  severity: "error",
  kind: "diagnostic",
  origin: "Herb Compiler",
  location: { start: { line: 3, column: 4 }, end: { line: 3, column: 31 } },
  phase: "compile",
}

function schema(diagnostics: unknown[]): SchemaMessage {
  return {
    type: "schema",
    file: "app/views/chat/show.html.erb",
    mode: "client",
    version: { from: "a", to: "b" },
    manifest: null,
    static_markup: null,
    statics: null,
    remap: null,
    diagnostics: diagnostics as SchemaMessage["diagnostics"],
    source: "<p><%= draft.reverse.upcase %></p>",
  }
}

test("a schema push sweeps stale page-injected cards for its template but spares live sources", () => {
  const devTools = HerbDevTools.start({ devServer: false, overlay: false })

  expect(devTools).not.toBeNull()

  try {
    devTools!.report([
      { ...WIRE_DIAGNOSTIC, message: "stale finding from the page load" } as never,
      {
        template: "app/views/chat/show.html.erb",
        message: "browser lint finding that must survive",
        severity: "warning",
        origin: "Herb Linter (Rendered Page)",
      } as never,
      { ...WIRE_DIAGNOSTIC, template: "app/views/other.html.erb", message: "other file, untouched" } as never,
    ])

    const sink = (devTools as unknown as { diagnosticSink(): { report(file: string, d: unknown[]): void } }).diagnosticSink()
    const client = new HerbClient({ diagnostics: () => sink as never })

    client["handleSchema"](schema([]))

    expect(document.body.textContent).not.toContain("stale finding from the page load")
    expect(document.body.textContent).toContain("browser lint finding that must survive")
    expect(document.body.textContent).toContain("other file, untouched")
  } finally {
    devTools?.stop()
  }
})

test("a pushed slots-read diagnostic reaches the panel and clears on the next clean schema", () => {
  const devTools = HerbDevTools.start({ devServer: false, overlay: false })

  expect(devTools).not.toBeNull()

  try {
    const sink = (devTools as unknown as { diagnosticSink(): { report(file: string, d: unknown[]): void } }).diagnosticSink()
    const client = new HerbClient({ diagnostics: () => sink as never })

    client["handleSchema"](schema([WIRE_DIAGNOSTIC]))

    expect(document.body.textContent).toContain("slots-read")
    expect(document.body.textContent).toContain("computes with a state")

    client["handleSchema"](schema([]))

    expect(document.body.textContent).not.toContain("slots-read")
  } finally {
    devTools?.stop()
  }
})

test("a reconnect whose welcome no longer names a template removes its card", () => {
  const devTools = HerbDevTools.start({ devServer: false, overlay: false })

  expect(devTools).not.toBeNull()

  try {
    const internals = devTools as unknown as { panel: { diagnosticCount: number }, diagnosticSink(): unknown }
    const client = new HerbClient({ diagnostics: () => internals.diagnosticSink() as never })
    const welcome = (broken_files: WelcomeMessage["broken_files"]) => ({ type: "welcome", project: "/app", instance: "one", broken_files }) as WelcomeMessage

    client["handleWelcome"](welcome([{ file: WIRE_DIAGNOSTIC.template, diagnostics: [WIRE_DIAGNOSTIC] as never }]))

    expect(internals.panel.diagnosticCount).toBe(1)

    client["handleWelcome"](welcome([]))

    expect(internals.panel.diagnosticCount).toBe(0)
  } finally {
    devTools?.stop()
  }
})

test("a cleared Dev server card leaves a later local card with the same key alone", () => {
  const devTools = HerbDevTools.start({ devServer: false, overlay: false })

  expect(devTools).not.toBeNull()

  try {
    const internals = devTools as unknown as { panel: { diagnosticCount: number }, diagnosticSink(): unknown }
    const client = new HerbClient({ diagnostics: () => internals.diagnosticSink() as never })
    const welcome = (broken_files: WelcomeMessage["broken_files"]) => ({ type: "welcome", project: "/app", instance: "one", broken_files }) as WelcomeMessage

    client["handleWelcome"](welcome([{ file: WIRE_DIAGNOSTIC.template, diagnostics: [WIRE_DIAGNOSTIC] as never }]))
    devTools!.clear()
    devTools!.report({ ...WIRE_DIAGNOSTIC, origin: "Herb Linter (Rendered Page)" } as never)
    client["handleWelcome"](welcome([]))

    expect(internals.panel.diagnosticCount).toBe(1)
  } finally {
    devTools?.stop()
  }
})

test("a reconnect to the same server keeps the hot reload hints and refresh failures", () => {
  const devTools = HerbDevTools.start({ devServer: false, overlay: false })

  expect(devTools).not.toBeNull()

  try {
    const internals = devTools as unknown as { panel: { diagnosticCount: number }, diagnosticSink(): { report(file: string, d: unknown[]): void } }
    const client = new HerbClient({ diagnostics: () => internals.diagnosticSink() as never })
    const welcome = { type: "welcome", project: "/app", instance: "one", broken_files: [] } as WelcomeMessage

    client["handleWelcome"](welcome)
    internals.diagnosticSink().report("herb-dev-server-capability-statics", [{ template: "(this page)", message: "hint", severity: "hint", origin: "Herb Dev Server" }])
    internals.diagnosticSink().report("app/views/posts/index.html.erb", [{ template: "app/views/posts/index.html.erb", message: "the server answered 500", severity: "error", origin: "Herb Dev Server" }])
    client["handleWelcome"](welcome)

    expect(internals.panel.diagnosticCount).toBe(2)
  } finally {
    devTools?.stop()
  }
})

test("a reconnect to the same server keeps a refresh failure that replaced the client's report", () => {
  const devTools = HerbDevTools.start({ devServer: false, overlay: false })

  expect(devTools).not.toBeNull()

  try {
    const internals = devTools as unknown as { panel: { diagnosticCount: number }, diagnosticSink(): { report(file: string, d: unknown[]): void } }
    const client = new HerbClient({ diagnostics: () => internals.diagnosticSink() as never })
    const welcome = (broken_files: WelcomeMessage["broken_files"]) => ({ type: "welcome", project: "/app", instance: "one", broken_files }) as WelcomeMessage

    client["handleWelcome"](welcome([{ file: WIRE_DIAGNOSTIC.template, diagnostics: [WIRE_DIAGNOSTIC] as never }]))
    internals.diagnosticSink().report(WIRE_DIAGNOSTIC.template, [{ template: WIRE_DIAGNOSTIC.template, message: "the server answered 500", severity: "error", origin: "Herb Dev Server" }])
    client["handleWelcome"](welcome([]))

    expect(internals.panel.diagnosticCount).toBe(1)
  } finally {
    devTools?.stop()
  }
})
