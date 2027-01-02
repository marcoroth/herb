import { describe, test, expect, vi, beforeAll } from "vitest"

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { TextDocument } from "vscode-languageserver-textdocument"

import { LinterService } from "../src/linter_service"
import { UserSettings } from "../src/user_settings"
import { Capabilities } from "../src/capabilities"
import { Project } from "../src/project"
import { ProjectIndex } from "@herb-tools/analysis/node"
import { RenderGraph } from "@herb-tools/analysis"
import { Herb } from "@herb-tools/node-wasm"
import { Config } from "@herb-tools/config"

import type { Connection, InitializeParams } from "vscode-languageserver/node"

const GRAPHQL_TEMPLATE = `<%graphql query Products { id } %>\n`

describe("LinterService", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  const mockConnection = {
    workspace: {
      getConfiguration: vi.fn()
    },
    console: {
      log: vi.fn(),
      warn: vi.fn(),
      error: vi.fn()
    }
  } as unknown as Connection

  const mockParams: InitializeParams = {
    processId: null,
    rootUri: null,
    capabilities: {},
    workspaceFolders: null
  }

  const mockProject = {
    root: process.cwd()
  } as Project

  function projectFor(userSettings: UserSettings, root = process.cwd()): Project {
    return { root, settingsFor: (uri: string) => userSettings.getDocumentSettings(uri) } as unknown as Project
  }

  const capabilities = new Capabilities(mockParams)

  const index = new ProjectIndex({ root: mockProject.root, backend: Herb, logger: mockConnection.console })

  const createTestDocument = (content: string) => {
    return TextDocument.create("file:///test.html.erb", "erb", 1, content)
  }

  describe("lintDocument", () => {
    test("handles null settings gracefully", async () => {
      const userSettings = new UserSettings(mockConnection, capabilities)
      userSettings.getDocumentSettings = vi.fn().mockResolvedValue(null)

      const linterService = new LinterService(mockConnection, userSettings, capabilities, projectFor(userSettings), index)
      const textDocument = createTestDocument("<div>Test</div>\n")

      const result = await linterService.lintDocument(textDocument)

      expect(result).toBeDefined()
      expect(result.diagnostics.filter(diagnostic => diagnostic.code !== "herb-config-framework-option")).toEqual([])
    })

    test("handles undefined linter settings", async () => {
      const userSettings = new UserSettings(mockConnection, capabilities)
      userSettings.getDocumentSettings = vi.fn().mockResolvedValue({
        formatter: { enabled: true }
        // linter is undefined
      })

      const linterService = new LinterService(mockConnection, userSettings, capabilities, projectFor(userSettings), index)
      const textDocument = createTestDocument("<div>Test</div>\n")

      const result = await linterService.lintDocument(textDocument)

      expect(result).toBeDefined()
      expect(result.diagnostics).toBeDefined()
    })

    test("reports node and Prism offenses by UTF-16 position after an emoji", async () => {
      const userSettings = new UserSettings(mockConnection, capabilities)
      userSettings.getDocumentSettings = vi.fn().mockResolvedValue(null)

      const linterService = new LinterService(mockConnection, userSettings, capabilities, projectFor(userSettings), index)
      const textDocument = createTestDocument('😀<DIV></DIV>😀<%= eval("😀") %>\n')

      const { diagnostics } = await linterService.lintDocument(textDocument)
      const flagged = (code: string) => diagnostics.filter(diagnostic => diagnostic.code === code).map(({ range }) => textDocument.getText(range))

      expect(flagged("html-tag-name-lowercase")).toEqual(["DIV", "DIV"])
      expect(flagged("erb-no-eval")).toEqual(['eval("😀")'])
    })

    test("respects linter.enabled = false", async () => {
      const userSettings = new UserSettings(mockConnection, capabilities)
      userSettings.getDocumentSettings = vi.fn().mockResolvedValue({
        linter: { enabled: false }
      })

      const linterService = new LinterService(mockConnection, userSettings, capabilities, projectFor(userSettings), index)
      const textDocument = createTestDocument("<DIV>Test</DIV>\n")

      const result = await linterService.lintDocument(textDocument)

      expect(result.diagnostics).toEqual([])
    })

    test("lints when linter.enabled = true", async () => {
      const userSettings = new UserSettings(mockConnection, capabilities)
      userSettings.getDocumentSettings = vi.fn().mockResolvedValue({
        linter: { enabled: true }
      })

      const linterService = new LinterService(mockConnection, userSettings, capabilities, projectFor(userSettings), index)
      const textDocument = createTestDocument("<DIV><SPAN>Hello</SPAN></DIV>")

      const result = await linterService.lintDocument(textDocument)

      expect(result.diagnostics.length).toBeGreaterThan(0)
    })

    test("uses default settings when no configuration is provided", async () => {
      const userSettings = new UserSettings(mockConnection, capabilities)

      const linterService = new LinterService(mockConnection, userSettings, capabilities, projectFor(userSettings), index)
      const textDocument = createTestDocument("<DIV>Test</DIV>")

      const result = await linterService.lintDocument(textDocument)

      expect(result.diagnostics.length).toBeGreaterThan(0)
    })

    test("filters out parser-no-errors rule by default to avoid duplicate diagnostics", async () => {
      const userSettings = new UserSettings(mockConnection, capabilities)
      userSettings.getDocumentSettings = vi.fn().mockResolvedValue({
        linter: { enabled: true }
      })

      const linterService = new LinterService(mockConnection, userSettings, capabilities, projectFor(userSettings), index)
      const textDocument = createTestDocument("<h2>Content<h3>")

      const result = await linterService.lintDocument(textDocument)

      expect(result.diagnostics).toBeDefined()

      const parserErrorDiagnostics = result.diagnostics.filter(
        diagnostic => diagnostic.code === "parser-no-errors"
      )

      expect(parserErrorDiagnostics).toHaveLength(0)
    })

    test("passes the configured framework through to the rules", async () => {
      const userSettings = new UserSettings(mockConnection, capabilities)
      userSettings.getDocumentSettings = vi.fn().mockResolvedValue({ linter: { enabled: true } })

      const projectConfig = Config.fromObject({
        framework: "actionview",
        linter: { enabled: true, rules: {} }
      }, { projectPath: process.cwd() })

      const linterService = new LinterService(mockConnection, userSettings, capabilities, projectFor(userSettings), index)
      linterService.setConfig(projectConfig)

      const result = await linterService.lintDocument(createTestDocument("<div>Test</div>\n"))

      expect(result.diagnostics.map(diagnostic => diagnostic.code)).not.toContain("herb-config-framework-option")
    })

    test("runs framework-scoped rules when the project configures their framework", async () => {
      const userSettings = new UserSettings(mockConnection, capabilities)
      userSettings.getDocumentSettings = vi.fn().mockResolvedValue({ linter: { enabled: true } })

      const projectConfig = Config.fromObject({
        framework: "actionview",
        linter: { enabled: true, rules: {} }
      }, { projectPath: process.cwd() })

      const linterService = new LinterService(mockConnection, userSettings, capabilities, projectFor(userSettings), index)
      linterService.setConfig(projectConfig)

      const result = await linterService.lintDocument(createTestDocument(`<% render "shared/error" %>\n`))

      expect(result.diagnostics.map(diagnostic => diagnostic.code)).toContain("actionview-no-silent-render")
    })

    test("holds framework-scoped rules back when the project configures another framework", async () => {
      const userSettings = new UserSettings(mockConnection, capabilities)
      userSettings.getDocumentSettings = vi.fn().mockResolvedValue({ linter: { enabled: true } })

      const projectConfig = Config.fromObject({
        framework: "sinatra",
        linter: { enabled: true, rules: {} }
      }, { projectPath: process.cwd() })

      const linterService = new LinterService(mockConnection, userSettings, capabilities, projectFor(userSettings), index)
      linterService.setConfig(projectConfig)

      const result = await linterService.lintDocument(createTestDocument(`<% render "shared/error" %>\n`))

      expect(result.diagnostics.map(diagnostic => diagnostic.code)).not.toContain("actionview-no-silent-render")
    })

    test("reports the missing framework option when the project doesn't configure one", async () => {
      const userSettings = new UserSettings(mockConnection, capabilities)
      userSettings.getDocumentSettings = vi.fn().mockResolvedValue({ linter: { enabled: true } })

      const projectConfig = Config.fromObject({
        linter: { enabled: true, rules: {} }
      }, { projectPath: process.cwd() })

      const linterService = new LinterService(mockConnection, userSettings, capabilities, projectFor(userSettings), index)
      linterService.setConfig(projectConfig)

      const result = await linterService.lintDocument(createTestDocument("<div>Test</div>\n"))

      expect(result.diagnostics.map(diagnostic => diagnostic.code)).toContain("herb-config-framework-option")
    })

    test("passes the resolved indent style through to the rules", async () => {
      const userSettings = new UserSettings(mockConnection, capabilities)
      userSettings.getDocumentSettings = vi.fn().mockResolvedValue({
        linter: { enabled: true },
        formatter: { indentStyle: "tab", indentWidth: 2 }
      })

      const linterService = new LinterService(mockConnection, userSettings, capabilities, projectFor(userSettings), index)

      const result = await linterService.lintDocument(createTestDocument("<div>\n\t<span>Hello</span>\n</div>\n"))

      expect(result.diagnostics.map(diagnostic => diagnostic.code)).not.toContain("source-indentation")
    })

    test("flags the other indent character once the indent style is tab", async () => {
      const userSettings = new UserSettings(mockConnection, capabilities)
      userSettings.getDocumentSettings = vi.fn().mockResolvedValue({
        linter: { enabled: true },
        formatter: { indentStyle: "tab", indentWidth: 2 }
      })

      const linterService = new LinterService(mockConnection, userSettings, capabilities, projectFor(userSettings), index)

      const result = await linterService.lintDocument(createTestDocument("<div>\n  <span>Hello</span>\n</div>\n"))

      const offense = result.diagnostics.find(diagnostic => diagnostic.code === "source-indentation")

      expect(offense?.message).toBe("Indent with tabs instead of spaces.")
    })

    test("parses with the openers the config names", async () => {
      const userSettings = new UserSettings(mockConnection, capabilities)
      userSettings.getDocumentSettings = vi.fn().mockResolvedValue({ linter: { enabled: true } })

      const projectConfig = Config.fromObject({
        parser: { erb_openers: ["graphql"] },
        linter: { enabled: true, rules: {} }
      }, { projectPath: process.cwd() })

      const linterService = new LinterService(mockConnection, userSettings, capabilities, projectFor(userSettings), index)
      linterService.setConfig(projectConfig)

      const result = await linterService.lintDocument(createTestDocument(GRAPHQL_TEMPLATE))

      expect(result.diagnostics.map(diagnostic => diagnostic.code)).not.toContain("erb-require-whitespace-inside-tags")
    })

    test("reads a tag as Ruby when the config names no openers", async () => {
      const userSettings = new UserSettings(mockConnection, capabilities)
      userSettings.getDocumentSettings = vi.fn().mockResolvedValue({ linter: { enabled: true } })

      const projectConfig = Config.fromObject({
        linter: { enabled: true, rules: {} }
      }, { projectPath: process.cwd() })

      const linterService = new LinterService(mockConnection, userSettings, capabilities, projectFor(userSettings), index)
      linterService.setConfig(projectConfig)

      const result = await linterService.lintDocument(createTestDocument(GRAPHQL_TEMPLATE))

      expect(result.diagnostics.map(diagnostic => diagnostic.code)).toContain("erb-require-whitespace-inside-tags")
    })

    test("leaves parse errors to the parser service", async () => {
      const userSettings = new UserSettings(mockConnection, capabilities)
      userSettings.getDocumentSettings = vi.fn().mockResolvedValue({ linter: { enabled: true } })

      const projectConfig = Config.fromObject({
        linter: { enabled: true, rules: {} }
      }, { projectPath: process.cwd() })

      const linterService = new LinterService(mockConnection, userSettings, capabilities, projectFor(userSettings), index)
      linterService.setConfig(projectConfig)

      const result = await linterService.lintDocument(createTestDocument("<div><span></div>\n"))

      expect(result.diagnostics.map(diagnostic => diagnostic.code)).not.toContain("parser-no-errors")
    })

    test("respects files.exclude patterns from config", async () => {
      vi.spyOn(Config, "exists").mockReturnValue(true)

      const userSettings = new UserSettings(mockConnection, capabilities)
      userSettings.getDocumentSettings = vi.fn().mockResolvedValue({
        linter: { enabled: true }
      })

      const projectConfig = Config.fromObject({
        files: {
          exclude: ["vendor/**/*"]
        },
        linter: {
          enabled: true,
          rules: {}
        }
      }, { projectPath: "/test/project" })

      const mockProjectWithPath = {
        root: "/test/project"
      } as Project

      const linterService = new LinterService(mockConnection, userSettings, capabilities, projectFor(userSettings, "/test/project"), new ProjectIndex({ root: mockProjectWithPath.root, backend: Herb, logger: mockConnection.console }))
      linterService.setConfig(projectConfig)
      const textDocument = TextDocument.create("file:///test/project/vendor/cache/file.html.erb", "erb", 1, "<DIV>Content</DIV>")
      const result = await linterService.lintDocument(textDocument)

      expect(result.diagnostics).toEqual([])

      vi.restoreAllMocks()
    })

    test("respects linter.exclude patterns from config", async () => {
      vi.spyOn(Config, "exists").mockReturnValue(true)

      const userSettings = new UserSettings(mockConnection, capabilities)
      userSettings.getDocumentSettings = vi.fn().mockResolvedValue({
        linter: { enabled: true }
      })

      const projectConfig = Config.fromObject({
        linter: {
          enabled: true,
          exclude: ["something/**/*"],
          rules: {}
        }
      }, { projectPath: "/test/project" })

      const mockProjectWithPath = {
        root: "/test/project"
      } as Project

      const linterService = new LinterService(mockConnection, userSettings, capabilities, projectFor(userSettings, "/test/project"), new ProjectIndex({ root: mockProjectWithPath.root, backend: Herb, logger: mockConnection.console }))
      linterService.setConfig(projectConfig)
      const textDocument = TextDocument.create("file:///test/project/something/file.html.erb", "erb", 1, "<DIV>Content</DIV>")
      const result = await linterService.lintDocument(textDocument)

      expect(result.diagnostics).toEqual([])

      vi.restoreAllMocks()
    })

    test("lints files not matching exclude patterns", async () => {
      vi.spyOn(Config, "exists").mockReturnValue(true)

      const userSettings = new UserSettings(mockConnection, capabilities)
      userSettings.getDocumentSettings = vi.fn().mockResolvedValue({
        linter: { enabled: true }
      })

      const projectConfig = Config.fromObject({
        files: {
          exclude: ["vendor/**/*"]
        },
        linter: {
          enabled: true,
          rules: {}
        }
      }, { projectPath: "/test/project" })

      const mockProjectWithPath = {
        root: "/test/project"
      } as Project

      const linterService = new LinterService(mockConnection, userSettings, capabilities, projectFor(userSettings, "/test/project"), new ProjectIndex({ root: mockProjectWithPath.root, backend: Herb, logger: mockConnection.console }))
      linterService.setConfig(projectConfig)
      const textDocument = TextDocument.create("file:///test/project/app/views/file.html.erb", "erb", 1, "<DIV>Content</DIV>")
      const result = await linterService.lintDocument(textDocument)

      expect(result.diagnostics.length).toBeGreaterThan(0)

      vi.restoreAllMocks()
    })

    test("respects custom disabled rules configuration", async () => {
      const userSettings = new UserSettings(mockConnection, capabilities)
      userSettings.getDocumentSettings = vi.fn().mockResolvedValue({
        linter: { enabled: true }
      })

      const projectConfig = Config.fromObject({
        linter: {
          enabled: true,
          rules: {
            "html-tag-name-lowercase": { enabled: false }
          }
        }
      }, { projectPath: process.cwd() })

      const linterService = new LinterService(mockConnection, userSettings, capabilities, projectFor(userSettings), index)
      linterService.setConfig(projectConfig)

      const textDocument = createTestDocument("<DIV>Content</DIV>")
      const result = await linterService.lintDocument(textDocument)

      const lowercaseDiagnostics = result.diagnostics.filter(
        diagnostic => diagnostic.code === "html-tag-name-lowercase"
      )

      expect(lowercaseDiagnostics).toHaveLength(0)
    })
  })

  describe("custom rules", () => {
    function writeRule(directory: string, fileName: string, ruleName: string) {
      mkdirSync(join(directory, ".herb/rules"), { recursive: true })

      writeFileSync(join(directory, `.herb/rules/${fileName}`), [
        "export default class Rule {",
        `  static ruleName = "${ruleName}"`,
        "  check() { return [] }",
        "}",
      ].join("\n"))
    }

    async function loadedRulePaths(root: string, configPath: string): Promise<Record<string, string>> {
      const userSettings = new UserSettings(mockConnection, capabilities)
      const linterService = new LinterService(mockConnection, userSettings, capabilities, projectFor(userSettings, root), index)

      linterService.setConfig(Config.fromObject({}, { projectPath: configPath }))

      await linterService["loadCustomRules"]()

      return Object.fromEntries(linterService["customRulePaths"])
    }

    test("loads custom rules from the workspace root and from the folder of a config file above it", async () => {
      const configDir = mkdtempSync(join(tmpdir(), "herb-ls-rules-"))
      const root = join(configDir, "app")

      try {
        writeRule(configDir, "config-rule.mjs", "config-rule")
        writeRule(root, "root-rule.mjs", "root-rule")

        expect(await loadedRulePaths(root, configDir)).toEqual({
          "root-rule": join(root, ".herb/rules/root-rule.mjs"),
          "config-rule": join(configDir, ".herb/rules/config-rule.mjs"),
        })
      } finally {
        rmSync(configDir, { recursive: true, force: true })
      }
    })

    test("prefers a custom rule next to the config file over a workspace root rule of the same name", async () => {
      const configDir = mkdtempSync(join(tmpdir(), "herb-ls-rules-"))
      const root = join(configDir, "app")

      try {
        writeRule(configDir, "shared-rule.mjs", "shared-rule")
        writeRule(root, "shared-rule.mjs", "shared-rule")

        expect(await loadedRulePaths(root, configDir)).toEqual({
          "shared-rule": join(configDir, ".herb/rules/shared-rule.mjs"),
        })
      } finally {
        rmSync(configDir, { recursive: true, force: true })
      }
    })

    test("reports a custom rule with a 'name' instance property as a failure without exiting", async () => {
      const configDir = mkdtempSync(join(tmpdir(), "herb-ls-rules-"))
      const root = join(configDir, "app")
      const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never)

      try {
        mkdirSync(join(configDir, ".herb/rules"), { recursive: true })
        writeFileSync(join(configDir, ".herb/rules/legacy-rule.mjs"), [
          "export default class Rule {",
          "  name = \"legacy-rule\"",
          "  check() { return [] }",
          "}",
        ].join("\n"))

        const userSettings = new UserSettings(mockConnection, capabilities)
        const linterService = new LinterService(mockConnection, userSettings, capabilities, projectFor(userSettings, root), index)

        linterService.setConfig(Config.fromObject({}, { projectPath: configDir }))

        await linterService["loadCustomRules"]()

        expect(exit).not.toHaveBeenCalled()
        expect(Object.fromEntries(linterService["failedCustomRules"])).toEqual({
          "custom-rules": `Custom rule in "${join(configDir, ".herb/rules/legacy-rule.mjs")}" sets 'name' as an instance property, which is no longer supported. Use 'static ruleName = "legacy-rule"' instead.`,
        })
      } finally {
        exit.mockRestore()
        rmSync(configDir, { recursive: true, force: true })
      }
    })
  })

  describe("custom rule warnings", () => {
    test("reports a broken custom rule as data instead of talking to the client", async () => {
      const userSettings = new UserSettings(mockConnection, capabilities)
      userSettings.getDocumentSettings = vi.fn().mockResolvedValue({ linter: { enabled: true } })

      const linterService = new LinterService(mockConnection, userSettings, capabilities, projectFor(userSettings), index)

      linterService["failedCustomRules"].set("custom-rules", "boom")

      const result = await linterService.lintDocument(createTestDocument("<div>Test</div>\n"))

      expect(result.warnings).toHaveLength(1)
      expect(result.warnings[0].message).toContain("boom")
      expect(result.warnings[0].configPath).toContain(".herb.yml")
    })

    test("reports the same failure only once", async () => {
      const userSettings = new UserSettings(mockConnection, capabilities)
      userSettings.getDocumentSettings = vi.fn().mockResolvedValue({ linter: { enabled: true } })

      const linterService = new LinterService(mockConnection, userSettings, capabilities, projectFor(userSettings), index)

      linterService["failedCustomRules"].set("custom-rules", "boom")

      await linterService.lintDocument(createTestDocument("<div>Test</div>\n"))

      linterService["linter"] = undefined

      const second = await linterService.lintDocument(createTestDocument("<div>Test</div>\n"))

      expect(second.warnings).toEqual([])
    })
  })

  describe("cross-file rules", () => {
    const PARTIAL = "app/views/shared/_meta.html.erb"

    function callerServiceFor(callers: RenderGraph): ProjectIndex {
      const service = index

      vi.spyOn(service, "callers", "get").mockReturnValue(callers)

      return service
    }

    function clientWith(relatedInformation = true) {
      const capabilities = new Capabilities({
        ...mockParams,
        capabilities: relatedInformation ? { textDocument: { publishDiagnostics: { relatedInformation: true } } } : {}
      })

      const userSettings = new UserSettings(mockConnection, capabilities)

      userSettings.getDocumentSettings = vi.fn().mockResolvedValue({ linter: { enabled: true } })

      return { userSettings, capabilities }
    }

    test("reports an offense that only the call sites can justify", async () => {
      const callers = new RenderGraph(
        new Map([[PARTIAL, [{ caller: "app/views/layouts/application.html.erb", locals: [], ancestors: ["html", "body"] }]]]),
        new Map(),
        new Set(["app/views/layouts/application.html.erb"]),
        new Map(),
        new Set()
      )

      const client = clientWith()

      const service = new LinterService(mockConnection, client.userSettings, client.capabilities, projectFor(client.userSettings), callerServiceFor(callers))

      vi.spyOn(index, "relativePathFor").mockReturnValue(PARTIAL)

      const document = TextDocument.create(`file:///${PARTIAL}`, "erb", 1, `<meta charset="UTF-8">`)
      const result = await service.lintDocument(document)

      expect(result.diagnostics.some(diagnostic => diagnostic.code === "html-head-only-elements")).toBe(true)
    })

    test("stays silent for the same partial when no call site is known", async () => {
      const empty = new RenderGraph(new Map(), new Map(), new Set(), new Map(), new Set())
      const client = clientWith()
      const service = new LinterService(mockConnection, client.userSettings, client.capabilities, projectFor(client.userSettings), callerServiceFor(empty))

      vi.spyOn(index, "relativePathFor").mockReturnValue(PARTIAL)

      const document = TextDocument.create(`file:///${PARTIAL}`, "erb", 1, `<meta charset="UTF-8">`)
      const result = await service.lintDocument(document)

      expect(result.diagnostics.some(diagnostic => diagnostic.code === "html-head-only-elements")).toBe(false)
    })

    test("points at the call site that renders the file inside the element", async () => {
      const callers = new RenderGraph(
        new Map([[PARTIAL, [{
          caller: "app/views/posts/index.html.erb",
          locals: [],
          ancestors: ["a"],
          via: "render" as const,
          location: { line: 12, column: 4 }
        }]]]),
        new Map(),
        new Set(),
        new Map(),
        new Set()
      )

      const client = clientWith()

      const service = new LinterService(mockConnection, client.userSettings, client.capabilities, projectFor(client.userSettings), callerServiceFor(callers))

      vi.spyOn(index, "relativePathFor").mockReturnValue(PARTIAL)

      const document = TextDocument.create(`file:///${PARTIAL}`, "erb", 1, `<a href="/">link</a>`)
      const result = await service.lintDocument(document)

      const nested = result.diagnostics.find(diagnostic => diagnostic.code === "html-no-nested-links")

      expect(nested).toBeDefined()
      expect(nested?.relatedInformation).toHaveLength(1)
      expect(nested?.relatedInformation?.[0].location.uri).toContain("app/views/posts/index.html.erb")
      expect(nested?.relatedInformation?.[0].location.range.start.line).toBe(11)
      expect(nested?.relatedInformation?.[0].message).toBe("rendered from here inside <a>")
      expect(nested?.message).not.toContain("Rendered from")
    })

    test("omits related information when nothing rendered the file", async () => {
      const empty = new RenderGraph(new Map(), new Map(), new Set(), new Map(), new Set())
      const client = clientWith()
      const service = new LinterService(mockConnection, client.userSettings, client.capabilities, projectFor(client.userSettings), callerServiceFor(empty))

      vi.spyOn(index, "relativePathFor").mockReturnValue(PARTIAL)

      const document = TextDocument.create(`file:///${PARTIAL}`, "erb", 1, `<meta charset="UTF-8">`)
      const result = await service.lintDocument(document)

      expect(result.diagnostics.every(diagnostic => diagnostic.relatedInformation === undefined)).toBe(true)
    })

    test("names the call site in the message when the client cannot show related information", async () => {
      const callers = new RenderGraph(
        new Map([[PARTIAL, [{
          caller: "app/views/posts/index.html.erb",
          locals: [],
          ancestors: ["a"],
          via: "render" as const,
          location: { line: 12, column: 4 }
        }]]]),
        new Map(),
        new Set(),
        new Map(),
        new Set()
      )

      const client = clientWith(false)

      const service = new LinterService(mockConnection, client.userSettings, client.capabilities, projectFor(client.userSettings), callerServiceFor(callers))

      vi.spyOn(index, "relativePathFor").mockReturnValue(PARTIAL)

      const document = TextDocument.create(`file:///${PARTIAL}`, "erb", 1, `<a href="/">link</a>`)
      const result = await service.lintDocument(document)

      const nested = result.diagnostics.find(diagnostic => diagnostic.code === "html-no-nested-links")

      expect(nested?.message).toContain("Rendered from `app/views/posts/index.html.erb:12:4`.")
      expect(nested?.relatedInformation).toBeUndefined()
    })
  })
})
