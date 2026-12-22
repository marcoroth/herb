import { Connection, DocumentFormattingParams, DocumentRangeFormattingParams, TextEdit, Range, Position, TextDocumentSaveReason } from "vscode-languageserver/node"
import { TextDocument } from "vscode-languageserver-textdocument"
import { Formatter, IGNORE_CONTENT_DIRECTIVE, defaultFormatOptions, findPreservedElements } from "@herb-tools/formatter"
import { ASTRewriter, StringRewriter } from "@herb-tools/rewriter"
import { CustomRewriterLoader, builtinRewriters, isASTRewriterClass, isStringRewriterClass } from "@herb-tools/rewriter/loader"
import { Documents } from "./documents"
import { Project } from "./project"
import { UserSettings } from "./user_settings"
import { Capabilities } from "./capabilities"
import { Config } from "@herb-tools/config"
import { pathFromUri } from "@herb-tools/language-service"
import { customDefinitionDirectories, isConfigDocument } from "./utils"

const OPEN_CONFIG_ACTION = 'Open .herb.yml'

export class FormattingProvider {
  private connection: Connection
  private documents: Documents
  private project: Project
  private userSettings: UserSettings
  private capabilities: Capabilities
  private config?: Config
  private preRewriters: ASTRewriter[] = []
  private postRewriters: StringRewriter[] = []
  private rewriterBaseDir?: string
  private rewriterBaseDirs: Record<string, string> = {}
  private failedRewriters: Map<string, string> = new Map()
  private rewriterLoadGeneration = 0

  constructor(connection: Connection, documents: Documents, project: Project, userSettings: UserSettings, capabilities: Capabilities) {
    this.connection = connection
    this.documents = documents
    this.project = project
    this.userSettings = userSettings
    this.capabilities = capabilities
  }

  async initialize(config?: Config) {
    try {
      await this.refreshConfig(config)
      this.connection.console.log("Herb formatter initialized successfully")
    } catch (error) {
      this.connection.console.error(`Failed to initialize Herb formatter: ${error}`)
    }
  }

  async refreshConfig(config?: Config) {
    this.config = config

    this.connection.console.log(`[Formatting] Config loaded, formatter config: ${JSON.stringify(this.config?.formatter || 'none')}`)

    await this.loadConfiguredRewriters()
  }

