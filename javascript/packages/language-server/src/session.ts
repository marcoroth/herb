import { join } from "node:path"
import { existsSync, readFileSync } from "node:fs"
import { Connection, InitializeParams } from "vscode-languageserver/node"

import { Herb } from "@herb-tools/node-wasm"

import { UserSettings, PersonalHerbSettings } from "./user_settings"
import { Capabilities } from "./capabilities"
import { WorkspaceFolders } from "./workspace_folders"
import { Documents } from "./documents"
import { DiagnosticsPublisher } from "./diagnostics_publisher"
import { ParserService, FoldingRangeProvider, SelectionRangeProvider, DocumentHighlightProvider, InlayHintProvider, HoverProvider, RewriteCodeActionProvider, CommentProvider, DocumentSymbolProvider, ExtractCodeActionProvider, DefinitionProvider, OnTypeFormattingProvider } from "@herb-tools/language-service"
import { ConfigService } from "./config_service"
import { SaveOrchestrator } from "./save_orchestrator"
import { ChangeDebouncer } from "./change_debouncer"


import { Projects } from "./projects"
import { ConfigWatchers } from "./config_watchers"
import { customDefinitionDirectories } from "./utils"

import type { LinterWarning } from "./linter_service"

const OPEN_CONFIG_ACTION = "Open .herb.yml"

export class Session {
  connection: Connection
  capabilities: Capabilities
  userSettings: UserSettings
  workspaceFolders: WorkspaceFolders
  projects: Projects
  configWatchers: ConfigWatchers

  diagnostics: DiagnosticsPublisher
  documents: Documents
  parserService: ParserService
  configService: ConfigService
  saveOrchestrator: SaveOrchestrator
  changes: ChangeDebouncer
  foldingRangeProvider: FoldingRangeProvider
  selectionRangeProvider: SelectionRangeProvider
  documentHighlightProvider: DocumentHighlightProvider
  inlayHintProvider: InlayHintProvider
  hoverProvider: HoverProvider
  rewriteCodeActionProvider: RewriteCodeActionProvider
  extractCodeActionProvider: ExtractCodeActionProvider
  definitionProvider: DefinitionProvider
  commentProvider: CommentProvider
  documentSymbolProvider: DocumentSymbolProvider
  onTypeFormattingProvider: OnTypeFormattingProvider

  constructor(connection: Connection, params: InitializeParams) {
    this.connection = connection
    this.capabilities = new Capabilities(params)
    this.userSettings = new UserSettings(this.connection, this.capabilities)
    this.workspaceFolders = new WorkspaceFolders(params)
    this.documents = new Documents(this.connection)
    this.parserService = new ParserService(Herb)
    this.configService = new ConfigService(this.workspaceFolders.primary)
    this.definitionProvider = new DefinitionProvider(
      this.parserService,
      existsSync,
      readFile,
      documentPath => this.viewRootFor(documentPath),
    )

    this.projects = new Projects(this.connection, this.workspaceFolders, {
      documents: this.documents,
      parserService: this.parserService,
      definitionProvider: this.definitionProvider,
      userSettings: this.userSettings,
      capabilities: this.capabilities,
      readFile,
    })

    this.configWatchers = new ConfigWatchers(this.connection, this.capabilities, this.workspaceFolders)
    this.projects.onDidChange(() => this.syncConfigWatchers())

    this.diagnostics = new DiagnosticsPublisher(this.connection, this.documents, this.parserService, this.configService, this.workspaceFolders, this.projects, warning => this.showWarning(warning))
    this.saveOrchestrator = new SaveOrchestrator(this.connection, this.projects)
    this.changes = new ChangeDebouncer(uri => this.processChange(uri))
    this.foldingRangeProvider = new FoldingRangeProvider(this.parserService)
    this.selectionRangeProvider = new SelectionRangeProvider(this.parserService)
    this.documentHighlightProvider = new DocumentHighlightProvider(this.parserService)
    this.inlayHintProvider = new InlayHintProvider(this.parserService)
    this.hoverProvider = new HoverProvider(this.parserService, process.cwd())
    this.rewriteCodeActionProvider = new RewriteCodeActionProvider(this.parserService, process.cwd())
    this.commentProvider = new CommentProvider(this.parserService)
    this.documentSymbolProvider = new DocumentSymbolProvider(this.parserService)
    this.onTypeFormattingProvider = new OnTypeFormattingProvider()

    this.extractCodeActionProvider = new ExtractCodeActionProvider(this.parserService, this.capabilities, existsSync)

    if (params.initializationOptions) {
      this.userSettings.global = params.initializationOptions as PersonalHerbSettings
    }
  }

  /**
   * Surfaces a linter warning, offering to open the config that caused it when
   * the client can navigate there.
   */
  private showWarning(warning: LinterWarning) {
    if (!this.capabilities.hasShowDocument) {
      this.connection.window.showWarningMessage(warning.message)

      return
    }

    this.connection.window.showWarningMessage(warning.message, { title: OPEN_CONFIG_ACTION }).then(action => {
      if (action?.title === OPEN_CONFIG_ACTION) {
        this.connection.window.showDocument({ uri: `file://${warning.configPath}`, takeFocus: true })
      }
    })
  }

  private viewRootFor(documentPath: string): string | null {
    const project = this.projects.containing(documentPath)
    const viewRoot = project?.index.viewRoots?.[0]

    if (!project || viewRoot === undefined) return null

    return viewRoot === "." ? project.root : join(project.root, viewRoot)
  }

  async init() {
    this.connection.console.log(`[Client] Diagnostic related information: ${this.capabilities.hasDiagnosticRelatedInformation ? "supported" : "not supported"}`)

    await Herb.load()

    this.documents.onDidClose((change) => {
      this.userSettings.forget(change.document.uri)
      this.saveOrchestrator.forget(change.document.uri)
      this.changes.cancel(change.document.uri)
      this.diagnostics.clear(change.document.uri)
      this.projects.get(change.document.uri)?.index.forget(change.document.uri)
    })

    this.documents.onDidChangeContent((change) => {
      this.changes.schedule(change.document.uri)
    })
  }

  private async processChange(uri: string) {
    const document = this.documents.get(uri)

    if (!document) return

    const project = await this.projects.ensure(uri)

    if (project) {
      if (project.index.handleChange(uri, document.getText())) {
        await this.diagnostics.refreshAllDocuments()

        return
      }
    }

    await this.diagnostics.refreshDocument(document)
  }

  async refresh() {
    this.projects.forget()

    for (const project of this.projects.all()) {
      await project.reindex()
    }

    await this.diagnostics.refreshAllDocuments()
  }

  async refreshConfig() {
    this.projects.forget()

    for (const project of this.projects.all()) {
      await project.refreshConfig()
    }

    this.syncConfigWatchers()
  }

  syncConfigWatchers() {
    this.configWatchers.sync(this.projects.all().flatMap(project => customDefinitionDirectories(project.root, project.config)))
  }
}

function readFile(filePath: string): string | null {
  try {
    return readFileSync(filePath, "utf-8")
  } catch {
    return null
  }
}
