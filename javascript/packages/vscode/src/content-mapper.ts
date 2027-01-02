import * as vscode from "vscode"

import contentMapperPackage from "@herb-tools/ts-content-mapper/package.json"

import type { Client } from "./client"

const TYPESCRIPT_EXTENSION = "TypeScriptTeam.native-preview"
const CONTENT_MAPPER_DIRECTORY = ["dist", "content-mapper"]

/**
 * TypeScript offers these for every file it checks. The Herb language server provides them
 * for templates, so TypeScript only reports errors there.
 */
const HERB_FEATURES = [
  "textDocument/completion",
  "textDocument/documentHighlight",
  "textDocument/documentSymbol",
  "textDocument/foldingRange",
  "textDocument/formatting",
  "textDocument/hover",
  "textDocument/inlayHint",
  "textDocument/onTypeFormatting",
  "textDocument/rangeFormatting",
  "textDocument/selectionRange",
]

/**
 * https://www.typescriptlang.org/docs/handbook/content-mappers/implementation.html
 */
export interface ContentMapperContribution {
  extensions: string[]
  inferredProjectContribution: {
    manifest: {
      name: string
      version: string
      exec: string[]
      cwd: vscode.Uri
    }
  }
}

export interface LspRequest {
  params: { textDocument: { uri: string } }
}

export type LspMiddleware = (result: unknown, request: LspRequest) => unknown

export interface TypeScriptAPI {
  onLanguageServerInitialized?: vscode.Event<unknown>
  registerContentMappers?(contributorId: string, contributions: ContentMapperContribution[]): vscode.Disposable
  registerLspMiddleware?(method: string, middleware: LspMiddleware): vscode.Disposable
}

export type TypeScriptExtension = Pick<vscode.Extension<TypeScriptAPI | undefined>, "activate">

const { name, version, typescript: { contentMapper: { extensions } } } = contentMapperPackage

export function contentMapperContribution(extensionUri: vscode.Uri): ContentMapperContribution {
  const directory = vscode.Uri.joinPath(extensionUri, ...CONTENT_MAPPER_DIRECTORY)
  const server = vscode.Uri.joinPath(directory, "server.js").fsPath
  const elements = vscode.Uri.joinPath(directory, "elements.js").fsPath.replaceAll("\\", "/")

  return {
    extensions,
    inferredProjectContribution: {
      manifest: {
        name,
        version,
        exec: [process.execPath, server, "--elements-module", elements],
        cwd: directory,
      },
    },
  }
}

export function isContentMapped(document: Pick<vscode.TextDocument, "uri">): boolean {
  const path = document.uri.path.toLowerCase()

  return document.uri.scheme === "file" && extensions.some(extension => path.endsWith(extension))
}

function dropTemplateResult(result: unknown, { params }: LspRequest): unknown {
  return isContentMapped({ uri: vscode.Uri.parse(params.textDocument.uri) }) ? null : result
}

/**
 * Registers the content mapper with the TypeScript 7 extension, which only
 * starts on its own once a JavaScript or TypeScript file is opened.
 */
export class ContentMapperRegistration implements vscode.Disposable {
  private readonly context: Pick<vscode.ExtensionContext, "extension" | "extensionUri">
  private readonly client: Pick<Client, "registerOnTypeFormatting">
  private readonly findTypeScript: () => TypeScriptExtension | undefined
  private onTypeFormatting: vscode.Disposable | undefined
  private onTypeFormattingOutdated = true
  private registration: Promise<vscode.Disposable | undefined> | undefined

  constructor(
    context: Pick<vscode.ExtensionContext, "extension" | "extensionUri">,
    client: Pick<Client, "registerOnTypeFormatting">,
    findTypeScript: () => TypeScriptExtension | undefined = () => vscode.extensions.getExtension(TYPESCRIPT_EXTENSION),
  ) {
    this.context = context
    this.client = client
    this.findTypeScript = findTypeScript
  }

  async registerFor(documents: readonly Pick<vscode.TextDocument, "uri">[]): Promise<void> {
    if (!documents.some(isContentMapped)) return

    this.onTypeFormattingOutdated = true

    if (this.registration) return

    const typescript = this.findTypeScript()

    if (!typescript) return

    this.registration = this.register(typescript)

    await this.registration
  }

  async dispose(): Promise<void> {
    const registration = await this.registration

    registration?.dispose()
  }

  /**
   * TypeScript has registered itself for templates by the time it reports errors in one.
   * Registering on every report would drop the request for a character typed at that moment.
   */
  private readonly keepFormattingWhileTyping: LspMiddleware = (result, { params }) => {
    if (this.onTypeFormattingOutdated && isContentMapped({ uri: vscode.Uri.parse(params.textDocument.uri) })) {
      this.onTypeFormattingOutdated = false
      this.onTypeFormatting?.dispose()
      this.onTypeFormatting = this.client.registerOnTypeFormatting(extensions.map(extension => `**/*${extension}`))
    }

    return result
  }

  private async register(typescript: TypeScriptExtension): Promise<vscode.Disposable | undefined> {
    try {
      const api = await typescript.activate()

      if (!api?.registerContentMappers) return undefined

      return vscode.Disposable.from(...[
        ...HERB_FEATURES.map(feature => api.registerLspMiddleware?.(feature, dropTemplateResult)),
        api.registerLspMiddleware?.("textDocument/diagnostic", this.keepFormattingWhileTyping),
        api.onLanguageServerInitialized?.(() => { this.onTypeFormattingOutdated = true }),
        new vscode.Disposable(() => this.onTypeFormatting?.dispose()),
        api.registerContentMappers(this.context.extension.id, [contentMapperContribution(this.context.extensionUri)]),
      ].filter(disposable => disposable !== undefined))
    } catch (error) {
      console.error("Herb could not register its TypeScript content mapper:", error)

      return undefined
    }
  }
}

export function registerContentMapper(context: vscode.ExtensionContext, client: Client): void {
  const registration = new ContentMapperRegistration(context, client)

  context.subscriptions.push(
    registration,
    vscode.workspace.onDidOpenTextDocument(document => registration.registerFor([document])),
    vscode.extensions.onDidChange(() => registration.registerFor(vscode.workspace.textDocuments)),
  )

  void registration.registerFor(vscode.workspace.textDocuments)
}
