import { CancellationToken, Connection, TextEdit, TextDocumentSaveReason } from "vscode-languageserver/node"
import { TextDocument } from "vscode-languageserver-textdocument"

import { Projects } from "./projects"

export class SaveOrchestrator {
  private connection: Connection
  private projects: Projects

  /**
   * Tracks the document version that applyFixesAndFormatting (triggered by
   * onDocumentFormatting) last autofixed. When editor.formatOnSave is enabled,
   * onDocumentFormatting fires BEFORE willSaveWaitUntil for the same version.
   * applyFixes then skips that version, because the formatting request already
   * returned its fixes, or found none, and a second lint would either produce
   * conflicting edits or repeat the work for nothing.
   */
  private autofixedVersions = new Map<string, number>()

  constructor(connection: Connection, projects: Projects) {
    this.connection = connection
    this.projects = projects
  }

  /**
   * A closed document can't be mid-save, so anything remembered about its last
   * save would only be able to suppress a later, unrelated autofix.
   */
  forget(uri: string) {
    this.autofixedVersions.delete(uri)
  }

  /**
   * Apply only autofix edits on save.
   * Called by willSaveWaitUntil - formatting is handled separately by editor.formatOnSave
   */
  async applyFixes(document: TextDocument): Promise<TextEdit[]> {
    const project = await this.projects.ensure(document.uri)

    if (!project) return []

    const settings = await project.settingsFor(document.uri)
    const fixOnSave = settings?.linter?.fixOnSave !== false

    this.connection.console.log(`[DocumentSave] applyFixes fixOnSave=${fixOnSave}`)

    if (!fixOnSave) return []

    if (this.autofixedVersions.get(document.uri) === document.version) {
      this.autofixedVersions.delete(document.uri)
      this.connection.console.log(`[DocumentSave] applyFixes skipping: already autofixed via formatting`)
      return []
    }

    return project.autofixService.autofix(document)
  }

  /**
   * Apply autofix and formatting.
   * Called by onDocumentFormatting (manual format or editor.formatOnSave)
   */
  async applyFixesAndFormatting(document: TextDocument, reason: TextDocumentSaveReason, token?: CancellationToken): Promise<TextEdit[]> {
    const project = await this.projects.ensure(document.uri)

    if (!project) return []

    const settings = await project.settingsFor(document.uri)
    const fixOnSave = settings?.linter?.fixOnSave !== false
    const formatterEnabled = settings?.formatter?.enabled ?? false

    this.connection.console.log(`[DocumentSave] applyFixesAndFormatting fixOnSave=${fixOnSave}, formatterEnabled=${formatterEnabled}`)

    if (token?.isCancellationRequested) return []

    let autofixEdits: TextEdit[] = []

    if (fixOnSave) {
      const checkedVersion = document.version

      autofixEdits = await project.autofixService.autofix(document)

      if (token?.isCancellationRequested) return []

      this.autofixedVersions.set(document.uri, checkedVersion)
    }

    if (!formatterEnabled) return autofixEdits

    if (autofixEdits.length === 0) {
      return project.formattingProvider.formatOnSave(document, reason)
    }

    const formatEdits = await project.formattingProvider.formatOnSave(document, reason, autofixEdits[0].newText)

    return formatEdits.length > 0 ? formatEdits : autofixEdits
  }
}
