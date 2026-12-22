import { describe, test, expect, beforeEach, afterEach } from "vitest"
import { spawnSync } from "child_process"
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "fs"
import { tmpdir } from "os"
import { basename, join, resolve } from "path"

const binary = resolve("bin/herb-print")

describe("herb-print exclude patterns", () => {
  let project: string
  let mail: string

  beforeEach(() => {
    project = mkdtempSync(join(tmpdir(), "herb-print-exclude-"))
    mail = join(project, "mail")

    mkdirSync(mail)
    writeFileSync(join(project, ".herb.yml"), 'linter:\n  exclude:\n    - "mail/notice.html.erb"\n')
    writeFileSync(join(mail, "notice.html.erb"), "<p>notice</p>\n")
    writeFileSync(join(mail, "other.html.erb"), "<p>other</p>\n")
  })

  afterEach(() => {
    rmSync(project, { recursive: true, force: true })
  })

  test.each([
    ["the configured patterns", ["--glob", "--verbose"]],
    ["a glob", ["*.erb", "--glob", "--verbose"]],
  ])("matches exclude patterns against the project from a subdirectory, given %s", (_description, args) => {
    const result = spawnSync("node", [binary, ...args], { cwd: mail, encoding: "utf-8", env: { ...process.env, NO_COLOR: "1" } })
    const output = result.stdout.replace(/\x1b\[\d+m/g, "")
    const processed = [...output.matchAll(/✓ (.+?): Processed/g)].map(match => basename(match[1]))

    expect(result.status).toBe(0)
    expect(processed).toEqual(["other.html.erb"])
  })

  test.each([
    ["an excluded file", "notice.html.erb"],
    ["a file the default excludes leave out of the subdirectory", "node_modules/dependency/template.html.erb"],
  ])("skips %s given from a subdirectory", (_description, file) => {
    mkdirSync(join(mail, "node_modules", "dependency"), { recursive: true })
    writeFileSync(join(mail, "node_modules", "dependency", "template.html.erb"), "<p>dependency</p>\n")

    const result = spawnSync("node", [binary, file], { cwd: mail, encoding: "utf-8" })

    expect(result.status).toBe(0)
    expect(result.stderr).toBe(
      `✓ Using Herb config file at ${join(realpathSync(project), ".herb.yml")}\n` +
      `⚠️  File ${file} is excluded by configuration patterns.\n` +
      "   Use --force to print it anyway.\n\n"
    )
  })
})
