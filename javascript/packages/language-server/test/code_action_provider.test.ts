import dedent from "dedent"

import { describe, it, expect, beforeAll, beforeEach, afterEach } from "vitest"
import { mkdirSync, writeFileSync, rmSync } from "fs"
import { join } from "path"
import { tmpdir } from "os"

import { CodeActionParams, Diagnostic, DiagnosticSeverity, Range } from "vscode-languageserver/node"
import { TextDocument } from "vscode-languageserver-textdocument"
import { Herb } from "@herb-tools/node-wasm"
import { Config } from "@herb-tools/config"
import { Linter, rules } from "@herb-tools/linter"
import { documentRange } from "@herb-tools/language-service"

import { CodeActionProvider } from "../src/code_action_provider"
import { LinterService } from "../src/linter_service"
import { Project } from "../src/project"
import { writeCustomRule } from "./helpers/custom_rule"

import type { Connection, TextDocumentEdit, TextEdit } from "vscode-languageserver/node"
import type { ProjectIndex } from "@herb-tools/analysis/node"
import type { Capabilities } from "../src/capabilities"
import type { PersonalHerbSettings, UserSettings } from "../src/user_settings"

const RULE = "herb-config-framework-option"
const URI = "file:///project/app/views/users/show.html.erb"

describe("CodeActionProvider", () => {
  let projectPath: string

  beforeAll(async () => {
    await Herb.load()
  })

  beforeEach(() => {
    projectPath = join(tmpdir(), `herb-code-action-test-${Date.now()}-${Math.random().toString(36).slice(2)}`)

    mkdirSync(projectPath, { recursive: true })
  })

  afterEach(() => {
    rmSync(projectPath, { recursive: true, force: true })
  })

  function writeConfig(content: string) {
    writeFileSync(join(projectPath, ".herb.yml"), content)
  }

  async function createService(settings: Partial<PersonalHerbSettings> = {}) {
    const config = await Config.loadForEditor(projectPath, "0.10.3")
    const project = { root: projectPath, herbBackend: Herb, settingsFor: async () => settings } as unknown as Project

    Object.assign(project, { linterService: linterServiceFor(project, config) })

    return new CodeActionProvider(project, config)
  }

  function linterServiceFor(project: Project, config: Config) {
    const connection = { console: { log() {}, warn() {}, error() {} } } as unknown as Connection
    const userSettings = {} as UserSettings
    const capabilities = {} as Capabilities
    const linterService = new LinterService(connection, userSettings, capabilities, project, {} as ProjectIndex)

    linterService.setConfig(config)

    return linterService
  }

  function frameworkDiagnostic(message: string): Diagnostic {
    return {
      range: Range.create(0, 0, 0, 0),
      message,
      severity: DiagnosticSeverity.Hint,
      source: "Herb Linter ",
      data: { rule: RULE }
    }
  }

  function disableDiagnostic(rule: string): Diagnostic {
    return {
      range: Range.create(0, 0, 0, 0),
      message: `Offense from ${rule}.`,
      severity: DiagnosticSeverity.Error,
      source: "Herb Linter ",
      data: { rule }
    }
  }

  function setFrameworkActions(actions: Awaited<ReturnType<CodeActionProvider["createCodeActions"]>>) {
    return actions.filter(action => action.title.includes("Set `framework"))
  }

  function configEdit(action: { edit?: { changes?: Record<string, { newText: string }[]>, documentChanges?: unknown[] } }) {
    const changes = action.edit?.changes

    if (changes) return Object.values(changes)[0][0].newText

    const documentChanges = action.edit?.documentChanges as TextDocumentEdit[]

    return (documentChanges[documentChanges.length - 1].edits[0] as TextEdit).newText
  }

  it("offers the suggested framework when the offense names one", async () => {
    writeConfig("version: 0.10.3\n")

    const service = await createService()
    const diagnostic = frameworkDiagnostic("No `framework` is set in `.herb.yml`, so Herb assumes plain `ruby` templates. `image_tag` is an Action View helper, so this project looks like `actionview`. Set `framework: actionview` to get the rules, assumptions, and optimizations that come with it.")

    const actions = setFrameworkActions(service.createCodeActions(URI, [diagnostic], "<%= image_tag %>"))

    expect(actions).toHaveLength(1)
    expect(actions[0].title).toBe("Herb Linter: Set `framework: actionview` in `.herb.yml`")
    expect(configEdit(actions[0])).toContain("framework: actionview")
  })

  it("offers every framework when the offense names none", async () => {
    writeConfig("version: 0.10.3\n")

    const service = await createService()
    const diagnostic = frameworkDiagnostic("No `framework` is set in `.herb.yml`, so Herb assumes plain `ruby` templates. Set `framework` to one of `ruby`, `actionview`, `hanami`, or `sinatra` so Herb can tailor its assumptions, rules, and optimizations to your framework.")

    const actions = setFrameworkActions(service.createCodeActions(URI, [diagnostic], "<div></div>"))

    expect(actions.map(action => action.title)).toEqual([
      "Herb Linter: Set `framework: ruby` in `.herb.yml`",
      "Herb Linter: Set `framework: actionview` in `.herb.yml`",
      "Herb Linter: Set `framework: hanami` in `.herb.yml`",
      "Herb Linter: Set `framework: sinatra` in `.herb.yml`"
    ])
  })

  it("keeps the comments in an existing config file", async () => {
    writeConfig("# keep me\nversion: 0.10.3\n\nlinter:\n  enabled: true\n")

    const service = await createService()
    const diagnostic = frameworkDiagnostic("No `framework` is set in `.herb.yml`, so Herb assumes plain `ruby` templates. `link_to` is an Action View helper, so this project looks like `actionview`. Set `framework: actionview` to get the rules, assumptions, and optimizations that come with it.")

    const actions = setFrameworkActions(service.createCodeActions(URI, [diagnostic], "<%= link_to %>"))
    const newContent = configEdit(actions[0])

    expect(newContent).toContain("# keep me")
    expect(newContent).toContain("framework: actionview")
    expect(newContent).toContain("linter:")
  })

  it("creates a config file when the project has none", async () => {
    const service = await createService()
    const diagnostic = frameworkDiagnostic("No `framework` is set in `.herb.yml`, so Herb assumes plain `ruby` templates. `form_with` is an Action View helper, so this project looks like `actionview`. Set `framework: actionview` to get the rules, assumptions, and optimizations that come with it.")

    const actions = setFrameworkActions(service.createCodeActions(URI, [diagnostic], "<%= form_with %>"))

    expect(actions).toHaveLength(1)
    expect(actions[0].edit?.documentChanges?.[0]).toMatchObject({ kind: "create" })
    expect(configEdit(actions[0])).toContain("framework: actionview")
  })

  it("offers nothing once the project sets a framework", async () => {
    writeConfig("version: 0.10.3\nframework: actionview\n")

    const service = await createService()
    const diagnostic = frameworkDiagnostic("No `framework` is set in `.herb.yml`, so Herb assumes plain `ruby` templates. `image_tag` is an Action View helper, so this project looks like `actionview`. Set `framework: actionview` to get the rules, assumptions, and optimizations that come with it.")

    const actions = setFrameworkActions(service.createCodeActions(URI, [diagnostic], "<%= image_tag %>"))

    expect(actions).toHaveLength(0)
  })

  it("asks the client to open the config with a server command", async () => {
    writeConfig("version: 0.10.3\n")

    const service = await createService()
    const diagnostic = disableDiagnostic("html-tag-name-lowercase")

    const actions = service.createCodeActions(URI, [diagnostic], "<DIV></DIV>")
    const action = actions.find(action => action.title.includes("in `.herb.yml`"))

    expect(action?.command).toEqual({
      title: "Open .herb.yml",
      command: "herb.openDocument",
      arguments: [`file://${join(projectPath, ".herb.yml")}`]
    })
  })

  it("disables a rule on the line after a lone carriage return", async () => {
    const service = await createService()
    const diagnostic = { ...disableDiagnostic("html-tag-name-lowercase"), range: Range.create(1, 0, 1, 5) }

    const actions = service.createCodeActions(URI, [diagnostic], "<p>\r<DIV></DIV>\r\n<span></span>\n")
    const action = actions.find(action => action.title === "Herb Linter: Disable `html-tag-name-lowercase` for this line")

    expect(action?.edit?.changes?.[URI]).toEqual([
      { range: Range.create(1, 0, 1, 11), newText: "<DIV></DIV> <%# herb:disable html-tag-name-lowercase %>" }
    ])
  })

  it("disables all rules on a CRLF line without moving its line ending", async () => {
    const service = await createService()
    const diagnostic = disableDiagnostic("html-tag-name-lowercase")

    const actions = service.createCodeActions(URI, [diagnostic], "<DIV></DIV>\r\n<span></span>\r\n")
    const action = actions.find(action => action.title === "Herb Linter: Disable all linter rules for this line")

    expect(action?.edit?.changes?.[URI]).toEqual([
      { range: Range.create(0, 0, 0, 11), newText: "<DIV></DIV> <%# herb:disable all %>" }
    ])
  })

  it.each([
    ["ends in a tag that is never closed", "<p></p>\n<% foo", 1],
    ["ends in a multi-line tag the offense is not in", "<p></p> <%\n  foo\n%>\n", 0],
  ])("doesn't offer to disable a rule on a line that %s", async (_description, source, line) => {
    const service = await createService()
    const diagnostic = { ...disableDiagnostic("erb-no-silent-statement"), range: Range.create(line, 0, line, 1) }
    const titles = service.createCodeActions(URI, [diagnostic], source).map(action => action.title)

    expect(titles).toEqual(["Herb Linter: Disable `erb-no-silent-statement` in `.herb.yml`"])
  })

  it.each([
    ["opens a multi-line tag", "<%\n  foo\n  bar\n%>\n", 0, 3, "%> <%# herb:disable erb-no-silent-statement %>"],
    ["is inside a multi-line tag", "<%\n  foo\n  bar\n%>\n", 1, 3, "%> <%# herb:disable erb-no-silent-statement %>"],
    ["is inside a tag with a comment behind it", "<%\n  foo\n%> <%# herb:disable bar %>\n", 1, 2, "%> <%# herb:disable bar, erb-no-silent-statement %>"],
    ["is inside a tag closed on a line that opens another one", "<div\n  <%\n  foo\n%><%\n  bar\n%>\n>\n", 2, 6, "> <%# herb:disable erb-no-silent-statement %>"],
  ])("disables a rule behind the tag when the line %s", async (_description, source, line, commentLine, newText) => {
    const service = await createService()
    const diagnostic = { ...disableDiagnostic("erb-no-silent-statement"), range: Range.create(line, 0, line, 1) }
    const action = service.createCodeActions(URI, [diagnostic], source).find(action => action.title === "Herb Linter: Disable `erb-no-silent-statement` for this line")

    expect(action?.edit?.changes?.[URI]).toEqual([
      { range: Range.create(commentLine, 0, commentLine, source.split("\n")[commentLine].length), newText }
    ])
  })

  it("disables a rule on the line that closes a multi-line tag", async () => {
    const service = await createService()
    const diagnostic = { ...disableDiagnostic("a11y-no-autofocus-attribute"), range: Range.create(1, 2, 1, 11) }

    const actions = service.createCodeActions(URI, [diagnostic], "<%= f.text_field :name,\n  autofocus: true %>\n")
    const action = actions.find(action => action.title === "Herb Linter: Disable `a11y-no-autofocus-attribute` for this line")

    expect(action?.edit?.changes?.[URI]).toEqual([
      { range: Range.create(1, 0, 1, 20), newText: "  autofocus: true %> <%# herb:disable a11y-no-autofocus-attribute %>" }
    ])
  })

  it("adds a rule to an existing comment in front of a multi-line tag", async () => {
    const service = await createService()
    const diagnostic = disableDiagnostic("erb-no-silent-statement")

    const actions = service.createCodeActions(URI, [diagnostic], "<%# herb:disable foo %><%\n  bar\n%>\n")
    const action = actions.find(action => action.title === "Herb Linter: Disable `erb-no-silent-statement` for this line")

    expect(action?.edit?.changes?.[URI]).toEqual([
      { range: Range.create(0, 0, 0, 25), newText: "<%# herb:disable foo, erb-no-silent-statement %><%" }
    ])
  })

  it("adds a rule to an existing comment in front of a tag that closes where another one opens", async () => {
    const service = await createService()
    const diagnostic = { ...disableDiagnostic("erb-no-silent-statement"), range: Range.create(1, 2, 1, 5) }

    const actions = service.createCodeActions(URI, [diagnostic], "<%# herb:disable foo %><%\n  bar\n%><%\n  baz\n%>\n")
    const action = actions.find(action => action.title === "Herb Linter: Disable `erb-no-silent-statement` for this line")

    expect(action?.edit?.changes?.[URI]).toEqual([
      { range: Range.create(0, 0, 0, 25), newText: "<%# herb:disable foo, erb-no-silent-statement %><%" }
    ])
  })

  it("disables a reported offense behind a multi-line tag that follows emoji", async () => {
    const service = await createService()
    const source = `${"😀".repeat(8)}<% posts.touch(1)\n%>\n`
    const linter = new Linter(Herb, rules.filter(rule => rule.ruleName === "erb-no-silent-statement"))
    const [offense] = linter.lint(source).offenses
    const diagnostic = { ...disableDiagnostic("erb-no-silent-statement"), range: documentRange(TextDocument.create(URI, "erb", 1, source), offense.location) }

    const actions = service.createCodeActions(URI, [diagnostic], source)
    const action = actions.find(action => action.title === "Herb Linter: Disable `erb-no-silent-statement` for this line")

    expect(action?.edit?.changes?.[URI]).toEqual([
      { range: Range.create(1, 0, 1, 2), newText: "%> <%# herb:disable erb-no-silent-statement %>" }
    ])
  })

  it("adds a rule to an existing comment with extra whitespace", async () => {
    const service = await createService()
    const source = "<DIV></DIV> <%#  herb:disable   foo ,  bar   %>"
    const action = service.createCodeActions(URI, [disableDiagnostic("html-tag-name-lowercase")], source).find(action => action.title === "Herb Linter: Disable `html-tag-name-lowercase` for this line")

    expect(action?.edit?.changes?.[URI]).toEqual([
      { range: Range.create(0, 0, 0, source.length), newText: "<DIV></DIV> <%# herb:disable foo, bar, html-tag-name-lowercase %>" }
    ])
  })

  it.each([
    ["replaces the rules of an existing comment", "<DIV></DIV> <%# herb:disable foo, bar %>", 0, 0, "<DIV></DIV> <%# herb:disable all %>"],
    ["keeps the counted rules of an existing comment", "<DIV></DIV> <%# herb:disable foo, bar 2, baz all %>", 0, 0, "<DIV></DIV> <%# herb:disable bar 2, baz all, all %>"],
    ["replaces rules with an invalid count", "<DIV></DIV> <%# herb:disable foo nope, foo baz 3, bar 2 %>", 0, 0, "<DIV></DIV> <%# herb:disable bar 2, all %>"],
    ["replaces a rule with a count that is too large", `<DIV></DIV> <%# herb:disable foo ${"9".repeat(309)} %>`, 0, 0, "<DIV></DIV> <%# herb:disable all %>"],
    ["keeps the counted rules of a comment behind a multi-line tag", "<%\n  foo\n%> <%# herb:disable bar 2 %>", 1, 2, "%> <%# herb:disable bar 2, all %>"],
  ])("disables all rules and %s", async (_description, source, line, commentLine, newText) => {
    const service = await createService()
    const diagnostic = { ...disableDiagnostic("html-tag-name-lowercase"), range: Range.create(line, 0, line, 1) }
    const action = service.createCodeActions(URI, [diagnostic], source).find(action => action.title === "Herb Linter: Disable all linter rules for this line")

    expect(action?.edit?.changes?.[URI]).toEqual([
      { range: Range.create(commentLine, 0, commentLine, source.split("\n")[commentLine].length), newText }
    ])
  })

  it.each([
    ["a multi-line tag", '<input type="text" value="<%\n  foo\n%>\n">', 1, 3, '"> <%# herb:disable erb-no-silent-statement %>'],
    ["plain text", '<div class="a\n  b\n  c"></div>', 1, 2, '  c"></div> <%# herb:disable erb-no-silent-statement %>'],
  ])("disables a rule behind the attribute value when the offense is in %s inside it", async (_description, source, line, commentLine, newText) => {
    const service = await createService()
    const diagnostic = { ...disableDiagnostic("erb-no-silent-statement"), range: Range.create(line, 2, line, 3) }
    const action = service.createCodeActions(URI, [diagnostic], source).find(action => action.title === "Herb Linter: Disable `erb-no-silent-statement` for this line")

    expect(action?.edit?.changes?.[URI]).toEqual([
      { range: Range.create(commentLine, 0, commentLine, source.split("\n")[commentLine].length), newText }
    ])
  })

  it.each([
    ["a count", "<% foo %> <%# herb:disable erb-no-silent-statement 2 %>"],
    ["no count", "<% foo %> <%# herb:disable erb-no-silent-statement %>"],
  ])("doesn't add a rule to a comment that already has it with %s", async (_description, source) => {
    const service = await createService()
    const titles = service.createCodeActions(URI, [disableDiagnostic("erb-no-silent-statement")], source).map(action => action.title)

    expect(titles).toEqual([
      "Herb Linter: Disable `erb-no-silent-statement` in `.herb.yml`",
      "Herb Linter: Disable all linter rules for this line",
    ])
  })

  it("adds a rule to a comment with an invalid count so that it applies", async () => {
    const service = await createService()
    const source = "<DIV></DIV> <%# herb:disable foo nope, bar 2 %>"
    const action = service.createCodeActions(URI, [disableDiagnostic("html-tag-name-lowercase")], source).find(action => action.title === "Herb Linter: Disable `html-tag-name-lowercase` for this line")

    expect(action?.edit?.changes?.[URI]).toEqual([
      { range: Range.create(0, 0, 0, source.length), newText: "<DIV></DIV> <%# herb:disable bar 2, html-tag-name-lowercase %>" }
    ])
  })

  it.each([
    ["that trims the line break", "<DIV></DIV> <%# herb:disable foo -%>\n", "<DIV></DIV> <%# herb:disable foo, html-tag-name-lowercase -%>"],
    ["with a non-breaking space", "<DIV></DIV> <%#\u00a0herb:disable foo %>\n", "<DIV></DIV> <%# herb:disable foo, html-tag-name-lowercase %>"],
  ])("adds a rule to a comment %s", async (_description, source, newText) => {
    const service = await createService()
    const action = service.createCodeActions(URI, [disableDiagnostic("html-tag-name-lowercase")], source).find(action => action.title === "Herb Linter: Disable `html-tag-name-lowercase` for this line")

    expect(action?.edit?.changes?.[URI]).toEqual([
      { range: Range.create(0, 0, 0, source.trimEnd().length), newText }
    ])
  })

  it("adds a rule to a comment behind emoji", async () => {
    const service = await createService()
    const source = "😀😀<DIV></DIV> <%# herb:disable foo %>😀"
    const action = service.createCodeActions(URI, [disableDiagnostic("html-tag-name-lowercase")], source).find(action => action.title === "Herb Linter: Disable `html-tag-name-lowercase` for this line")

    expect(action?.edit?.changes?.[URI]).toEqual([
      { range: Range.create(0, 0, 0, source.length), newText: "😀😀<DIV></DIV> <%# herb:disable foo, html-tag-name-lowercase %>😀" }
    ])
  })

  it("offers to disable all rules once for offenses in the same multi-line tag", async () => {
    const service = await createService()
    const diagnostics = [1, 2].map(line => ({ ...disableDiagnostic("erb-no-silent-statement"), range: Range.create(line, 2, line, 5) }))
    const titles = service.createCodeActions(URI, diagnostics, "<%\n  foo\n  bar\n%>\n").map(action => action.title)

    expect(titles).toEqual([
      "Herb Linter: Disable `erb-no-silent-statement` for this line",
      "Herb Linter: Disable `erb-no-silent-statement` in `.herb.yml`",
      "Herb Linter: Disable `erb-no-silent-statement` for this line",
      "Herb Linter: Disable `erb-no-silent-statement` in `.herb.yml`",
      "Herb Linter: Disable all linter rules for this line",
    ])
  })

  it("disables a renamed rule under the former name that is configured", async () => {
    writeConfig(dedent`
      version: 0.10.3
      linter:
        rules:
          all:
            enabled: false
          erb-requires-trailing-newline:
            enabled: true
            severity: hint
    ` + "\n")

    const service = await createService()
    const action = service.createCodeActions(URI, [disableDiagnostic("erb-require-trailing-newline")], "<div></div>").find(action => action.title === "Herb Linter: Disable `erb-require-trailing-newline` in `.herb.yml`")

    expect(action && configEdit(action)).toBe(dedent`
      version: 0.10.3
      linter:
        rules:
          all:
            enabled: false
          erb-requires-trailing-newline:
            enabled: false
            severity: hint
    ` + "\n")
  })

  it("keeps the options of a former name when it disables the rule", async () => {
    writeConfig(dedent`
      version: 0.10.3
      linter:
        rules:
          erb-requires-trailing-newline:
            severity: hint
    ` + "\n")

    const service = await createService()
    const action = service.createCodeActions(URI, [disableDiagnostic("erb-require-trailing-newline")], "<div></div>").find(action => action.title === "Herb Linter: Disable `erb-require-trailing-newline` in `.herb.yml`")

    expect(action && configEdit(action)).toBe(dedent`
      version: 0.10.3
      linter:
        rules:
          erb-requires-trailing-newline:
            severity: hint
            enabled: false
    ` + "\n")
  })

  it("disables a renamed rule under its current name when both names are configured", async () => {
    writeConfig(dedent`
      version: 0.10.3
      linter:
        rules:
          erb-requires-trailing-newline:
            severity: hint
          erb-require-trailing-newline:
            severity: error
    ` + "\n")

    const service = await createService()
    const action = service.createCodeActions(URI, [disableDiagnostic("erb-require-trailing-newline")], "<div></div>").find(action => action.title === "Herb Linter: Disable `erb-require-trailing-newline` in `.herb.yml`")

    expect(action && configEdit(action)).toBe(dedent`
      version: 0.10.3
      linter:
        rules:
          erb-requires-trailing-newline:
            severity: hint
          erb-require-trailing-newline:
            severity: error
            enabled: false
    ` + "\n")
  })

  it("handles a long run of whitespace in an unclosed comment quickly", async () => {
    const service = await createService()
    const source = `<%#herb:disable${"\t".repeat(4000)}`
    const start = performance.now()

    service.createCodeActions(URI, [disableDiagnostic("html-tag-name-lowercase")], source)

    expect(performance.now() - start).toBeLessThan(1000)
  })

  it("fixes an offense reported after an emoji", async () => {
    const service = await createService()
    const document = TextDocument.create(URI, "erb", 1, "😀<DIV></DIV>\n")

    const diagnostic: Diagnostic = {
      range: Range.create(0, 3, 0, 6),
      message: "",
      severity: DiagnosticSeverity.Error,
      source: "Herb Linter ",
      code: "html-tag-name-lowercase",
      data: { rule: "html-tag-name-lowercase" }
    }

    const params = {
      textDocument: { uri: URI },
      range: diagnostic.range,
      context: { diagnostics: [diagnostic] }
    } as CodeActionParams

    const actions = await service.autofixCodeActions(params, document)

    expect(actions.some(action => action.diagnostics?.includes(diagnostic))).toBe(true)
  })

  it("fixes indentation to the style the diagnostics were reported against", async () => {
    const service = await createService({ formatter: { indentStyle: "tab", indentWidth: 2 } })
    const document = TextDocument.create(URI, "erb", 1, "<div>\n  <span>Hello</span>\n</div>\n")

    const diagnostic: Diagnostic = {
      range: Range.create(1, 0, 1, 2),
      message: "Indent with tabs instead of spaces.",
      severity: DiagnosticSeverity.Error,
      source: "Herb Linter ",
      code: "source-indentation",
      data: { rule: "source-indentation" }
    }

    const params = {
      textDocument: { uri: URI },
      range: diagnostic.range,
      context: { diagnostics: [diagnostic] }
    } as CodeActionParams

    const actions = await service.autofixCodeActions(params, document)
    const fix = actions.find(action => action.title.includes("Indent with tabs"))

    expect(fix).toBeDefined()
    expect(fix?.edit?.changes?.[URI][0].newText).toBe("<div>\n\t<span>Hello</span>\n</div>\n")
  })

  it("keeps the disable comment of a custom rule that has the former name of a built-in rule", async () => {
    const document = TextDocument.create(URI, "erb", 1, "<p></p> <%# herb:disable erb-requires-trailing-newline %>\n")

    const params = {
      textDocument: { uri: URI },
      range: Range.create(0, 0, 0, 0),
      context: { diagnostics: [] as Diagnostic[] }
    } as CodeActionParams

    const withoutCustomRule = await (await createService()).autofixCodeActions(params, document)

    expect(withoutCustomRule.map(action => action.title)).toEqual(["Herb Linter: Fix all 1 autocorrectable offense"])

    writeCustomRule(projectPath, "erb-requires-trailing-newline")

    expect(await (await createService()).autofixCodeActions(params, document)).toEqual([])
  })
})
