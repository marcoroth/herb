import {
  createConnection,
  ProposedFeatures,
  InitializeParams,
  DidChangeConfigurationNotification,
  DidChangeWatchedFilesNotification,
  TextDocumentSyncKind,
  TextDocumentSaveReason,
  InitializeResult,
  Connection,
  DocumentFormattingParams,
  DocumentRangeFormattingParams,
  DocumentOnTypeFormattingParams,
  CodeActionParams,
  CodeActionKind,
  FoldingRangeParams,
  DocumentHighlightParams,
  SelectionRangeParams,
  InlayHint,
  InlayHintParams,
  DocumentSymbolParams,
  HoverParams,
  CompletionParams,
  DefinitionParams,
  ReferenceParams,
  TextDocumentIdentifier,
  OptionalVersionedTextDocumentIdentifier,
  Range,
  FileChangeType,
  ExecuteCommandParams,
} from "vscode-languageserver/node"

import { Session } from "./session"
import { PersonalHerbSettings } from "./user_settings"
import { Config } from "@herb-tools/config"
import { isPartialPath } from "@herb-tools/analysis"
import { isConfigDocument, isPathInside } from "./utils"
import { OPEN_DOCUMENT_COMMAND, SERVER_COMMANDS } from "./commands"
import { serverVersion } from "./build_info"
import { ON_TYPE_FORMATTING_OPTIONS } from "./on_type_formatting"

import type { FileEvent } from "vscode-languageserver/node"
import type { ExtractToPartialResult } from "@herb-tools/language-service"
import { DefinitionProvider, pathFromUri } from "@herb-tools/language-service"

export class Server {
  private session!: Session
  private connection: Connection

  constructor() {
    this.connection = createConnection(ProposedFeatures.all)
    this.setupEventHandlers()
  }