  private async loadConfiguredRewriters() {
    const generation = ++this.rewriterLoadGeneration

    this.connection.console.log(`[Rewriter] Loading rewriters from config: ${JSON.stringify(this.config?.formatter?.rewriter || 'none')}`)

    this.failedRewriters.clear()

    if (!this.config?.formatter?.rewriter) {
      this.connection.console.log(`[Rewriter] No rewriter config found, clearing rewriters`)
      this.preRewriters = []
      this.postRewriters = []
      this.rewriterBaseDirs = {}

      return
    }

    try {
      const baseDir = this.config.projectPath || this.project.root
      this.connection.console.log(`[Rewriter] Using baseDir: ${baseDir}`)
      this.connection.console.log(`[Rewriter] config.projectPath: ${this.config.projectPath}`)
      this.connection.console.log(`[Rewriter] project.root: ${this.project.root}`)

      const preNames = this.config.formatter.rewriter.pre || []
      const postNames = this.config.formatter.rewriter.post || []
      const warnings: string[] = []
      const allRewriterClasses: any[] = []

      allRewriterClasses.push(...builtinRewriters)

      const loader = new CustomRewriterLoader({ baseDir: customDefinitionDirectories(this.project.root, this.config) })
      const { rewriters: customRewriters, rewriterInfo, duplicateWarnings } = await loader.loadRewritersWithInfo()
      const rewriterBaseDirs = new Map(rewriterInfo.map(info => [info.name, info.baseDir]))

      allRewriterClasses.push(...customRewriters)
      warnings.push(...duplicateWarnings)

      const rewriterMap = new Map<string, any>()

      for (const RewriterClass of allRewriterClasses) {
        const instance = new RewriterClass()
        if (rewriterMap.has(instance.name)) {
          warnings.push(`Rewriter "${instance.name}" is defined multiple times. Using the last definition.`)
        }
        rewriterMap.set(instance.name, RewriterClass)
      }

      const preRewriters: ASTRewriter[] = []
      const postRewriters: StringRewriter[] = []
      const failedRewriters = new Map<string, string>()

      for (const name of preNames) {
        const RewriterClass = rewriterMap.get(name)

        if (!RewriterClass) {
          warnings.push(`Pre-format rewriter "${name}" not found. Skipping.`)

          continue
        }

        if (!isASTRewriterClass(RewriterClass)) {
          warnings.push(`Rewriter "${name}" is not a pre-format rewriter. Skipping.`)

          continue
        }

        const instance = new RewriterClass()
        try {
          await instance.initialize({ baseDir: rewriterBaseDirs.get(name) ?? baseDir })

          preRewriters.push(instance)
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : String(error)
          warnings.push(`Failed to initialize pre-format rewriter "${name}": ${errorMessage}`)
          failedRewriters.set(name, errorMessage)
        }
      }

      for (const name of postNames) {
        const RewriterClass = rewriterMap.get(name)

        if (!RewriterClass) {
          warnings.push(`Post-format rewriter "${name}" not found. Skipping.`)

          continue
        }

        if (!isStringRewriterClass(RewriterClass)) {
          warnings.push(`Rewriter "${name}" is not a post-format rewriter. Skipping.`)

          continue
        }

        const instance = new RewriterClass()
        try {
          await instance.initialize({ baseDir: rewriterBaseDirs.get(name) ?? baseDir })

          postRewriters.push(instance)
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : String(error)
          warnings.push(`Failed to initialize post-format rewriter "${name}": ${errorMessage}`)
          failedRewriters.set(name, errorMessage)
        }
      }

      if (generation !== this.rewriterLoadGeneration) {
        this.connection.console.log(`[Rewriter] Discarding rewriters from a superseded load`)

        return
      }

      this.preRewriters = preRewriters
      this.postRewriters = postRewriters
      this.failedRewriters = failedRewriters
      this.rewriterBaseDir = baseDir
      this.rewriterBaseDirs = Object.fromEntries(rewriterBaseDirs)

      this.connection.console.log(`[Rewriter] Loaded ${preRewriters.length} pre-rewriters: ${preRewriters.map(r => r.name).join(', ')}`)
      this.connection.console.log(`[Rewriter] Loaded ${postRewriters.length} post-rewriters: ${postRewriters.map(r => r.name).join(', ')}`)

      if (warnings.length > 0) {
        // Log each warning individually
        warnings.forEach(warning => {
          this.connection.console.warn(`Rewriter: ${warning}`)
        })

        // Show a single combined warning message
        const message = warnings.length === 1
          ? `Herb Rewriter: ${warnings[0]}`
          : `Herb Rewriters (${warnings.length} failed):\n${warnings.map((w, i) => `${i + 1}. ${w}`).join('\n')}`

        if (this.capabilities.hasShowDocument) {
          this.connection.window.showWarningMessage(message, { title: OPEN_CONFIG_ACTION }).then(action => {
            if (action?.title === OPEN_CONFIG_ACTION) {
              const configPath = `${this.project.root}/.herb.yml`
              this.connection.window.showDocument({ uri: `file://${configPath}`, takeFocus: true })
            }
          })
        } else {
          this.connection.window.showWarningMessage(message)
        }
      }
    } catch (error) {
      if (generation !== this.rewriterLoadGeneration) return

      this.connection.console.error(`Failed to load rewriters: ${error}`)
      this.preRewriters = []
      this.postRewriters = []
      this.rewriterBaseDirs = {}
    }
  }

