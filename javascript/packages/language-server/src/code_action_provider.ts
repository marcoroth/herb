import { CodeAction, CodeActionKind, CodeActionParams, Command, Diagnostic, Range, TextEdit, WorkspaceEdit, CreateFile, TextDocumentEdit, OptionalVersionedTextDocumentIdentifier } from "vscode-languageserver/node"
import { TextDocument } from "vscode-languageserver-textdocument"

import { Config } from "@herb-tools/config"
import { AutofixLinter } from "./autofix_linter"
import { Project } from "./project"
import { DisableComments } from "./disable_comments"
import { OPEN_DOCUMENT_COMMAND } from "./commands"

import { isValidFramework, Position } from "@herb-tools/core"
import { getFullDocumentRange, documentRange } from "@herb-tools/language-service"

import type { Framework, HerbConfigOptions } from "@herb-tools/config"
import type { ProjectIndex } from "@herb-tools/analysis/node"

import { VALID_FRAMEWORKS } from "@herb-tools/core"

const FRAMEWORK_OPTION_RULE = "herb-config-framework-option"

export class CodeActionProvider {
  private project: Project
  private index?: ProjectIndex
  private config?: Config
  private autofixLinter: AutofixLinter

  constructor(project: Project, config?: Config, index?: ProjectIndex) {
    this.project = project
    this.config = config
    this.index = index
    this.autofixLinter = new AutofixLinter(project, config)
  }

  setConfig(config: Config) {
    this.config = config
    this.autofixLinter.setConfig(config)
  }

  createCodeActions(uri: string, diagnostics: Diagnostic[], documentText: string): CodeAction[] {
    const actions: CodeAction[] = []
    const linesWithDisableAll = new Set<number>()
    const disableAllActions: CodeAction[] = []
    const linterDiagnostics = diagnostics.filter(diagnostic => diagnostic.source === "Herb Linter ")

    if (linterDiagnostics.length === 0) return actions

    const disableComments = new DisableComments(documentText, this.config?.parserOptions)

    for (const diagnostic of linterDiagnostics) {
      const ruleName = (diagnostic.data?.rule as string) || (typeof diagnostic.code === 'string' ? diagnostic.code : undefined)
      if (!ruleName) continue

      const { line, character } = diagnostic.range.start
      const commentLine = disableComments.lineFor(new Position(line + 1, character))

      const disableLineAction = this.createDisableLineAction(
        uri,
        diagnostic,
        ruleName,
        commentLine,
        disableComments
      )

      if (disableLineAction) {
        actions.push(disableLineAction)
      }

      actions.push(...this.createSetFrameworkActions(diagnostic, ruleName))

      const disableInConfigAction = this.createDisableInConfigAction(
        diagnostic,
        ruleName
      )

      if (disableInConfigAction) {
        actions.push(disableInConfigAction)
      }

      if (commentLine !== null && !linesWithDisableAll.has(commentLine)) {
        const disableAllAction = this.createDisableAllAction(
          uri,
          diagnostic,
          commentLine,
          disableComments
        )

        if (disableAllAction) {
          disableAllActions.push(disableAllAction)
          linesWithDisableAll.add(commentLine)
        }
      }
    }

    return actions.concat(disableAllActions)
  }

  private async formatterContextFor(uri: string) {
    const settings = await this.project.settingsFor(uri)

    return {
      indentWidth: settings?.formatter?.indentWidth,
      indentStyle: settings?.formatter?.indentStyle
    }
  }

