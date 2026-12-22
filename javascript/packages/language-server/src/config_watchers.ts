import { pathToFileURL } from "node:url"

import { Config } from "@herb-tools/config"
import { DidChangeWatchedFilesNotification } from "vscode-languageserver/node"

import type { Connection, Disposable, FileSystemWatcher } from "vscode-languageserver/node"
import type { Capabilities } from "./capabilities"
import type { WorkspaceFolders } from "./workspace_folders"

export const CONFIG_DIRECTORY_PATTERNS = [
  Config.configPath,
  ...Config.misnamedConfigPaths,
  ".herb/rules/**/*.mjs",
  ".herb/rewriters/**/*.mjs",
]

/**
 * Clients only match the plain `**` watchers inside workspace folders, so a
 * `.herb.yml` above the workspace, and the custom rules and rewriters next to
 * it, would never report changes. Each such directory gets its own
 * registration anchored on it with a relative pattern, which clients watch
 * wherever the base is.
 */
export class ConfigWatchers {
  private readonly connection: Connection
  private readonly capabilities: Capabilities
  private readonly workspaceFolders: WorkspaceFolders

  private readonly registrations: Map<string, Promise<Disposable | null>> = new Map()
  private started = false

  constructor(connection: Connection, capabilities: Capabilities, workspaceFolders: WorkspaceFolders) {
    this.connection = connection
    this.capabilities = capabilities
    this.workspaceFolders = workspaceFolders
  }

  get enabled(): boolean {
    return this.started && this.capabilities.supportsWatchedFilesRegistration && this.capabilities.supportsRelativePatterns
  }

  get directories(): string[] {
    return [...this.registrations.keys()]
  }

  start() {
    this.started = true
  }

  sync(directories: string[]) {
    if (!this.enabled) return

    const wanted = new Set(directories.filter(directory => !this.workspaceFolders.containsPath(directory)))

    for (const [directory, registration] of this.registrations) {
      if (wanted.has(directory)) continue

      this.registrations.delete(directory)
      registration.then(disposable => disposable?.dispose())
    }

    for (const directory of wanted) {
      if (this.registrations.has(directory)) continue

      this.connection.console.log(`[Watcher] Watching config directory outside the workspace: ${directory}`)
      this.register(directory)
    }
  }

  private register(directory: string) {
    const registration: Promise<Disposable | null> = this.connection.client.register(DidChangeWatchedFilesNotification.type, {
      watchers: watchersFor(directory),
    }).catch(error => {
      this.connection.console.warn(`[Registration] Client declined watching ${directory}: ${error.message}`)

      if (this.registrations.get(directory) === registration) this.registrations.delete(directory)

      return null
    })

    this.registrations.set(directory, registration)
  }
}

export function watchersFor(directory: string): FileSystemWatcher[] {
  const baseUri = pathToFileURL(directory).toString()

  return CONFIG_DIRECTORY_PATTERNS.map(pattern => ({ globPattern: { baseUri, pattern } }))
}