  async formatOnSave(document: TextDocument, reason: TextDocumentSaveReason, textOverride?: string): Promise<TextEdit[]> {
    this.connection.console.log(`[Formatting] formatOnSave called for ${document.uri}`)

    if (reason !== TextDocumentSaveReason.Manual) {
      this.connection.console.log(`[Formatting] Skipping: reason=${reason} (not manual)`)

      return []
    }

    const filePath = pathFromUri(document.uri)

    if (!this.shouldFormatFile(filePath)) {
      this.connection.console.log(`[Formatting] Skipping: file not in formatter config`)

      return []
    }

    return this.performFormatting({ textDocument: { uri: document.uri }, options: { tabSize: 2, insertSpaces: true } }, textOverride)
  }

  private shouldFormatFile(filePath: string): boolean {
    if (isConfigDocument(filePath)) return false
    if (!this.config) return true

    const relativePath = filePath.replace(this.project.root + '/', '')
    if (!this.config.isTemplateFormatIncludedForTool(relativePath, 'formatter')) return false

    const hasConfigFile = Config.exists(this.config.projectPath)
    if (!hasConfigFile) return true

    return this.config.isFormatterEnabledForPath(relativePath)
  }

  private async getConfigWithSettings(uri: string): Promise<Config | undefined> {
    const settings = await this.project.settingsFor(uri)

    if (!this.config) return undefined

    const projectFormatter = this.config.formatter || {}

    return {
      ...this.config,
      parserOptions: this.config.parserOptions,
      formatter: {
        ...projectFormatter,
        indentWidth: settings?.formatter?.indentWidth ?? projectFormatter.indentWidth,
        indentStyle: settings?.formatter?.indentStyle ?? projectFormatter.indentStyle,
        maxLineLength: settings?.formatter?.maxLineLength ?? projectFormatter.maxLineLength
      }
    } as Config
  }

  private async performFormatting(params: DocumentFormattingParams, textOverride?: string): Promise<TextEdit[]> {
    const document = this.documents.get(params.textDocument.uri)

    if (!document) {
      return []
    }

    try {
      const text = textOverride ?? document.getText()
      const config = await this.getConfigWithSettings(params.textDocument.uri)

      this.connection.console.log(`[Formatting] Creating formatter with ${this.preRewriters.length} pre-rewriters, ${this.postRewriters.length} post-rewriters`)

      if (this.failedRewriters.size > 0) {
        const failedList = Array.from(this.failedRewriters.entries())
        const message = failedList.length === 1
          ? `Herb Rewriter "${failedList[0][0]}" is not available: ${failedList[0][1]}`
          : `Herb Rewriters (${failedList.length} not available):\n${failedList.map(([name, error], i) => `${i + 1}. ${name}: ${error}`).join('\n')}`

        if (this.capabilities.hasShowDocument) {
          this.connection.window.showWarningMessage(message, { title: OPEN_CONFIG_ACTION }).then(action => {
            if (action?.title === OPEN_CONFIG_ACTION) {
              const configPath = `${this.project.root}/.herb.yml`
              this.connection.window.showDocument({ uri: `file://${configPath}`, takeFocus: true })
            }
          })
        } else {
          this.connection.window.showWarningMessage(message)
        }
      }

      const formatter = Formatter.from(this.project.herbBackend, config, {
        preRewriters: this.preRewriters,
        postRewriters: this.postRewriters,
        baseDir: this.rewriterBaseDir,
        rewriterBaseDirs: this.rewriterBaseDirs
      })

      let newText = formatter.format(text)

      if (!newText.endsWith('\n')) {
        newText = newText + '\n'
      }

      if (newText === text) {
        return []
      }

      const range: Range = {
        start: Position.create(0, 0),
        end: Position.create(document.lineCount, 0)
      }

      return [{ range, newText }]
    } catch (error) {
      this.connection.console.error(`Formatting failed: ${error}`)

      return []
    }
  }

  async formatDocument(params: DocumentFormattingParams): Promise<TextEdit[]> {
    if (isConfigDocument(params.textDocument.uri)) {
      return []
    }

    const settings = await this.project.settingsFor(params.textDocument.uri)

    if (settings?.formatter?.enabled === false) {
      return []
    }

    const filePath = pathFromUri(params.textDocument.uri)

    if (!this.shouldFormatFile(filePath)) {
      return []
    }

    return this.performFormatting(params)
  }


