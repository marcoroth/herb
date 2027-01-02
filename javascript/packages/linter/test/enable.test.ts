import dedent from "dedent"

import { describe, test, expect, beforeEach, afterEach } from "vitest"
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import { rules } from "../src/rules.js"
import { version } from "../package.json"

const binary = resolve(__dirname, "../bin/herb-lint")

describe("--enable", { timeout: 30_000 }, () => {
  let directory: string
  let configPath: string

  beforeEach(() => {
    directory = realpathSync(mkdtempSync(join(tmpdir(), "herb-lint-enable-")))
    configPath = join(directory, ".herb.yml")
  })

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true })
  })

  function run(args: string[], cwd = directory) {
    const { stdout, stderr, status } = spawnSync(binary, args, {
      cwd,
      encoding: "utf-8",
      env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: undefined, GITHUB_ACTIONS: undefined }
    })

    return { stdout: stdout.trim(), stderr: stderr.trim(), status }
  }

  test("enables a rule and keeps the rest of the config", () => {
    writeFileSync(configPath, dedent`
      # project config
      version: 0.11.3

      linter:
        rules:
          html-no-style-elements:
            enabled: false # not yet
            severity: warning
    ` + "\n")

    const { stdout, status } = run(["--enable", "html-no-style-elements,html-no-title-attribute"])

    expect(status).toBe(0)
    expect(stdout).toBe(dedent`
      ✓ Enabled 2 rules in .herb.yml:

        ✓ html-no-style-elements
        ✓ html-no-title-attribute

        Run herb-lint --only html-no-style-elements,html-no-title-attribute to see what they report.
    `)

    expect(readFileSync(configPath, "utf-8")).toBe(dedent`
      # project config
      version: 0.11.3

      linter:
        rules:
          html-no-style-elements:
            enabled: true # not yet
            severity: warning
          html-no-title-attribute:
            enabled: true
    ` + "\n")
  })

  test("creates a .herb.yml and the enabled rule reports offenses", () => {
    writeFileSync(join(directory, "index.html.erb"), `<div title="Hello">Hello</div>\n`)

    expect(run(["index.html.erb", "--simple"]).stdout).not.toContain("html-no-title-attribute")

    const { stdout, status } = run(["--enable", "html-no-title-attribute"])

    expect(status).toBe(0)
    expect(stdout).toContain("✓ Created .herb.yml")
    expect(readFileSync(configPath, "utf-8")).toContain(`version: ${version}`)

    expect(run(["index.html.erb", "--simple"]).stdout).toContain("html-no-title-attribute")
  })

  test("runs a framework-specific rule without setting the framework", () => {
    writeFileSync(join(directory, "_card.html.erb"), `<div><%= title %></div>\n`)

    run(["--enable", "erb-strict-locals-required"])

    expect(run(["_card.html.erb", "--simple"]).stdout).toContain("erb-strict-locals-required")
  })

  test("updates the project config when run from a subdirectory", () => {
    const subdirectory = join(directory, "app/views")

    mkdirSync(subdirectory, { recursive: true })
    writeFileSync(configPath, "version: 0.11.3\n")

    const { status } = run(["--enable", "html-no-title-attribute"], subdirectory)

    expect(status).toBe(0)
    expect(readFileSync(configPath, "utf-8")).toContain("html-no-title-attribute")
    expect(existsSync(join(subdirectory, ".herb.yml"))).toBe(false)
  })

  test("reports rules that are already enabled without touching the file", () => {
    const content = "version: 0.11.3\nlinter:\n  rules:\n    html-no-title-attribute: { enabled: true }   # inline\n"

    writeFileSync(configPath, content)

    const { stdout, status } = run(["--enable", "html-no-title-attribute"])

    expect(status).toBe(0)
    expect(stdout).toBe(dedent`
      ✓ Already enabled in .herb.yml:

        - html-no-title-attribute
    `)
    expect(readFileSync(configPath, "utf-8")).toBe(content)
  })

  test("warns when an enabled value is aliased elsewhere", () => {
    writeFileSync(configPath, dedent`
      version: 0.11.3
      linter:
        rules:
          html-no-title-attribute: &disabled
            enabled: false
          html-no-style-elements: *disabled
    ` + "\n")

    const { stdout, status } = run(["--enable", "html-no-title-attribute"])

    expect(status).toBe(0)
    expect(stdout).toBe(dedent`
      ✓ Enabled 1 rule in .herb.yml:

        ✓ html-no-title-attribute

      ! These values are aliased elsewhere in .herb.yml, so the keys using them changed too:

        ! linter.rules.html-no-title-attribute.enabled

        Run herb-lint --only html-no-title-attribute to see what it reports.
    `)
  })

  test("creates a missing --config-file", () => {
    const { stdout, status } = run(["--config-file", "config/.herb.yml", "--enable", "html-no-title-attribute"])

    expect(status).toBe(0)
    expect(stdout).toContain("✓ Created config/.herb.yml")
    expect(readFileSync(join(directory, "config/.herb.yml"), "utf-8")).toContain("html-no-title-attribute:")
    expect(existsSync(configPath)).toBe(false)
  })

  test("doesn't create a missing --config-file for an unknown rule", () => {
    const { status } = run(["--config-file", "config/.herb.yml", "--enable", "zzzzzzzzzzzz"])

    expect(status).toBe(1)
    expect(existsSync(join(directory, "config"))).toBe(false)
  })

  test("--init creates a missing --config-file", () => {
    const { stdout, status } = run(["--config-file", "config/.herb.yml", "--init"])

    expect(status).toBe(0)
    expect(stdout).toContain(`✓ Configuration initialized at ${join(directory, "config/.herb.yml")}`)
    expect(existsSync(join(directory, "config/.herb.yml"))).toBe(true)
    expect(existsSync(configPath)).toBe(false)
  })

  test("--init creates a config file with a custom name", () => {
    const { stdout, status } = run(["--config-file", "custom.herb.yml", "--init"])

    expect(status).toBe(0)
    expect(stdout).toContain(`✓ Configuration initialized at ${join(directory, "custom.herb.yml")}`)
    expect(existsSync(join(directory, "custom.herb.yml"))).toBe(true)
    expect(existsSync(configPath)).toBe(false)
  })

  test("--init sets up type checking when the project has TypeScript 7.1", () => {
    mkdirSync(join(directory, "node_modules/typescript"), { recursive: true })
    writeFileSync(join(directory, "node_modules/typescript/package.json"), '{ "version": "7.1.2" }')
    writeFileSync(join(directory, "tsconfig.json"), "{}")

    const { stdout, status } = run(["--init"])

    expect(status).toBe(0)
    expect(stdout.replaceAll(directory, "PROJECT")).toMatchInlineSnapshot(`
      "✓ Configuration initialized at PROJECT/.herb.yml
      ✓ VSCode extension recommended in .vscode/extensions.json
      ✓ Type checking for templates set up in tsconfig.herb.json
        Install @herb-tools/ts-content-mapper and run: tsc -p tsconfig.herb.json --noEmit --runExternalCode
        Edit this file to customize linter and formatter settings."
    `)
    expect(existsSync(join(directory, "tsconfig.herb.json"))).toBe(true)
  })

  test("--init says how to show type errors in the editor when the tsconfig.json already has references", () => {
    mkdirSync(join(directory, "node_modules/typescript"), { recursive: true })
    writeFileSync(join(directory, "node_modules/typescript/package.json"), '{ "version": "7.1.2" }')
    writeFileSync(join(directory, "tsconfig.json"), '{ "references": [] }')

    const { stdout, status } = run(["--init"])

    expect(status).toBe(0)
    expect(stdout.replaceAll(directory, "PROJECT")).toMatchInlineSnapshot(`
      "✓ Configuration initialized at PROJECT/.herb.yml
      ✓ VSCode extension recommended in .vscode/extensions.json
      ✓ Type checking for templates set up in tsconfig.herb.json
        Install @herb-tools/ts-content-mapper and run: tsc -p tsconfig.herb.json --noEmit --runExternalCode
        To see the errors in your editor, add { "path": "./tsconfig.herb.json" } to "references" in your tsconfig.json
        Edit this file to customize linter and formatter settings."
    `)
  })

  test("--init fails when the config file can't be created", () => {
    writeFileSync(join(directory, "blocked"), "")

    const { stdout, stderr, status } = run(["--config-file", "blocked/.herb.yml", "--init"])

    expect(status).toBe(1)
    expect(stdout).toBe("")
    expect(stderr).toContain(`✗ Configuration could not be created at ${join(directory, "blocked/.herb.yml")}`)
    expect(existsSync(join(directory, ".vscode"))).toBe(false)
  })

  test("fails without a stack trace when the config file can't be created", () => {
    writeFileSync(join(directory, "blocked"), "")

    const { stderr, status } = run(["--config-file", "blocked/.herb.yml", "--enable", "html-no-title-attribute"])

    expect(status).toBe(1)
    expect(stderr).toContain("✗ Could not update blocked/.herb.yml:")
    expect(stderr).not.toContain("    at ")
  })

  test("finds custom rules in the project root when using --config-file", () => {
    const explicitConfigPath = join(directory, "config/.herb.yml")

    mkdirSync(join(directory, "config"))
    mkdirSync(join(directory, ".herb/rules"), { recursive: true })
    writeFileSync(explicitConfigPath, "version: 0.11.3\n")
    writeFileSync(join(directory, ".herb/rules/my-rule.mjs"), dedent`
      export default class MyRule {
        static ruleName = "my-rule"
        static type = "source"
        check() { return [] }
      }
    `)

    const { status } = run(["--config-file", "config/.herb.yml", "--enable", "my-rule"])

    expect(status).toBe(0)
    expect(readFileSync(explicitConfigPath, "utf-8")).toContain("my-rule:")
    expect(existsSync(configPath)).toBe(false)
  })

  test("finds custom rules next to the config and in the directory it runs from", () => {
    const nested = join(directory, "nested")
    const customRule = (ruleName: string) => dedent`
      export default class CustomRule {
        static ruleName = "${ruleName}"
        static type = "source"
        check() { return [] }
      }
    `

    mkdirSync(join(directory, ".herb/rules"), { recursive: true })
    mkdirSync(join(nested, ".herb/rules"), { recursive: true })
    writeFileSync(configPath, "version: 0.11.3\n")
    writeFileSync(join(directory, ".herb/rules/root-rule.mjs"), customRule("root-rule"))
    writeFileSync(join(nested, ".herb/rules/nested-rule.mjs"), customRule("nested-rule"))

    const { status } = run(["--enable", "root-rule,nested-rule"], nested)

    expect(status).toBe(0)
    expect(readFileSync(configPath, "utf-8")).toBe(
      "version: 0.11.3\nlinter:\n  rules:\n    root-rule:\n      enabled: true\n    nested-rule:\n      enabled: true\n"
    )
  })

  test("rejects unknown rules and lists the disabled ones without writing a config", () => {
    const { stderr, status } = run(["--enable", "html-no-title-attribute,html-no-title"])

    const disabledRules = rules
      .filter(ruleClass => new ruleClass().defaultConfig?.enabled === false)
      .map(ruleClass => `  ${ruleClass.ruleName}`)
      .sort()

    expect(status).toBe(1)
    expect(stderr).toBe([
      "✗ Unknown rule html-no-title passed to --enable. Did you mean html-no-title-attribute?",
      "",
      "Disabled rules you can enable:",
      "",
      ...disabledRules
    ].join("\n"))
    expect(existsSync(configPath)).toBe(false)
  })

  test("lists disabled rules based on the project config", () => {
    writeFileSync(configPath, dedent`
      version: ${version}

      linter:
        rules:
          all:
            enabled: true
          html-img-require-alt:
            enabled: false
    ` + "\n")

    const { stderr, status } = run(["--enable", "zzzzzzzzzzzz"])

    expect(status).toBe(1)
    expect(stderr).toBe(dedent`
      ✗ Unknown rule zzzzzzzzzzzz passed to --enable.

      Disabled rules you can enable:

        html-img-require-alt
    `)
  })

  test.each([
    [["--enable", ","], "Error: --enable requires at least one rule name."],
    [["--enable", "html-no-title-attribute", "--fix"], "Error: --enable and --fix can't be combined."],
    [["--enable", "html-no-title-attribute", "--init"], "Error: --enable and --init can't be combined."],
    [["--enable", "html-no-title-attribute", "html-no-style-elements"], `Error: "html-no-style-elements" doesn't exist. To enable multiple rules, separate them with commas (e.g., --enable html-no-title-attribute,html-no-style-elements).`],
  ])("rejects %j", (args, message) => {
    const { stderr, status } = run(args)

    expect(status).toBe(1)
    expect(stderr).toBe(message)
    expect(existsSync(configPath)).toBe(false)
  })
})