  private setupEventHandlers() {
    this.connection.onInitialize(async (params: InitializeParams) => {
      this.session = new Session(this.connection, params)

      await this.session.init()

      this.session.documents.documents.onWillSaveWaitUntil(async (event) => {
        return this.session.saveOrchestrator.applyFixes(event.document)
      })

      const result: InitializeResult = {
        serverInfo: {
          name: "Herb Language Server",
          version: serverVersion,
        },
        capabilities: {
          textDocumentSync: {
            openClose: true,
            change: TextDocumentSyncKind.Incremental,
            willSave: true,
            willSaveWaitUntil: true,
            save: {
              includeText: false
            }
          },
          documentFormattingProvider: true,
          documentRangeFormattingProvider: true,
          documentOnTypeFormattingProvider: ON_TYPE_FORMATTING_OPTIONS,
          codeActionProvider: {
            codeActionKinds: [CodeActionKind.QuickFix, CodeActionKind.SourceFixAll, CodeActionKind.RefactorRewrite, CodeActionKind.RefactorExtract]
          },
          executeCommandProvider: {
            commands: SERVER_COMMANDS
          },
          foldingRangeProvider: true,
          documentHighlightProvider: true,
          selectionRangeProvider: true,
          inlayHintProvider: true,
          hoverProvider: true,
          completionProvider: {
            triggerCharacters: [".", ":", "<", "&", "\"", "'", "/", ",", " ", "@", "=", ">", "-"],
          },
          definitionProvider: true,
          referencesProvider: true,
          documentSymbolProvider: true,
        },
      }

      if (this.session.capabilities.hasWorkspaceFolders) {
        result.capabilities.workspace = {
          workspaceFolders: {
            supported: true,
            changeNotifications: true,
          },
        }
      }

      return result
    })

    this.connection.onInitialized(() => {
      if (this.session.capabilities.hasConfiguration && this.session.capabilities.supportsConfigurationRegistration) {
        this.connection.client.register(DidChangeConfigurationNotification.type, undefined).catch(error => {
          this.connection.console.warn(`[Registration] Client declined workspace/didChangeConfiguration: ${error.message}`)
        })
      }

      if (this.session.capabilities.hasWorkspaceFolders) {
        this.connection.workspace.onDidChangeWorkspaceFolders(async (event) => {
          this.session.workspaceFolders.update(event)

          const dropped = this.session.projects.prune()

          this.connection.console.log(`[Project] Folders changed, dropped ${dropped.length} project(s)`)

          this.session.diagnostics.clearWhere(uri => dropped.some(root => isPathInside(pathFromUri(uri), root)))
          this.session.syncConfigWatchers()

          await this.session.diagnostics.refreshAllDocuments()
        })
      }

      if (!this.session.capabilities.supportsWatchedFilesRegistration) return

      this.session.configWatchers.start()
      this.session.syncConfigWatchers()

      const patterns = Config.getDefaultFilePatterns().map(globPattern => ({
        globPattern
      }))

      this.connection.client.register(DidChangeWatchedFilesNotification.type, {
        watchers: [
          ...patterns,
          { globPattern: `**/${Config.configPath}` },
          ...Config.misnamedConfigPaths.map(misnamedPath => ({ globPattern: `**/${misnamedPath}` })),
          { globPattern: `**/.herb/rules/**/*.mjs` },
          { globPattern: `**/.herb/rewriters/**/*.mjs` },
        ],
      }).catch(error => {
        this.connection.console.warn(`[Registration] Client declined workspace/didChangeWatchedFiles, file changes on disk will not be picked up: ${error.message}`)
      })
    })

    this.connection.onDidChangeConfiguration(async (change) => {
      if (this.session.capabilities.hasConfiguration) {
        // Reset all cached document settings
        this.session.userSettings.forgetAll()
      } else {
        this.session.userSettings.global = (
          (change.settings.languageServerHerb || this.session.userSettings.defaults)
        ) as PersonalHerbSettings
      }

      if (this.session.capabilities.supportsInlayHintRefresh) {
        await this.connection.languages.inlayHint.refresh()
      }

      await this.session.refresh()
    })

    this.connection.onDidChangeWatchedFiles(async (params) => {
      for (const event of params.changes) {
        const isConfigChange = isConfigDocument(event.uri)
        const isCustomRuleChange = event.uri.includes("/.herb/rules/")
        const isCustomRewriterChange = event.uri.includes("/.herb/rewriters/")

        if (isConfigChange) {
          await this.session.refreshConfig()

          const documents = this.session.documents.getAll()
          await Promise.all(documents.map(document =>
            this.session.diagnostics.refreshDocument(document)
          ))
        } else if (isCustomRuleChange || isCustomRewriterChange) {
          if (isCustomRuleChange) {
            this.connection.console.log(`[Linter] Custom rule changed: ${event.uri}`)
            for (const project of this.session.projects.all()) project.linterService.rebuildLinter()
          }

          if (isCustomRewriterChange) {
            this.connection.console.log(`[Rewriter] Custom rewriter changed: ${event.uri}`)
            for (const project of this.session.projects.all()) await project.formattingProvider.refreshConfig(project.config)
          }

          const documents = this.session.documents.getAll()
          await Promise.all(documents.map(document =>
            this.session.diagnostics.refreshDocument(document)
          ))
        } else if (await this.updatePartialIndex(event)) {
          await this.session.diagnostics.refreshAllDocuments()
        }
      }
    })

    this.connection.onDocumentFormatting(async (params: DocumentFormattingParams, token) => {
      const document = this.session.documents.get(params.textDocument.uri)

      if (!document) return []

      return this.session.saveOrchestrator.applyFixesAndFormatting(document, TextDocumentSaveReason.Manual, token)
    })

    this.connection.onDocumentRangeFormatting((params: DocumentRangeFormattingParams) => {
      return this.session.projects.get(params.textDocument.uri)?.formattingProvider.formatRange(params) ?? []
    })

    this.connection.onDocumentOnTypeFormatting(async (params: DocumentOnTypeFormattingParams) => {
      const document = this.session.documents.get(params.textDocument.uri)

      if (!document) return []

      const provider = this.session.onTypeFormattingProvider

      if (!this.session.capabilities.supportsSnippetEdits) {
        return provider.getTextEdits(document, params.position, params.ch, params.options)
      }

      const edits = provider.getSnippetTextEdits(document, params.position, params.ch, params.options)

      if (edits.length === 0) return []

      try {
        await this.connection.workspace.applyEdit({
          label: "Close ERB block",
          edit: {
            documentChanges: [{
              textDocument: OptionalVersionedTextDocumentIdentifier.create(document.uri, document.version),
              edits
            }]
          }
        })
      } catch (error) {
        this.connection.console.error(`Failed to close ERB block: ${error}`)
      }

      return []
    })

    this.connection.onDocumentHighlight((params: DocumentHighlightParams) => {
      const document = this.session.documents.get(params.textDocument.uri)

      if (!document) return []

      return this.session.documentHighlightProvider.getDocumentHighlights(document, params.position)
    })

    this.connection.onHover((params: HoverParams) => {
      const document = this.session.documents.get(params.textDocument.uri)

      if (!document) return null

      const framework = this.session.projects.get(params.textDocument.uri)?.framework

      return this.session.hoverProvider.getHover(document, params.position, { framework }) ?? this.session.definitionProvider.getHover(document, params.position, { framework })
    })

    this.connection.onCompletion((params: CompletionParams) => {
      const document = this.session.documents.get(params.textDocument.uri)

      if (!document) return null

      return this.session.projects.get(params.textDocument.uri)?.completionProvider.getCompletions(document, params.position) ?? null
    })

    this.connection.onCodeAction(async (params: CodeActionParams) => {
      const document = this.session.documents.get(params.textDocument.uri)

      if (!document) return []

      const project = this.session.projects.get(params.textDocument.uri)
      if (!project) return []

      const parseResult = this.session.parserService.parseDocument(document)
      if (parseResult.diagnostics.length > 0) return []

      const diagnostics = params.context.diagnostics
      const documentText = document.getText()

      const linterDisableCodeActions = project.codeActionProvider.createCodeActions(
        params.textDocument.uri,
        diagnostics,
        documentText
      )

      const autofixCodeActions = await project.codeActionProvider.autofixCodeActions(params, document)
      const rewriteCodeActions = this.session.rewriteCodeActionProvider.getCodeActions(document, params.range, { framework: project.framework })
      const extractCodeActions = this.session.extractCodeActionProvider.getCodeActions(document, params.range, { framework: project.framework })

      return autofixCodeActions.concat(linterDisableCodeActions).concat(rewriteCodeActions).concat(extractCodeActions)
    })

    this.connection.onExecuteCommand(async (params: ExecuteCommandParams) => {
      if (params.command !== OPEN_DOCUMENT_COMMAND) return

      const [uri] = params.arguments ?? []

      if (typeof uri !== "string") return

      const shown = this.session.capabilities.hasShowDocument
        ? await this.connection.window.showDocument({ uri, takeFocus: true })
        : undefined

      if (shown?.success) return

      this.connection.window.showInformationMessage(`Herb updated ${pathFromUri(uri)}`)
    })

    this.connection.onRequest<ExtractToPartialResult, void>('herb/extractToPartial', (params: { textDocument: TextDocumentIdentifier, range: Range, name: string }) => {
      const document = this.session.documents.get(params.textDocument.uri)

      if (!document) return { error: "The document isn't open." }

      return this.session.extractCodeActionProvider.extractToPartial(document, params.range, params.name)
    })

    this.connection.onDefinition((params: DefinitionParams) => {
      const document = this.session.documents.get(params.textDocument.uri)

      if (!document) return []

      const framework = this.session.projects.get(params.textDocument.uri)?.framework
      const links = this.session.definitionProvider.getDefinition(document, params.position, { framework })

      if (this.session.capabilities.supportsDefinitionLinks) return links

      return DefinitionProvider.asLocations(links)
    })

    this.connection.onReferences((params: ReferenceParams) => {
      const document = this.session.documents.get(params.textDocument.uri)

      if (!document) return []

      return this.session.projects.get(params.textDocument.uri)?.referencesProvider.getReferences(document, params.position, params.context.includeDeclaration) ?? []
    })

    this.connection.onDocumentSymbol((params: DocumentSymbolParams) => {
      const document = this.session.documents.get(params.textDocument.uri)

      if (!document) return []

      const framework = this.session.projects.get(params.textDocument.uri)?.framework

      return this.session.documentSymbolProvider.getDocumentSymbols(document, { framework })
    })

    this.connection.onFoldingRanges((params: FoldingRangeParams) => {
      const document = this.session.documents.get(params.textDocument.uri)

      if (!document) return []

      return this.session.foldingRangeProvider.getFoldingRanges(document)
    })

    this.connection.onSelectionRanges((params: SelectionRangeParams) => {
      const document = this.session.documents.get(params.textDocument.uri)

      if (!document) return []

      return this.session.selectionRangeProvider.getSelectionRanges(document, params.positions)
    })

    this.connection.languages.inlayHint.on(async (params: InlayHintParams) => {
      const document = this.session.documents.get(params.textDocument.uri)

      if (!document) return []

      const settings = await this.session.userSettings.getDocumentSettings(params.textDocument.uri)

      const hints: InlayHint[] = []

      if (settings.inlayHints?.enabled) {
        hints.push(...this.session.inlayHintProvider.getInlayHints(document, {
          minimumLines: settings.inlayHints.minimumLines,
          maximumClasses: settings.inlayHints.maximumClasses
        }))
      }

      if (settings.runtimeReports?.inlayHints) {
        hints.push(...this.runtimeHints(params.textDocument.uri, document))
      }

      return hints
    })

    this.connection.onRequest("herb/runtimeOverlays", (params: { textDocument: TextDocumentIdentifier }) => {
      return this.runtimeOverlays(params.textDocument.uri)
    })

    this.connection.onRequest('herb/toggleLineComment', (params: { textDocument: TextDocumentIdentifier, range: Range }) => {
      const document = this.session.documents.get(params.textDocument.uri)

      if (!document) return []

      return this.session.commentProvider.toggleLineComment(document, params.range)
    })

    this.connection.onRequest('herb/toggleBlockComment', (params: { textDocument: TextDocumentIdentifier, range: Range }) => {
      const document = this.session.documents.get(params.textDocument.uri)

      if (!document) return []

      return this.session.commentProvider.toggleBlockComment(document, params.range)
    })
  }