  private async performRangeFormatting(params: DocumentRangeFormattingParams): Promise<TextEdit[]> {
    const document = this.documents.get(params.textDocument.uri)

    if (!document) {
      return []
    }

    try {
      const config = await this.getConfigWithSettings(params.textDocument.uri)
      const formatter = Formatter.from(this.project.herbBackend, config, {
        preRewriters: this.preRewriters,
        postRewriters: this.postRewriters,
        baseDir: this.rewriterBaseDir,
        rewriterBaseDirs: this.rewriterBaseDirs
      })

      const rangeText = document.getText(params.range)
      const lines = rangeText.split('\n')

      let minIndentLevel = Infinity
      const indentWidth = config?.formatter?.indentWidth ?? defaultFormatOptions.indentWidth
      const indentStyle = config?.formatter?.indentStyle ?? defaultFormatOptions.indentStyle

      const indentLevelOf = (indent: string): number =>
        indentStyle === 'tab' ? indent.replace(/ /g, '').length : Math.floor(indent.length / indentWidth)

      const indentStringFor = (level: number): string =>
        indentStyle === 'tab' ? '\t'.repeat(level) : ' '.repeat(level * indentWidth)

      for (const line of lines) {
        const trimmedLine = line.trim()

        if (trimmedLine !== '') {
          const indent = line.match(/^\s*/)?.[0] || ''
          const indentLevel = indentLevelOf(indent)

          minIndentLevel = Math.min(minIndentLevel, indentLevel)
        }
      }

      if (minIndentLevel === Infinity) {
        minIndentLevel = 0
      }

      if (this.changesPreservedElement(document, params.range, minIndentLevel > 0)) {
        this.connection.console.log(`[Formatting] Skipping range: it would change an element with a herb:formatter ignore:content directive`)

        return []
      }

      let textToFormat = rangeText

      if (minIndentLevel > 0) {
        const minIndentString = indentStringFor(minIndentLevel)

        textToFormat = lines.map(line => {
          if (line.trim() === '') {
            return line
          }

          return line.startsWith(minIndentString) ? line.slice(minIndentString.length) : line
        }).join('\n')
      }

      let formattedText = formatter.format(textToFormat)

      if (minIndentLevel > 0) {
        const formattedLines = formattedText.split('\n')
        const indentString = indentStringFor(minIndentLevel)

        formattedText = formattedLines.map((line: string, _index: number) => {
          if (line.trim() === '') {
            return line
          }

          return indentString + line
        }).join('\n')
      }

      if (formattedText === rangeText) {
        return []
      }

      return [{ range: params.range, newText: formattedText }]
    } catch (error) {
      this.connection.console.error(`Range formatting failed: ${error}`)

      return []
    }
  }

  /**
   * A selection is formatted on its own and indented again afterwards, so a preserved element only
   * stays unchanged when the selection holds all of it and no line is indented again.
   */
  private changesPreservedElement(document: TextDocument, range: Range, reindents: boolean): boolean {
    const text = document.getText()

    if (!text.includes(IGNORE_CONTENT_DIRECTIVE)) return false

    const rangeStart = document.offsetAt(range.start)
    const rangeEnd = document.offsetAt(range.end)

    return findPreservedElements(this.project.herbBackend.parse(text, this.config?.parserOptions ?? {}).value, text).some(({ start, bodyStart, bodyEnd, end }) => {
      if (rangeEnd <= bodyStart || rangeStart >= bodyEnd) return false
      if (rangeStart > start || rangeEnd < end) return true

      return reindents && text.slice(bodyStart, bodyEnd).includes("\n")
    })
  }

  async formatRange(params: DocumentRangeFormattingParams): Promise<TextEdit[]> {
    if (isConfigDocument(params.textDocument.uri)) {
      return []
    }

    const filePath = pathFromUri(params.textDocument.uri)

    if (!this.shouldFormatFile(filePath)) {
      return []
    }

    return this.performRangeFormatting(params)
  }

}