  async autofixCodeActions(params: CodeActionParams, document: TextDocument): Promise<CodeAction[]> {
    if (this.config && !this.config.isLinterEnabled) {
      return []
    }

    const codeActions: CodeAction[] = []
    const linter = await this.autofixLinter.load()
    const text = document.getText()
    const formatterContext = await this.formatterContextFor(document.uri)
    const autofixContext = { fileName: document.uri, ...formatterContext }

    const lintResult = linter.lint(text, {
      fileName: this.index?.relativePathFor(document.uri) ?? document.uri,
      partials: this.index?.partials,
      partialCallers: this.index?.callers,
      ...formatterContext,
    })

    const offenses = lintResult.offenses

    const relevantDiagnostics = params.context.diagnostics.filter(diagnostic => {
      return diagnostic.source === "Herb Linter " && this.isInRange(diagnostic.range, params.range)
    })

    for (const diagnostic of relevantDiagnostics) {
      const offense = offenses.find(offense => this.rangesEqual(documentRange(document, offense.location), diagnostic.range) && offense.rule === diagnostic.code)

      if (!offense) {
        continue
      }

      const fixResult = linter.autofix(text, autofixContext, [offense])

      if (fixResult.fixed.length > 0 && fixResult.source !== text) {
        const codeAction: CodeAction = {
          title: `Herb Linter: Fix "${offense.message}"`,
          kind: CodeActionKind.QuickFix,
          diagnostics: [diagnostic],
          edit: this.createDocumentEdit(document, fixResult.source)
        }

        codeActions.push(codeAction)
      } else {
        const unsafeFixResult = linter.autofix(text, autofixContext, [offense], { includeUnsafe: true })

        if (unsafeFixResult.fixed.length > 0 && unsafeFixResult.source !== text) {
          const codeAction: CodeAction = {
            title: `Herb Linter: Unsafely fix "${offense.message}"`,
            kind: CodeActionKind.QuickFix,
            diagnostics: [diagnostic],
            edit: this.createDocumentEdit(document, unsafeFixResult.source)
          }

          codeActions.push(codeAction)
        }
      }
    }

    const allFixableOffenses = offenses.filter(offense => {
      const fixResult = linter.autofix(text, autofixContext, [offense])

      return fixResult.fixed.length > 0
    })

    if (allFixableOffenses.length > 0) {
      const fixAllResult = linter.autofix(text, autofixContext, allFixableOffenses)

      if (fixAllResult.fixed.length > 0 && fixAllResult.source !== text) {
        const fixAllAction: CodeAction = {
          title: `Herb Linter: Fix all ${fixAllResult.fixed.length} autocorrectable offense${fixAllResult.fixed.length === 1 ? '' : 's'}`,
          kind: CodeActionKind.SourceFixAll,
          edit: this.createDocumentEdit(document, fixAllResult.source)
        }

        codeActions.push(fixAllAction)
      }
    }

    return codeActions
  }

  private createDisableLineAction(uri: string, diagnostic: Diagnostic, ruleName: string, commentLine: number | null, disableComments: DisableComments): CodeAction | null {
    const edit = this.createDisableCommentEdit(uri, ruleName, commentLine, disableComments)

    if (!edit) return null

    const action: CodeAction = {
      title: `Herb Linter: Disable \`${ruleName}\` for this line`,
      kind: CodeActionKind.QuickFix,
      diagnostics: [diagnostic],
      edit,
    }

    return action
  }

  private createDisableAllAction(uri: string, diagnostic: Diagnostic, commentLine: number, disableComments: DisableComments): CodeAction | null {
    const edit = this.createDisableCommentEdit(uri, "all", commentLine, disableComments)

    if (!edit) return null

    const action: CodeAction = {
      title: "Herb Linter: Disable all linter rules for this line",
      kind: CodeActionKind.QuickFix,
      diagnostics: [diagnostic],
      edit,
    }

    return action
  }

  private createDisableCommentEdit(uri: string, ruleName: string, commentLine: number | null, disableComments: DisableComments): WorkspaceEdit | null {
    if (commentLine === null) return null

    const textEdit = disableComments.editFor(commentLine, ruleName)

    if (!textEdit) return null

    return { changes: { [uri]: [textEdit] } }
  }

  private createDisableInConfigAction(diagnostic: Diagnostic, ruleName: string): CodeAction | null {
    const edit = this.createConfigDisableEdit(ruleName)

    if (!edit) return null

    const projectPath = this.project.root
    const configPath = Config.configPathFromProjectPath(projectPath)
    const configUri = `file://${configPath}`

    const action: CodeAction = {
      title: `Herb Linter: Disable \`${ruleName}\` in \`.herb.yml\``,
      kind: CodeActionKind.QuickFix,
      diagnostics: [diagnostic],
      edit,
      command: this.openDocumentCommand(configUri)
    }

    return action
  }

