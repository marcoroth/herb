import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, it, expect, afterEach, beforeEach, beforeAll, vi } from 'vitest'

import { Connection } from 'vscode-languageserver/node'
import { TextDocument } from 'vscode-languageserver-textdocument'

import { AutofixService } from '../src/autofix_service'
import { LinterService } from '../src/linter_service'
import { Config } from '@herb-tools/config'
import { Herb } from '@herb-tools/node-wasm'
import { writeCustomRule } from './helpers/custom_rule'

import type { ProjectIndex } from '@herb-tools/analysis/node'
import type { Capabilities } from '../src/capabilities'
import type { Project } from '../src/project'
import type { PersonalHerbSettings, UserSettings } from '../src/user_settings'

describe('AutofixService', () => {
  let connection: Connection
  let autofixService: AutofixService

  const projectWith = (settings: Partial<PersonalHerbSettings> | Promise<Partial<PersonalHerbSettings>> = {}, root = '/test') => {
    const project = { root, settingsFor: async () => settings } as unknown as Project
    const linterService = new LinterService(connection, {} as UserSettings, {} as Capabilities, project, {} as ProjectIndex)

    return Object.assign(project, { linterService })
  }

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

    autofixService = new AutofixService(connection, projectWith())
  })

  describe('autofix', () => {
    it('should return empty array when there are no offenses', async () => {
      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, '<div>test</div>\n')
      const result = await autofixService.autofix(document)

      expect(result).toEqual([])
    })

    it('should fix uppercase tag names', async () => {
      const input = '<DIV><SPAN>test</SPAN></DIV>\n'
      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, input)
      const result = await autofixService.autofix(document)

      expect(result).toHaveLength(1)
      expect(result[0].newText).toBe('<div><span>test</span></div>\n')
    })

    it('should return empty array when text is unchanged after autofix', async () => {
      const input = '<div>test</div>\n'
      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, input)
      const result = await autofixService.autofix(document)

      expect(result).toEqual([])
    })

    it('should handle multiple fixable offenses', async () => {
      const input = '<DIV><SPAN>test</SPAN><P>paragraph</P></DIV>\n'
      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, input)
      const result = await autofixService.autofix(document)

      expect(result).toHaveLength(1)
      expect(result[0].newText).toBe('<div><span>test</span><p>paragraph</p></div>\n')
    })

    it('should handle ERB content correctly', async () => {
      const input = '<DIV><% if true %><SPAN>test</SPAN><% end %></DIV>\n'
      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, input)
      const result = await autofixService.autofix(document)

      expect(result).toHaveLength(1)
      expect(result[0].newText).toBe('<div><% if true %><span>test</span><% end %></div>\n')
    })

    it('should handle documents with no fixable offenses', async () => {
      const input = '<h2>Content<h3>'
      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, input)
      const result = await autofixService.autofix(document)

      expect(result).toEqual([])
    })

    it('should replace the full document range', async () => {
      const input = '<DIV>test</DIV>\n'
      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, input)
      const result = await autofixService.autofix(document)

      expect(result).toHaveLength(1)
      expect(result[0].range).toEqual({
        start: { line: 0, character: 0 },
        end: { line: 1, character: 0 }
      })
    })

    it('should not return an edit when the document changes while the lint context resolves', async () => {
      let resolveSettings: (settings: Partial<PersonalHerbSettings>) => void = () => {}
      const settings = new Promise<Partial<PersonalHerbSettings>>(resolve => { resolveSettings = resolve })
      const project = projectWith(settings)
      const service = new AutofixService(connection, project)

      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, '<DIV>test</DIV>\n')
      const pending = service.autofix(document)

      TextDocument.update(document, [{ text: '<DIV>test</DIV>\n<p>typed while saving</p>\n' }], 2)
      resolveSettings({})

      expect(await pending).toEqual([])
    })
  })

  describe('with custom config', () => {
    it('should respect config rules', async () => {
      const config = Config.fromObject({
        linter: {
          enabled: true,
          rules: {
            'html-tag-name-lowercase': { enabled: false }
          }
        }
      }, { projectPath: '/test', version: '0.12.0' })

      autofixService.setConfig(config)

      const input = '<DIV>test</DIV>\n'
      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, input)
      const result = await autofixService.autofix(document)

      expect(result).toEqual([])
    })

    it('should fix framework-scoped rules when the project configures their framework', async () => {
      const config = Config.fromObject({
        framework: 'actionview',
        linter: { enabled: true }
      }, { projectPath: '/test', version: '0.12.0' })

      autofixService.setConfig(config)

      const input = '<%= "Sale".html_safe %>\n'
      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, input)
      const result = await autofixService.autofix(document)

      expect(result[0].newText).not.toContain('html_safe')
    })

    it('should leave framework-scoped rules alone when the project configures another framework', async () => {
      const config = Config.fromObject({
        framework: 'sinatra',
        linter: { enabled: true }
      }, { projectPath: '/test', version: '0.12.0' })

      autofixService.setConfig(config)

      const input = '<%= "Sale".html_safe %>\n'
      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, input)
      const result = await autofixService.autofix(document)

      expect(result).toEqual([])
    })

    it('should rebuild linter when config changes', async () => {
      const config1 = Config.fromObject({
        linter: { enabled: true }
      }, { projectPath: '/test', version: '0.12.0' })

      autofixService.setConfig(config1)

      const input = '<DIV>test</DIV>\n'
      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, input)
      const result1 = await autofixService.autofix(document)

      expect(result1).toHaveLength(1)

      const config2 = Config.fromObject({
        linter: {
          enabled: true,
          rules: {
            'html-tag-name-lowercase': { enabled: false }
          }
        }
      }, { projectPath: '/test', version: '0.12.0' })

      autofixService.setConfig(config2)

      const result2 = await autofixService.autofix(document)

      expect(result2).toEqual([])
    })
  })

  describe('with custom rules', () => {
    let root: string

    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), 'herb-autofix-service-'))
    })

    afterEach(() => {
      rmSync(root, { recursive: true, force: true })
    })

    it('should keep the disable comment of a custom rule that has the former name of a built-in rule', async () => {
      const project = projectWith({}, root)
      const service = new AutofixService(connection, project)
      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, '<p></p> <%# herb:disable erb-requires-trailing-newline %>\n')

      expect((await service.autofix(document)).map(edit => edit.newText)).toEqual(['<p></p> <%# herb:disable erb-require-trailing-newline %>\n'])

      writeCustomRule(root, 'erb-requires-trailing-newline')
      project.linterService.rebuildLinter()

      expect(await service.autofix(document)).toEqual([])
    })
  })

  describe('with a resolved indent style', () => {
    it('should fix indentation to the style the diagnostics were reported against', async () => {
      const project = projectWith({ formatter: { indentStyle: 'tab', indentWidth: 2 } })
      const service = new AutofixService(connection, project)

      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, '<div>\n  <span>test</span>\n</div>\n')
      const result = await service.autofix(document)

      expect(result).toHaveLength(1)
      expect(result[0].newText).toBe('<div>\n\t<span>test</span>\n</div>\n')
    })

    it('should leave indentation alone when the style already matches', async () => {
      const project = projectWith({ formatter: { indentStyle: 'tab', indentWidth: 2 } })
      const service = new AutofixService(connection, project)

      const document = TextDocument.create('file:///test/file.erb', 'erb', 1, '<div>\n\t<span>test</span>\n</div>\n')
      const result = await service.autofix(document)

      expect(result).toEqual([])
    })
  })
})
