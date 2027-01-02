import * as assert from 'assert'
import * as path from 'path'
import * as vscode from 'vscode'

import { ContentMapperRegistration, contentMapperContribution, isContentMapped } from '../content-mapper'

import type { ContentMapperContribution, LspMiddleware, TypeScriptAPI } from '../content-mapper'

suite('content mapper', () => {
  const extensionUri = vscode.Uri.file(path.join(path.sep, 'extensions', 'herb-lsp'))
  const context = { extension: { id: 'marcoroth.herb-lsp' } as vscode.Extension<unknown>, extensionUri }
  const template = { uri: vscode.Uri.file(path.join(path.sep, 'store', 'app', 'views', 'a.html.erb')) }
  const page = { uri: vscode.Uri.file(path.join(path.sep, 'store', 'public', 'a.html')) }

  const client = { registerOnTypeFormatting: () => undefined }

  function typescriptExtension() {
    const registered: [string, ContentMapperContribution[]][] = []
    const disposed: string[] = []
    const middleware = new Map<string, LspMiddleware>()
    const serverInitialized = new vscode.EventEmitter<unknown>()

    const api: TypeScriptAPI = {
      onLanguageServerInitialized: serverInitialized.event,
      registerContentMappers(contributorId, contributions) {
        registered.push([contributorId, contributions])

        return new vscode.Disposable(() => disposed.push(contributorId))
      },
      registerLspMiddleware(method, transform) {
        middleware.set(method, transform)

        return new vscode.Disposable(() => middleware.delete(method))
      },
    }

    return { registered, disposed, middleware, serverInitialized, extension: { activate: async () => api } }
  }

  test('runs the content mapper bundled with the extension', () => {
    const { extensions, inferredProjectContribution: { manifest } } = contentMapperContribution(extensionUri)
    const directory = vscode.Uri.joinPath(extensionUri, 'dist', 'content-mapper')

    assert.deepStrictEqual(extensions, ['.html.erb', '.html.herb'])
    assert.strictEqual(manifest.name, '@herb-tools/ts-content-mapper')
    assert.strictEqual(manifest.cwd.fsPath, directory.fsPath)
    assert.deepStrictEqual(manifest.exec, [
      process.execPath,
      path.join(directory.fsPath, 'server.js'),
      '--elements-module',
      `${directory.fsPath.replaceAll('\\', '/')}/elements.js`,
    ])
  })

  test('only maps templates on disk', () => {
    assert.strictEqual(isContentMapped(template), true)
    assert.strictEqual(isContentMapped({ uri: template.uri.with({ path: '/store/a.HTML.HERB' }) }), true)
    assert.strictEqual(isContentMapped({ uri: template.uri.with({ scheme: 'git' }) }), false)
    assert.strictEqual(isContentMapped(page), false)
  })

  test('registers once, when the first template is opened', async () => {
    const { registered, disposed, extension } = typescriptExtension()
    const registration = new ContentMapperRegistration(context, client, () => extension)

    await registration.registerFor([page])
    assert.deepStrictEqual(registered, [])

    await Promise.all([registration.registerFor([template]), registration.registerFor([template])])
    assert.deepStrictEqual(registered, [['marcoroth.herb-lsp', [contentMapperContribution(extensionUri)]]])

    await registration.dispose()
    assert.deepStrictEqual(disposed, ['marcoroth.herb-lsp'])
  })

  test('only takes errors in templates from TypeScript', async () => {
    const { middleware, extension } = typescriptExtension()
    const registration = new ContentMapperRegistration(context, client, () => extension)
    const script = { uri: vscode.Uri.file(path.join(path.sep, 'store', 'app', 'a.ts')) }

    await registration.registerFor([template])

    middleware.delete('textDocument/diagnostic')

    assert.deepStrictEqual([...middleware.keys()], [
      'textDocument/completion',
      'textDocument/documentHighlight',
      'textDocument/documentSymbol',
      'textDocument/foldingRange',
      'textDocument/formatting',
      'textDocument/hover',
      'textDocument/inlayHint',
      'textDocument/onTypeFormatting',
      'textDocument/rangeFormatting',
      'textDocument/selectionRange',
    ])

    for (const transform of middleware.values()) {
      assert.strictEqual(transform('result', { params: { textDocument: { uri: template.uri.toString() } } }), null)
      assert.strictEqual(transform('result', { params: { textDocument: { uri: script.uri.toString() } } }), 'result')
    }

    await registration.dispose()
    assert.strictEqual(middleware.size, 0)
  })

  test('registers Herb for formatting while typing after TypeScript', async () => {
    const registrations: string[][] = []
    const disposed: string[][] = []
    const { middleware, serverInitialized, extension } = typescriptExtension()

    const registration = new ContentMapperRegistration(context, {
      registerOnTypeFormatting(patterns) {
        registrations.push(patterns)

        return new vscode.Disposable(() => disposed.push(patterns))
      },
    }, () => extension)

    function report(uri: vscode.Uri) {
      assert.strictEqual(middleware.get('textDocument/diagnostic')?.('errors', { params: { textDocument: { uri: uri.toString() } } }), 'errors')
    }

    await registration.registerFor([template])
    report(vscode.Uri.file(path.join(path.sep, 'store', 'app', 'a.ts')))
    assert.deepStrictEqual(registrations, [])

    report(template.uri)
    report(template.uri)
    assert.deepStrictEqual(registrations, [['**/*.html.erb', '**/*.html.herb']])

    serverInitialized.fire(undefined)
    report(template.uri)
    assert.strictEqual(registrations.length, 2)

    await registration.registerFor([template])
    report(template.uri)
    assert.strictEqual(registrations.length, 3)
    assert.strictEqual(disposed.length, 2)

    await registration.dispose()
    assert.strictEqual(disposed.length, 3)
  })

  test('registers once the TypeScript extension is installed', async () => {
    const { registered, extension } = typescriptExtension()
    let installed = false
    const registration = new ContentMapperRegistration(context, client, () => installed ? extension : undefined)

    await registration.registerFor([template])
    assert.strictEqual(registered.length, 0)

    installed = true
    await registration.registerFor([template])
    assert.strictEqual(registered.length, 1)
  })

  test('does nothing when the TypeScript extension has no content mapper API', async () => {
    const registration = new ContentMapperRegistration(context, client, () => ({ activate: async () => undefined }))

    await registration.registerFor([template])
    await registration.dispose()
  })
})