  private runtimeHints(uri: string, document: { getText: () => string }): InlayHint[] {
    const project = this.session.projects.get(uri)

    if (!project) return []

    try {
      this.watchRuntimeReports(uri)

      return project.runtimeReports.inlayHintsFor(
        project.index.relativePathFor(uri),
        document.getText(),
        !this.session.capabilities.supportsRuntimeOverlays,
      )
    } catch {
      return []
    }
  }

  private runtimeOverlays(uri: string) {
    const document = this.session.documents.get(uri)
    const project = this.session.projects.get(uri)

    if (!document || !project) return []

    try {
      this.watchRuntimeReports(uri)

      return project.runtimeReports.overlaysFor(project.index.relativePathFor(uri), document.getText())
    } catch {
      return []
    }
  }

  private watchRuntimeReports(uri: string) {
    this.session.projects.get(uri)?.runtimeReports.watch(() => {
      this.refreshInlayHints()

      this.connection.sendNotification("herb/runtimeReportsChanged", { uri })
    })
  }

  private async refreshInlayHints(): Promise<void> {
    if (!this.session.capabilities.supportsInlayHintRefresh) return

    try {
      await this.connection.languages.inlayHint.refresh()
    } catch {
      // the client went away, and there is nothing to refresh for
    }
  }

  private async updatePartialIndex(event: FileEvent): Promise<boolean> {
    const project = this.session.projects.get(event.uri)

    if (!project) {
      this.session.diagnostics.clear(event.uri)

      return false
    }

    const index = project.index

    if (event.type === FileChangeType.Deleted) {
      this.session.diagnostics.clear(event.uri)

      return index.remove(event.uri)
    }

    if (event.type === FileChangeType.Created && isPartialPath(event.uri)) {
      return index.handleCreate(event.uri, this.session.documents.get(event.uri)?.getText())
    }

    if (this.session.documents.get(event.uri)) {
      return false
    }

    return index.handleChange(event.uri)
  }

  listen() {
    this.connection.listen()
  }
}
