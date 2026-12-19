import { describe, expect, test, vi } from "vitest"

import { DidChangeWatchedFilesNotification } from "vscode-languageserver/node"

import { ConfigWatchers, watchersFor } from "../src/config_watchers"
import { Capabilities } from "../src/capabilities"
import { WorkspaceFolders } from "../src/workspace_folders"

import type { ClientCapabilities, Connection, InitializeParams } from "vscode-languageserver/node"

const WATCHED_FILES_WITH_RELATIVE_PATTERNS: ClientCapabilities = {
  workspace: { didChangeWatchedFiles: { dynamicRegistration: true, relativePatternSupport: true } },
}

function setup(clientCapabilities: ClientCapabilities = WATCHED_FILES_WITH_RELATIVE_PATTERNS, folderUris = ["file:///mono/app"]) {
  const dispose = vi.fn()
  const register = vi.fn(async (..._args: unknown[]) => ({ dispose }))

  const connection = {
    console: { log: vi.fn(), warn: vi.fn(), error: vi.fn() },
    client: { register },
  } as unknown as Connection

  const params = {
    processId: null,
    rootUri: null,
    capabilities: clientCapabilities,
    workspaceFolders: folderUris.map(uri => ({ uri, name: uri })),
  } as unknown as InitializeParams

  const folders = new WorkspaceFolders(params)
  const watchers = new ConfigWatchers(connection, new Capabilities(params), folders)

  watchers.start()

  return { watchers, folders, register, dispose, connection }
}

describe("ConfigWatchers", () => {
  test("watchersFor anchors the config, rule and rewriter patterns on the directory", () => {
    expect(watchersFor("/mono")).toEqual([
      { globPattern: { baseUri: "file:///mono", pattern: ".herb.yml" } },
      { globPattern: { baseUri: "file:///mono", pattern: ".herb.yaml" } },
      { globPattern: { baseUri: "file:///mono", pattern: "herb.yml" } },
      { globPattern: { baseUri: "file:///mono", pattern: "herb.yaml" } },
      { globPattern: { baseUri: "file:///mono", pattern: ".herb/rules/**/*.mjs" } },
      { globPattern: { baseUri: "file:///mono", pattern: ".herb/rewriters/**/*.mjs" } },
    ])
  })

  test("watchersFor encodes the directory as a file URI", () => {
    expect(watchersFor("/my projects/mono")[0].globPattern).toEqual({ baseUri: "file:///my%20projects/mono", pattern: ".herb.yml" })
  })

  test("registers a config directory above the workspace folder", () => {
    const { watchers, register } = setup()

    watchers.sync(["/mono/app", "/mono"])

    expect(watchers.directories).toEqual(["/mono"])
    expect(register.mock.calls).toEqual([
      [DidChangeWatchedFilesNotification.type, { watchers: watchersFor("/mono") }],
    ])
  })

  test("skips directories inside a workspace folder", () => {
    const { watchers, register } = setup()

    watchers.sync(["/mono/app", "/mono/app/nested"])

    expect(watchers.directories).toEqual([])
    expect(register).not.toHaveBeenCalled()
  })

  test("skips directories inside any of several workspace folders", () => {
    const { watchers, register } = setup(WATCHED_FILES_WITH_RELATIVE_PATTERNS, ["file:///mono/app", "file:///mono"])

    watchers.sync(["/mono"])

    expect(watchers.directories).toEqual([])
    expect(register).not.toHaveBeenCalled()
  })

  test("registers each directory once across syncs", () => {
    const { watchers, register } = setup()

    watchers.sync(["/mono", "/mono"])
    watchers.sync(["/mono"])

    expect(register).toHaveBeenCalledTimes(1)
  })

  test("re-registers when the config directory changes", async () => {
    const { watchers, register, dispose } = setup()

    watchers.sync(["/mono"])
    watchers.sync(["/"])

    await vi.waitFor(() => expect(dispose).toHaveBeenCalledTimes(1))

    expect(watchers.directories).toEqual(["/"])
    expect(register.mock.calls.map(call => call[1])).toEqual([
      { watchers: watchersFor("/mono") },
      { watchers: watchersFor("/") },
    ])
  })

  test("disposes the registration once no project uses the directory", async () => {
    const { watchers, dispose } = setup()

    watchers.sync(["/mono"])
    watchers.sync([])

    await vi.waitFor(() => expect(dispose).toHaveBeenCalledTimes(1))

    expect(watchers.directories).toEqual([])
  })

  test("drops a directory once a workspace folder covers it", async () => {
    const { watchers, folders, dispose } = setup()

    watchers.sync(["/mono"])

    folders.update({ added: [{ uri: "file:///mono", name: "mono" }], removed: [] })

    watchers.sync(["/mono"])

    await vi.waitFor(() => expect(dispose).toHaveBeenCalledTimes(1))

    expect(watchers.directories).toEqual([])
  })

  test("retries a directory the client declined on the next sync", async () => {
    const { watchers, register, connection } = setup()

    register.mockRejectedValueOnce(new Error("declined"))

    watchers.sync(["/mono"])

    await vi.waitFor(() => expect(watchers.directories).toEqual([]))

    expect(connection.console.warn).toHaveBeenCalledWith("[Registration] Client declined watching /mono: declined")

    watchers.sync(["/mono"])

    expect(watchers.directories).toEqual(["/mono"])
    expect(register).toHaveBeenCalledTimes(2)
  })

  test("keeps a newer registration when an older declined one settles", async () => {
    const { watchers, register, dispose } = setup()

    let decline: (error: Error) => void = () => {}
    register.mockImplementationOnce(() => new Promise((_resolve, reject) => { decline = reject }))

    watchers.sync(["/mono"])
    watchers.sync([])
    watchers.sync(["/mono"])

    decline(new Error("declined"))

    await vi.waitFor(() => expect(register).toHaveBeenCalledTimes(2))
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(watchers.directories).toEqual(["/mono"])
    expect(dispose).not.toHaveBeenCalled()
  })

  test("does nothing without relative pattern support", () => {
    const { watchers, register } = setup({ workspace: { didChangeWatchedFiles: { dynamicRegistration: true } } })

    watchers.sync(["/mono"])

    expect(watchers.enabled).toBe(false)
    expect(register).not.toHaveBeenCalled()
  })

  test("does nothing without dynamic registration", () => {
    const { watchers, register } = setup({ workspace: { didChangeWatchedFiles: { relativePatternSupport: true } } })

    watchers.sync(["/mono"])

    expect(watchers.enabled).toBe(false)
    expect(register).not.toHaveBeenCalled()
  })

  test("does nothing before the client is initialized", () => {
    const register = vi.fn()
    const connection = { console: { log: vi.fn() }, client: { register } } as unknown as Connection
    const params = { processId: null, rootUri: "file:///mono/app", capabilities: WATCHED_FILES_WITH_RELATIVE_PATTERNS } as unknown as InitializeParams
    const watchers = new ConfigWatchers(connection, new Capabilities(params), new WorkspaceFolders(params))

    watchers.sync(["/mono"])

    expect(watchers.enabled).toBe(false)
    expect(register).not.toHaveBeenCalled()
  })
})
