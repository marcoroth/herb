import dedent from 'dedent'

import { describe, it, expect, beforeEach, beforeAll, vi } from 'vitest'

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

import { Connection, DocumentFormattingParams, DocumentRangeFormattingParams, Range, Position, TextDocumentSaveReason } from 'vscode-languageserver/node'
import { TextDocument } from 'vscode-languageserver-textdocument'

import { FormattingProvider } from '../src/formatting_provider'
import { Project } from '../src/project'
import { Documents } from '../src/documents'
import { UserSettings } from '../src/user_settings'
import { Capabilities } from '../src/capabilities'

import { HTMLNoDuplicateAttributesRule, Linter } from '@herb-tools/linter'
import { Herb } from '@herb-tools/node-wasm'
import { Config } from '@herb-tools/config'

describe('FormattingProvider', () => {
  let connection: Connection
  let documents: Documents
  let project: Project
  let userSettings: UserSettings
  let formattingProvider: FormattingProvider

  beforeAll(async () => {
    await Herb.load()
  })

  beforeEach(() => {
    connection = {
      console: {
        log: vi.fn(),
        error: vi.fn()
      }
    } as unknown as Connection

    documents = {
      get: vi.fn()
    } as unknown as Documents

    project = {
      root: '/test/project',
      herbBackend: Herb,
      settingsFor: (uri: string) => userSettings.getDocumentSettings(uri)
    } as unknown as Project

    userSettings = {
      getDocumentSettings: vi.fn()
    } as unknown as UserSettings

    formattingProvider = new FormattingProvider(connection, documents, project, userSettings, {} as Capabilities)

    formattingProvider['config'] = {
      projectPath: '/test/project',
      formatter: {
        enabled: true,
        indentWidth: 2,
        maxLineLength: 80
      },
      isTemplateFormatIncludedForTool: () => true,
      isFormatterEnabledForPath: () => true
    } as unknown as Config
  })

  describe('formatDocument', () => {
    const params: DocumentFormattingParams = {
      textDocument: { uri: 'file:///test/file.erb' },
      options: { tabSize: 2, insertSpaces: true }
    }

    it('should handle null settings gracefully', async () => {
      vi.mocked(userSettings.getDocumentSettings).mockResolvedValue(null as any)

      const input = '<div>test</div>'
      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, input)
      vi.mocked(documents.get).mockReturnValue(document)

      const result = await formattingProvider.formatDocument(params)

      expect(result).toBeDefined()
      expect(result.length).toBeGreaterThan(0)
      expect(result[0].newText).toBe('<div>test</div>\n')
    })

    it('should handle settings without formatter property', async () => {
      vi.mocked(userSettings.getDocumentSettings).mockResolvedValue({} as any)

      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, '<div>test</div>')
      vi.mocked(documents.get).mockReturnValue(document)

      const result = await formattingProvider.formatDocument(params)

      expect(result).toBeDefined()
      expect(result.length).toBeGreaterThan(0)
    })

    it('should respect formatter.enabled = false in settings', async () => {
      vi.mocked(userSettings.getDocumentSettings).mockResolvedValue({
        formatter: { enabled: false }
      } as any)

      const result = await formattingProvider.formatDocument(params)

      expect(result).toEqual([])
    })

    it('should use default options when settings are null', async () => {
      vi.mocked(userSettings.getDocumentSettings).mockResolvedValue(null as any)

      const input = dedent`
        <div>
        <h1>Title</h1>
        <p>Some content that is long enough to force multi-line formatting</p>
        <div>
        <span>Nested content</span>
        </div>
        </div>
      `
      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, input)
      vi.mocked(documents.get).mockReturnValue(document)

      const result = await formattingProvider.formatDocument(params)

      const expected = dedent`
        <div>
          <h1>Title</h1>
          <p>Some content that is long enough to force multi-line formatting</p>

          <div>
            <span>Nested content</span>
          </div>
        </div>
      ` + '\n'

      expect(result[0].newText).toBe(expected)
    })

    it('should merge settings properly when available', async () => {
      vi.mocked(userSettings.getDocumentSettings).mockResolvedValue({
        formatter: {
          enabled: true,
          indentWidth: 4,
          maxLineLength: 120
        }
      } as any)

      const input = dedent`
        <div>
        <h1>Title</h1>
        <p>Content with multiple elements</p>
        <div>
        <span>Nested</span>
        </div>
        </div>
      `
      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, input)
      vi.mocked(documents.get).mockReturnValue(document)

      const result = await formattingProvider.formatDocument(params)

      const expected = dedent`
        <div>
            <h1>Title</h1>
            <p>Content with multiple elements</p>

            <div>
                <span>Nested</span>
            </div>
        </div>
      ` + '\n'

      expect(result[0].newText).toBe(expected)
    })

    it('keeps herb:disable on the opening tag when formatting preserved content', async () => {
      const disable = '<%# herb:disable html-no-duplicate-attributes %>'
      const preserved = '<%# herb:formatter ignore:content %>\nA\nB\n'
      const input = `<p id="a" id="b">${disable}<span>${preserved}</span></p>\n`
      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, input)

      vi.mocked(userSettings.getDocumentSettings).mockResolvedValue({})
      vi.mocked(documents.get).mockReturnValue(document)

      const edits = await formattingProvider.formatDocument(params)
      const formatted = TextDocument.applyEdits(document, edits)
      const linter = new Linter(Herb, [HTMLNoDuplicateAttributesRule])

      expect(formatted).toContain(`<p id="a" id="b"> ${disable}`)
      expect(linter.lint(formatted).offenses).toHaveLength(0)
    })

    it('should return empty array when document is not found', async () => {
      vi.mocked(userSettings.getDocumentSettings).mockResolvedValue({} as any)
      vi.mocked(documents.get).mockReturnValue(undefined)

      const result = await formattingProvider.formatDocument(params)

      expect(result).toEqual([])
    })

    it('should handle formatting errors gracefully', async () => {
      vi.mocked(userSettings.getDocumentSettings).mockResolvedValue({} as any)

      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, '<div><% if true %></div><% end %>')
      vi.mocked(documents.get).mockReturnValue(document)

      const result = await formattingProvider.formatDocument(params)

      expect(result).toBeDefined()
    })

    it('should handle ERB content correctly', async () => {
      vi.mocked(userSettings.getDocumentSettings).mockResolvedValue({} as any)

      const input = '<div><% if user.admin? %><p>Admin</p><% end %></div>'
      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, input)
      vi.mocked(documents.get).mockReturnValue(document)

      const result = await formattingProvider.formatDocument(params)

      const expected = dedent`
        <div>
          <% if user.admin? %>
            <p>Admin</p>
          <% end %>
        </div>
      ` + '\n'

      expect(result[0].newText).toBe(expected)
    })

    it('should add trailing newline to formatted document', async () => {
      vi.mocked(userSettings.getDocumentSettings).mockResolvedValue({} as any)

      const input = '<div>test</div>'
      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, input)
      vi.mocked(documents.get).mockReturnValue(document)

      const result = await formattingProvider.formatDocument(params)

      expect(result[0].newText).toBe('<div>test</div>\n')
      expect(result[0].newText.endsWith('\n')).toBe(true)
    })

    it('should add trailing newline even when input already has content after last tag', async () => {
      vi.mocked(userSettings.getDocumentSettings).mockResolvedValue({} as any)

      const input = '<div>test</div>extra'
      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, input)
      vi.mocked(documents.get).mockReturnValue(document)

      const result = await formattingProvider.formatDocument(params)

      expect(result[0].newText.endsWith('\n')).toBe(true)
    })
  })

  describe('non-HTML templates', () => {
    const source = '<div><p>   Not formatted   </p></div>\n'

    const format = async (file: string, include: string[]) => {
      const uri = `file:///test/project/${file}`

      vi.mocked(userSettings.getDocumentSettings).mockResolvedValue(null as any)
      vi.mocked(documents.get).mockReturnValue(TextDocument.create(uri, 'erb', 1, source))

      formattingProvider['config'] = Config.fromObject({ formatter: { enabled: true, include } }, { projectPath: '/test/project' })

      const edits = await formattingProvider.formatDocument({ textDocument: { uri }, options: { tabSize: 2, insertSpaces: true } })
      const rangeEdits = await formattingProvider.formatRange({ textDocument: { uri }, range: Range.create(0, 0, 1, 0), options: { tabSize: 2, insertSpaces: true } })
      const saveEdits = await formattingProvider.formatOnSave(documents.get(uri)!, TextDocumentSaveReason.Manual)

      expect(saveEdits).toEqual(edits)
      expect(rangeEdits).toHaveLength(edits.length)

      return edits
    }

    it('should leave a template alone when no pattern names its format', async () => {
      expect(await format('message.text.erb', [])).toEqual([])
      expect(await format('message.text.erb', ['**/*.erb'])).toEqual([])
      expect(await format('template.erb', [])).toEqual([])
      expect(await format('template.erb', ['**/*.erb'])).toEqual([])
    })

    it('should format a template when a pattern names its format', async () => {
      expect(await format('message.text.erb', ['**/*.text.erb'])).toHaveLength(1)
      expect(await format('template.erb', ['**/+([^.]).erb'])).toHaveLength(1)
    })

    it('should match patterns against the decoded document path', async () => {
      const include = ['mailers/my message.text.erb']

      expect(await format('mailers/my%20message.text.erb', include)).toHaveLength(1)
      expect(await format('mailers/my%20other%20message.text.erb', include)).toEqual([])
    })

    it('should format an HTML template', async () => {
      expect(await format('page.html.erb', [])).toHaveLength(1)
    })
  })

  describe('formatDocument with no settings', () => {
    it('should format even with null settings', async () => {
      const params: DocumentFormattingParams = {
        textDocument: { uri: 'file:///test/file.erb' },
        options: { tabSize: 2, insertSpaces: true }
      }

      vi.mocked(userSettings.getDocumentSettings).mockResolvedValue(null as any)

      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, '<div>test</div>')
      vi.mocked(documents.get).mockReturnValue(document)

      const result = await formattingProvider.formatDocument(params)

      expect(result).toBeDefined()
      expect(result.length).toBeGreaterThan(0)
    })
  })

  describe('formatRange', () => {
    const createRangeParams = (range: Range): DocumentRangeFormattingParams => ({
      textDocument: { uri: 'file:///test/file.erb' },
      range,
      options: { tabSize: 2, insertSpaces: true }
    })

    it('should format a selected range', async () => {
      vi.mocked(userSettings.getDocumentSettings).mockResolvedValue({} as any)

      const input = dedent`
        <div>
          <span>unformatted</span><p>content</p>
        </div>
      `
      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, input)
      vi.mocked(documents.get).mockReturnValue(document)

      const range: Range = {
        start: Position.create(1, 2),
        end: Position.create(1, 37)
      }

      const params = createRangeParams(range)
      const result = await formattingProvider.formatRange(params)

      expect(result).toBeDefined()

      if (result.length > 0) {
        expect(result[0].range).toEqual(range)
      }
    })

    it('should format even when formatter.enabled = false (explicit user action)', async () => {
      vi.mocked(userSettings.getDocumentSettings).mockResolvedValue({
        formatter: { enabled: false }
      } as any)

      const input = '<div><span>test</span></div>'
      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, input)

      vi.mocked(documents.get).mockReturnValue(document)

      const params = createRangeParams({
        start: Position.create(0, 0),
        end: Position.create(0, 28)
      })

      const result = await formattingProvider.formatRange(params)

      expect(result).toBeDefined()
    })

    it('should handle null settings gracefully', async () => {
      vi.mocked(userSettings.getDocumentSettings).mockResolvedValue(null as any)

      const input = '<div><span>test</span></div>'
      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, input)

      vi.mocked(documents.get).mockReturnValue(document)

      const range: Range = {
        start: Position.create(0, 5),
        end: Position.create(0, 22)
      }

      const params = createRangeParams(range)
      const result = await formattingProvider.formatRange(params)

      expect(result).toBeDefined()
    })

    it('should return empty array when document is not found', async () => {
      vi.mocked(userSettings.getDocumentSettings).mockResolvedValue({} as any)
      vi.mocked(documents.get).mockReturnValue(undefined)

      const params = createRangeParams({
        start: Position.create(0, 0),
        end: Position.create(0, 10)
      })

      const result = await formattingProvider.formatRange(params)

      expect(result).toEqual([])
    })

    it('should handle ERB content in range', async () => {
      vi.mocked(userSettings.getDocumentSettings).mockResolvedValue({} as any)

      const input = '<div><% if user.admin? %><p>Admin</p><% end %></div>'
      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, input)

      vi.mocked(documents.get).mockReturnValue(document)

      const range: Range = {
        start: Position.create(0, 5),
        end: Position.create(0, 44)
      }

      const params = createRangeParams(range)
      const result = await formattingProvider.formatRange(params)

      expect(result).toBeDefined()
      if (result.length > 0) {
        expect(result[0].newText).toContain('<% if user.admin? %>')
      }
    })

    it('should preserve base indentation', async () => {
      vi.mocked(userSettings.getDocumentSettings).mockResolvedValue({} as any)

      const input = dedent`
        <div>
            <span>test</span><p>content</p>
        </div>
      `
      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, input)
      vi.mocked(documents.get).mockReturnValue(document)

      const range: Range = {
        start: Position.create(1, 4),
        end: Position.create(1, 34)
      }

      const params = createRangeParams(range)
      const result = await formattingProvider.formatRange(params)

      expect(result).toBeDefined()

      if (result.length > 0) {
        expect(result[0].newText).toMatch(/^\s*<span>test<\/span>/)
      }
    })

    it('should NOT add trailing newline to range-formatted text', async () => {
      vi.mocked(userSettings.getDocumentSettings).mockResolvedValue({} as any)

      const input = '<div class="">test</div>'
      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, input)
      vi.mocked(documents.get).mockReturnValue(document)

      const range: Range = {
        start: Position.create(0, 12),
        end: Position.create(0, 12)
      }

      const params = createRangeParams(range)
      const result = await formattingProvider.formatRange(params)

      if (result.length > 0) {
        expect(result[0].newText.endsWith('\n')).toBe(false)
      }
    })

    it('should NOT add trailing newline when formatting a simple range (issue #1125)', async () => {
      vi.mocked(userSettings.getDocumentSettings).mockResolvedValue({} as any)

      const input = '<div><span>content</span></div>'
      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, input)
      vi.mocked(documents.get).mockReturnValue(document)

      const range: Range = {
        start: Position.create(0, 5),
        end: Position.create(0, 25)
      }

      const params = createRangeParams(range)
      const result = await formattingProvider.formatRange(params)

      if (result.length > 0) {
        expect(result[0].newText.endsWith('\n')).toBe(false)
      }
    })

    it('should preserve original trailing whitespace behavior in range formatting', async () => {
      vi.mocked(userSettings.getDocumentSettings).mockResolvedValue({} as any)

      const input = '<p>Hello</p>'
      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, input)
      vi.mocked(documents.get).mockReturnValue(document)

      const range: Range = {
        start: Position.create(0, 0),
        end: Position.create(0, 12)
      }

      const params = createRangeParams(range)
      const result = await formattingProvider.formatRange(params)

      if (result.length > 0) {
        expect(result[0].newText).toBe('<p>Hello</p>')
        expect(result[0].newText.endsWith('\n')).toBe(false)
      }
    })
  })

  describe('formatRange with a herb:formatter ignore:content directive', () => {
    const directive = '<%# herb:formatter ignore:content %>'

    const formatSelection = async (input: string, selection: string, settings: any = {}) => {
      vi.mocked(userSettings.getDocumentSettings).mockResolvedValue(settings)

      const document = TextDocument.create('file:///test/file.html.erb', 'erb', 1, input)
      vi.mocked(documents.get).mockReturnValue(document)

      const start = input.indexOf(selection)

      expect(start).toBeGreaterThanOrEqual(0)

      const edits = await formattingProvider.formatRange({
        textDocument: { uri: 'file:///test/file.html.erb' },
        range: { start: document.positionAt(start), end: document.positionAt(start + selection.length) },
        options: { tabSize: 2, insertSpaces: true }
      })

      return TextDocument.applyEdits(document, edits)
    }

    it('leaves a selection inside the preserved element alone', async () => {
      const input = `<p>📋 é</p>\n<div>${directive}\n1. Name:   a\n   2. Status: b\n</div>\n`

      expect(await formatSelection(input, '1. Name:   a\n   2. Status: b')).toBe(input)
    })

    it('leaves a selection alone that cuts through the preserved element', async () => {
      const input = `<div>${directive}\na\n   b\n</div>\n<p   >x</p>\n`

      expect(await formatSelection(input, '   b\n</div>\n<p   >x</p>')).toBe(input)
    })

    it('leaves an indented selection alone that would indent the preserved lines again', async () => {
      const input = `<main>\n\t<section>\n\t\t<div   >${directive}\n\t \ta\n\t\t\tb\n\t\t</div>\n\t</section>\n</main>\n`
      const selection = input.slice(input.indexOf('\t\t<div'), input.indexOf('\n\t</section>'))

      expect(await formatSelection(input, selection, { formatter: { indentStyle: 'tab' } })).toBe(input)
    })

    it('formats a selection that holds the whole element without indentation', async () => {
      const body = `${directive}\na\n   b\n`
      const input = `<div   hidden  >${body}</div>\n<p   >x</p>`

      const result = await formatSelection(input, input)

      expect(result).toContain(`<div hidden>${body}</div>`)
      expect(result).toContain('<p>x</p>')
    })

    describe('when a custom opener takes the directive', () => {
      const input = `<div>${directive}\n<p   >x</p>\n</div>\n`
      const formatted = '<div>\n  <%#  herb:formatter ignore:content %>\n\n  <p>x</p>\n</div>\n'

      beforeEach(() => {
        formattingProvider['config'] = Config.fromObject({ parser: { erb_openers: ['# '] } }, { projectPath: '/test/project' })
      })

      it('formats a selection inside the element', async () => {
        expect(await formatSelection(input, '<p   >x</p>')).toBe(`<div>${directive}\n<p>x</p>\n</div>\n`)
      })

      it('formats the element when the selection holds all of it', async () => {
        expect(await formatSelection(input, input.trimEnd())).toBe(formatted)
      })

      it('formats the element when formatting the document', async () => {
        vi.mocked(userSettings.getDocumentSettings).mockResolvedValue({})
        vi.mocked(documents.get).mockReturnValue(TextDocument.create('file:///test/file.html.erb', 'erb', 1, input))

        const edits = await formattingProvider.formatDocument({ textDocument: { uri: 'file:///test/file.html.erb' }, options: { tabSize: 2, insertSpaces: true } })

        expect(TextDocument.applyEdits(TextDocument.create('file:///test/file.html.erb', 'erb', 1, input), edits)).toBe(formatted)
      })

      it('still honors the file-wide ignore directive in the default ERB syntax', async () => {
        const input = '<%# herb:formatter ignore %>\n<div   >x</div>\n'
        const document = TextDocument.create('file:///test/file.html.erb', 'erb', 1, input)

        vi.mocked(userSettings.getDocumentSettings).mockResolvedValue({})
        vi.mocked(documents.get).mockReturnValue(document)

        const edits = await formattingProvider.formatDocument({ textDocument: { uri: document.uri }, options: { tabSize: 2, insertSpaces: true } })

        expect(TextDocument.applyEdits(document, edits)).toBe(input)
      })
    })

    it('formats a selection outside of the preserved element', async () => {
      const preserved = `<div>${directive}\na\n   b\n</div>`
      const input = `${preserved}\n<p   >x</p>\n`

      expect(await formatSelection(input, '<p   >x</p>')).toBe(`${preserved}\n<p>x</p>\n`)
    })
  })

  describe('formatRange with no settings', () => {
    it('should format range even with null settings', async () => {
      vi.mocked(userSettings.getDocumentSettings).mockResolvedValue(null as any)

      const input = '<div><span>test</span></div>'
      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, input)

      vi.mocked(documents.get).mockReturnValue(document)

      const range: Range = {
        start: Position.create(0, 5),
        end: Position.create(0, 22)
      }

      const params: DocumentRangeFormattingParams = {
        textDocument: { uri: 'file:///test/file.erb' },
        range,
        options: { tabSize: 2, insertSpaces: true }
      }

      const result = await formattingProvider.formatRange(params)

      expect(result).toBeDefined()
    })

    it('should calculate minimum indentation across all selected lines', async () => {
      const input = dedent`
        <div>
          <div>
            <div>
              <p>some <%= formatted %> text, that needs <% needs %> <% to_be_formatted %> without being reset to the <b><i>start of the line</i></b>.</p>
            </div>
          </div>
        </div>
      `

      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, input)
      vi.mocked(documents.get).mockReturnValue(document)

      const range: Range = {
        start: Position.create(3, 0),
        end: Position.create(3, 150)
      }

      const params: DocumentRangeFormattingParams = {
        textDocument: { uri: 'file:///test/file.erb' },
        range,
        options: { tabSize: 2, insertSpaces: true }
      }

      const result = await formattingProvider.formatRange(params)

      expect(result[0].newText).toBe(
        '      <p>\n' +
        '        some <%= formatted %> text, that needs <% needs %> <% to_be_formatted %>\n' +
        '        without being reset to the <b><i>start of the line</i></b>.\n' +
        '      </p>'
      )
    })
  })

  describe('custom rewriters', () => {
    function writeRewriter(directory: string, rewriterName: string) {
      mkdirSync(join(directory, '.herb/rewriters'), { recursive: true })

      writeFileSync(join(directory, `.herb/rewriters/${rewriterName}.mjs`), [
        'import { basename } from "node:path"',
        'class StringRewriter {}',
        'export default class extends StringRewriter {',
        `  get name() { return "${rewriterName}" }`,
        '  get description() { return "Appends its base directories" }',
        '  async initialize(context) { this.baseDir = context.baseDir }',
        `  rewrite(formatted, context) { return formatted + "<!-- ${rewriterName}: " + basename(this.baseDir) + ", " + basename(context.baseDir) + " -->" }`,
        '}',
      ].join('\n'))
    }

    it('loads custom rewriters from the workspace root and from the folder of a config file above it, each with its own baseDir', async () => {
      const configDir = mkdtempSync(join(tmpdir(), 'herb-ls-rewriters-'))
      const root = join(configDir, 'app')

      try {
        writeRewriter(configDir, 'config-rewriter')
        writeRewriter(root, 'root-rewriter')

        project = { ...project, root } as unknown as Project
        formattingProvider = new FormattingProvider(connection, documents, project, userSettings, {} as Capabilities)

        await formattingProvider.refreshConfig(Config.fromObject({
          formatter: { enabled: true, rewriter: { post: ['root-rewriter', 'config-rewriter'] } }
        }, { projectPath: configDir }))

        vi.mocked(userSettings.getDocumentSettings).mockResolvedValue(null as any)
        const uri = `file://${join(root, 'app/views/test.html.erb')}`

        vi.mocked(documents.get).mockReturnValue(TextDocument.create(uri, 'erb', 1, '<div>test</div>'))

        const result = await formattingProvider.formatDocument({
          textDocument: { uri },
          options: { tabSize: 2, insertSpaces: true }
        })

        const configName = basename(configDir)

        expect(result[0].newText).toBe(`<div>test</div><!-- root-rewriter: app, app --><!-- config-rewriter: ${configName}, ${configName} -->\n`)
      } finally {
        rmSync(configDir, { recursive: true, force: true })
      }
    })

    it('keeps the rewriters of the latest config when an earlier load finishes after it', async () => {
      const root = mkdtempSync(join(tmpdir(), 'herb-ls-rewriters-'))

      try {
        writeRewriter(root, 'root-rewriter')

        project = { ...project, root } as unknown as Project
        formattingProvider = new FormattingProvider(connection, documents, project, userSettings, {} as Capabilities)

        const withRewriter = Config.fromObject({ formatter: { enabled: true, rewriter: { post: ['root-rewriter'] } } }, { projectPath: root })
        const withoutRewriter = Config.fromObject({ formatter: { enabled: true } }, { projectPath: root })

        await Promise.all([
          formattingProvider.refreshConfig(withRewriter),
          formattingProvider.refreshConfig(withoutRewriter),
        ])

        vi.mocked(userSettings.getDocumentSettings).mockResolvedValue(null as any)
        const uri = `file://${join(root, 'app/views/test.html.erb')}`

        vi.mocked(documents.get).mockReturnValue(TextDocument.create(uri, 'erb', 1, '<div>test</div>'))

        const result = await formattingProvider.formatDocument({
          textDocument: { uri },
          options: { tabSize: 2, insertSpaces: true }
        })

        expect(result[0].newText).toBe('<div>test</div>\n')
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    })
  })
})
