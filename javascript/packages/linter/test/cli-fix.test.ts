import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import { afterEach, beforeEach, describe, expect, test } from "vitest"

const FILE_NAMES = Array.from({ length: 10 }, (_, index) => `list-${index}.html.erb`)

describe("CLI offenses after --fix", () => {
  let root: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "herb-cli-fix-"))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  function write(source: string) {
    for (const name of FILE_NAMES) writeFileSync(join(root, name), source, "utf-8")
  }

  function fix(jobs: string, rules: string) {
    const args = [resolve(process.cwd(), "bin/herb-lint"), "*.html.erb", "--fix", "--json", "--jobs", jobs, "--only", rules]
    const env = { ...process.env, NO_COLOR: "1", FORCE_COLOR: undefined, GITHUB_ACTIONS: undefined }

    try {
      return { result: JSON.parse(execFileSync("node", args, { cwd: root, encoding: "utf-8", env, stdio: ["ignore", "pipe", "pipe"] })), exitCode: 0 }
    } catch (error: any) {
      return { result: JSON.parse(error.stdout), exitCode: error.status }
    }
  }

  test.each(["1", "2"])("doesn't report parser errors that were fixed with --jobs %s", (jobs) => {
    write("<ul>\n  <li>Item\n</ul>\n")

    const { result, exitCode } = fix(jobs, "parser-no-errors,html-require-closing-tags")

    expect(readFileSync(join(root, FILE_NAMES[0]), "utf-8")).toBe("<ul>\n  <li>Item</li>\n</ul>\n")
    expect(result.offenses).toEqual([])
    expect(result.summary.totalErrors).toBe(0)
    expect(exitCode).toBe(0)
  })

  test.each(["1", "2"])("reports offenses at their location in the fixed file with --jobs %s", (jobs) => {
    write("<ul><li>Item<li><img src=\"logo.png\"></ul>\n")

    const { result } = fix(jobs, "parser-no-errors,html-require-closing-tags,html-img-require-alt")
    const offenses = result.offenses.map((offense: any) => [offense.filename, offense.code, offense.location.start])

    expect(offenses.sort()).toEqual(FILE_NAMES.map(name => [name, "html-img-require-alt", { line: 1, column: 22 }]))
    expect(result.summary.totalOffenses).toBe(FILE_NAMES.length)
  })
})