  private createSetFrameworkActions(diagnostic: Diagnostic, ruleName: string): CodeAction[] {
    if (ruleName !== FRAMEWORK_OPTION_RULE) return []
    if (this.config?.framework) return []

    const projectPath = this.project.root

    if (!projectPath) return []

    const configUri = `file://${Config.configPathFromProjectPath(projectPath)}`
    const suggested = this.suggestedFramework(diagnostic)
    const frameworks = suggested ? [suggested] : VALID_FRAMEWORKS

    return frameworks.flatMap(framework => {
      const edit = this.createConfigMutationEdit({ framework })

      if (!edit) return []

      const action: CodeAction = {
        title: `Herb Linter: Set \`framework: ${framework}\` in \`.herb.yml\``,
        kind: CodeActionKind.QuickFix,
        diagnostics: [diagnostic],
        edit,
        command: this.openDocumentCommand(configUri)
      }

      return [action]
    })
  }

  private openDocumentCommand(uri: string): Command {
    return {
      title: 'Open .herb.yml',
      command: OPEN_DOCUMENT_COMMAND,
      arguments: [uri]
    }
  }

  private suggestedFramework(diagnostic: Diagnostic): Framework | undefined {
    const message = typeof diagnostic.message === "string" ? diagnostic.message : diagnostic.message.value
    const match = message.match(/looks like `(\w+)`/)

    if (!match || !isValidFramework(match[1])) return undefined

    return match[1]
  }

  private createConfigDisableEdit(ruleName: string): WorkspaceEdit | null {
    const configuredName = this.project.linterService.configuredRuleName(ruleName)

    if (this.config?.isRuleDisabled(configuredName)) {
      return null
    }

    return this.createConfigMutationEdit({
      linter: {
        rules: {
          [configuredName]: { enabled: false }
        }
      }
    })
  }

  private createConfigMutationEdit(mutation: Partial<HerbConfigOptions>): WorkspaceEdit | null {
    try {
      const projectPath = this.project.root

      if (!projectPath) {
        return null
      }

      const configPath = Config.configPathFromProjectPath(projectPath)
      const configUri = `file://${configPath}`

      const configExists = Config.exists(configPath)
      let newContent = ''
      let textEdit: TextEdit

      if (configExists) {
        try {
          const existingYaml = Config.readRawYaml(configPath)

          newContent = Config.applyMutationToYamlString(existingYaml, mutation)

          const lines = existingYaml.split('\n')
          const endLine = lines.length
          const endCharacter = lines[lines.length - 1]?.length || 0

          textEdit = TextEdit.replace(
            Range.create(0, 0, endLine, endCharacter),
            newContent
          )
        } catch (error) {
          console.error('[Code Action] Error processing existing config:', error)
          return null
        }
      } else {
        try {
          newContent = Config.createConfigYamlString(mutation)

          textEdit = TextEdit.insert(
            { line: 0, character: 0 },
            newContent
          )
        } catch (error) {
          console.error('[Code Action] Error creating new config:', error)

          return null
        }
      }

      let workspaceEdit: WorkspaceEdit

      if (configExists) {
        workspaceEdit = {
          changes: {
            [configUri]: [textEdit]
          }
        }
      } else {
        const createFile: CreateFile = {
          kind: 'create',
          uri: configUri
        }

        const textDocumentEdit: TextDocumentEdit = {
          textDocument: OptionalVersionedTextDocumentIdentifier.create(configUri, null),
          edits: [textEdit]
        }

        workspaceEdit = {
          documentChanges: [createFile, textDocumentEdit]
        }
      }

      return workspaceEdit
    } catch (error) {
      console.error('[Code Action] Unexpected error:', error)
      return null
    }
  }

  private createDocumentEdit(document: TextDocument, newText: string): WorkspaceEdit {
    return {
      changes: {
        [document.uri]: [{
          range: getFullDocumentRange(document),
          newText
        }]
      }
    }
  }

  private rangesEqual(r1: Range, r2: Range): boolean {
    return (
      r1.start.line === r2.start.line &&
      r1.start.character === r2.start.character &&
      r1.end.line === r2.end.line &&
      r1.end.character === r2.end.character
    )
  }

  private isInRange(diagnosticRange: Range, requestedRange: Range): boolean {
    if (diagnosticRange.start.line > requestedRange.end.line) return false
    if (diagnosticRange.end.line < requestedRange.start.line) return false

    return true
  }
}
