import dedent from "dedent"

import { describe, test, expect, beforeEach, afterEach } from "vitest"
import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import { version } from "../package.json"

const binary = resolve(__dirname, "../bin/herb-lint")

describe("--disable", { timeout: 30_000 }, () => {
  let directory: string
  let configPath: string

  beforeEach(() => {
    directory = realpathSync(mkdtempSync(join(tmpdir(), "herb-lint-disable-")))
    configPath = join(directory, ".herb.yml")
  })

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true })
  })

  function run(args: string[]) {
    const { stdout, stderr, status } = spawnSync(binary, args, {
      cwd: directory,
      encoding: "utf-8",
      env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: undefined, GITHUB_ACTIONS: undefined }
    })

    return { stdout: stdout.trim(), stderr: stderr.trim(), status }
  }

  test("disables rules and keeps the rest of the config", () => {
    writeFileSync(configPath, dedent`
      # project config
      version: ${version}

      linter:
        rules:
          all:
            enabled: true
          html-no-style-elements:
            enabled: true # keep this note
            severity: warning
    ` + "\n")

    const { stdout, status } = run([
      "--disable", "html-no-style-elements, html-no-title-attribute",
      "--disable", "html-img-require-alt,html-no-title-attribute"
    ])

    expect(status).toBe(0)
    expect(stdout).toBe(dedent`
      ✓ Disabled 3 rules in .herb.yml:

        ✓ html-no-style-elements
        ✓ html-no-title-attribute
        ✓ html-img-require-alt
    `)
    expect(readFileSync(configPath, "utf-8")).toBe(dedent`
      # project config
      version: ${version}

      linter:
        rules:
          all:
            enabled: true
          html-no-style-elements:
            enabled: false # keep this note
            severity: warning
          html-no-title-attribute:
            enabled: false
          html-img-require-alt:
            enabled: false
    ` + "\n")
  })

  test("creates a .herb.yml and the disabled rule stops reporting offenses", () => {
    writeFileSync(join(directory, "index.html.erb"), `<img src="image.png">\n`)

    expect(run(["index.html.erb", "--simple"]).stdout).toContain("html-img-require-alt")

    const { stdout, status } = run(["--disable", "html-img-require-alt"])

    expect(status).toBe(0)
    expect(stdout).toContain("✓ Created .herb.yml")
    expect(stdout).toContain("✓ Disabled 1 rule in .herb.yml:")
    expect(readFileSync(configPath, "utf-8")).toContain(`version: ${version}`)

    const lint = run(["index.html.erb", "--simple"])

    expect(lint.stdout).toContain("index.html.erb")
    expect(lint.stdout).not.toContain("html-img-require-alt")
  })

  test("reports rules that are already disabled without touching the file", () => {
    const content = "version: 0.11.3\nlinter:\n  rules:\n    html-no-title-attribute: { enabled: false }   # inline\n"

    writeFileSync(configPath, content)

    const { stdout, status } = run(["--disable", "html-no-title-attribute"])

    expect(status).toBe(0)
    expect(stdout).toBe(dedent`
      ✓ Already disabled in .herb.yml:

        - html-no-title-attribute
    `)
    expect(readFileSync(configPath, "utf-8")).toBe(content)
  })

  test("warns when a changed value is aliased elsewhere", () => {
    writeFileSync(configPath, dedent`
      version: 0.11.3
      linter:
        rules:
          html-no-title-attribute: &enabled
            enabled: true
          html-no-style-elements: *enabled
    ` + "\n")

    const { stdout, status } = run(["--disable", "html-no-title-attribute"])

    expect(status).toBe(0)
    expect(stdout).toBe(dedent`
      ✓ Disabled 1 rule in .herb.yml:

        ✓ html-no-title-attribute

      ! These values are aliased elsewhere in .herb.yml, so the keys using them changed too:

        ! linter.rules.html-no-title-attribute.enabled
    `)
  })

  test("warns that files with syntax errors are no longer reported when disabling parser-no-errors", () => {
    const { stdout, status } = run(["--disable", "parser-no-errors"])

    expect(status).toBe(0)
    expect(stdout).toBe(dedent`
      ✓ Created .herb.yml

      ✓ Disabled 1 rule in .herb.yml:

        ✓ parser-no-errors

      ! Files with syntax errors are no longer reported. Most other rules skip these files.
    `)
  })

  test("uses --config-file for both missing and existing configs", () => {
    const args = ["--config-file", "config/custom.herb.yml", "--disable", "html-no-title-attribute"]
    const { stdout, status } = run(args)

    expect(status).toBe(0)
    expect(stdout).toContain("✓ Created config/custom.herb.yml")
    expect(readFileSync(join(directory, "config/custom.herb.yml"), "utf-8")).toContain("html-no-title-attribute:\n      enabled: false")

    const rerun = run(args)

    expect(rerun.status).toBe(0)
    expect(rerun.stdout).toContain("✓ Already disabled in config/custom.herb.yml:")
    expect(existsSync(configPath)).toBe(false)
  })

  test("rejects unknown rules without writing a config", () => {
    const args = ["--disable", "html-no-title-attribute,html-no-title"]
    const { stderr, status } = run(args)

    expect(status).toBe(1)
    expect(stderr).toBe("✗ Unknown rule html-no-title passed to --disable. Did you mean html-no-title-attribute?")
    expect(existsSync(configPath)).toBe(false)

    const content = "version: 0.11.3\n"

    writeFileSync(configPath, content)

    expect(run(args).status).toBe(1)
    expect(readFileSync(configPath, "utf-8")).toBe(content)
  })

  test.each([
    "--init",
    "--upgrade",
    "--disable-failing",
    "--update-disable-counts",
    "--fix-unsafely",
    "--fix",
    "--all-rules",
  ])("rejects %s with --disable", flag => {
    const { stderr, status } = run(["--disable", "html-no-title-attribute", flag])

    expect(status).toBe(1)
    expect(stderr).toBe(`Error: --disable and ${flag} can't be combined.`)
    expect(existsSync(configPath)).toBe(false)
  })

  test.each([
    [["--disable", "html-no-title-attribute", "--only", "html-no-style-elements"], "Error: --disable and --only can't be combined."],
    [["--disable", ","], "Error: --disable requires at least one rule name."],
    [["--enable", "html-no-title-attribute", "--disable", "html-no-style-elements"], "Error: --enable and --disable can't be combined."],
    [["--disable", "html-no-title-attribute", "html-no-style-elements"], `Error: "html-no-style-elements" doesn't exist. To disable multiple rules, separate them with commas (e.g., --disable html-no-title-attribute,html-no-style-elements).`],
  ])("rejects %j", (args, message) => {
    const { stderr, status } = run(args)

    expect(status).toBe(1)
    expect(stderr).toBe(message)
    expect(existsSync(configPath)).toBe(false)
  })
})
