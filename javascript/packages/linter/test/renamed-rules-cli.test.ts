import dedent from "dedent"

import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import { version } from "../package.json"

const binary = resolve(__dirname, "../bin/herb-lint")

describe("renamed rules in the CLI", { timeout: 30_000 }, () => {
  let directory: string
  let configPath: string

  beforeEach(() => {
    directory = realpathSync(mkdtempSync(join(tmpdir(), "herb-lint-renamed-rules-")))
    configPath = join(directory, ".herb.yml")

    writeFileSync(join(directory, "test.html.erb"), "<div></div>")
  })

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true })
  })

  function run(...args: string[]) {
    const { stdout, stderr, status } = spawnSync(binary, args, {
      cwd: directory,
      encoding: "utf-8",
      env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: undefined, GITHUB_ACTIONS: undefined }
    })

    return { stdout, warnings: stderr.split("\n").filter(line => line.startsWith("⚠️")), status }
  }

  function writeConfig(rules: string) {
    writeFileSync(configPath, `version: ${version}\nframework: ruby\nlinter:\n  rules:\n${rules}`)
  }

  test("reports a former name in .herb.yml and keeps its configuration", () => {
    writeConfig("    erb-requires-trailing-newline:\n      enabled: false\n")

    const { warnings, status } = run("test.html.erb")

    expect(warnings).toEqual(["⚠️  Rule erb-requires-trailing-newline in .herb.yml was renamed to erb-require-trailing-newline."])
    expect(status).toBe(0)
  })

  test("reports a former name that is configured next to the current name", () => {
    writeConfig("    erb-requires-trailing-newline:\n      enabled: false\n    erb-require-trailing-newline:\n      enabled: true\n")

    const { warnings, status } = run("test.html.erb")

    expect(warnings).toEqual(["⚠️  Rule erb-requires-trailing-newline in .herb.yml was renamed to erb-require-trailing-newline. Its configuration is ignored, because the new name is configured too."])
    expect(status).toBe(1)
  })

  test("keeps the configuration in parallel workers and reports the name once", () => {
    writeConfig("    erb-requires-trailing-newline:\n      enabled: false\n")

    for (let index = 0; index < 10; index++) {
      writeFileSync(join(directory, `test-${index}.html.erb`), "<div></div>")
    }

    const { warnings, status } = run("--jobs", "2")

    expect(warnings).toEqual(["⚠️  Rule erb-requires-trailing-newline in .herb.yml was renamed to erb-require-trailing-newline."])
    expect(status).toBe(0)
  })

  test("doesn't print warnings for structured formats", () => {
    writeConfig("    erb-requires-trailing-newline:\n      enabled: false\n")

    const { stdout, warnings, status } = run("test.html.erb", "--json", "--only", "erb-requires-trailing-newline")

    expect(warnings).toEqual([])
    expect(JSON.parse(stdout).offenses.map((offense: { code: string }) => offense.code)).toEqual(["erb-require-trailing-newline"])
    expect(status).toBe(1)
  })

  test("runs a rule passed to --only by its former name", () => {
    const { warnings, status } = run("test.html.erb", "--only", "erb-requires-trailing-newline")

    expect(warnings).toEqual(["⚠️  Rule erb-requires-trailing-newline passed to --only was renamed to erb-require-trailing-newline."])
    expect(status).toBe(1)
  })

  test.each([["--enable", true], ["--disable", false]])("writes the current name of a rule passed to %s", (flag, enabled) => {
    writeFileSync(configPath, `version: ${version}\n`)

    const { warnings, status } = run(flag, "erb-requires-trailing-newline")

    expect(warnings).toEqual([`⚠️  Rule erb-requires-trailing-newline passed to ${flag} was renamed to erb-require-trailing-newline.`])
    expect(readFileSync(configPath, "utf-8")).toBe(dedent`
      version: ${version}
      linter:
        rules:
          erb-require-trailing-newline:
            enabled: ${enabled}
    ` + "\n")
    expect(status).toBe(0)
  })

  test.each([["--disable", "erb-require-trailing-newline"], ["--disable-failing", "test.html.erb"]])("%s keeps the rest of the configuration of a former name", (flag, argument) => {
    writeConfig("    erb-requires-trailing-newline:\n      enabled: true\n      severity: warning\n")

    const { status } = run(flag, argument)

    expect(readFileSync(configPath, "utf-8")).toBe(dedent`
      version: ${version}
      framework: ruby
      linter:
        rules:
          erb-requires-trailing-newline:
            enabled: false
            severity: warning
    ` + "\n")
    expect(status).toBe(0)
  })

  test("replaces a former name in a comment with --fix", () => {
    const template = join(directory, "test.html.erb")

    writeFileSync(configPath, `version: ${version}\nframework: ruby\n`)
    writeFileSync(template, "<div></div> <%# herb:disable erb-requires-trailing-newline %>")

    run("test.html.erb", "--fix")

    expect(readFileSync(template, "utf-8")).toBe("<div></div> <%# herb:disable erb-require-trailing-newline %>")
  })
})
