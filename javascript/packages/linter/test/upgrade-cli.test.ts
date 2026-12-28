import { describe, test, expect, beforeEach, afterEach } from "vitest"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import { version } from "../package.json"

const binary = resolve(__dirname, "../bin/herb-lint")

describe("--upgrade", { timeout: 30_000 }, () => {
  let directory: string

  beforeEach(() => {
    directory = realpathSync(mkdtempSync(join(tmpdir(), "herb-lint-upgrade-")))
  })

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true })
  })

  function run(args: string[]) {
    const { stdout, status } = spawnSync(binary, args, {
      cwd: directory,
      encoding: "utf-8",
      env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: undefined, GITHUB_ACTIONS: undefined }
    })

    return { stdout: stdout.trim(), status }
  }

  test("adds a missing version", () => {
    const configPath = join(directory, ".herb.yml")
    writeFileSync(configPath, "linter:\n  enabled: true\n")

    const { stdout, status } = run(["--upgrade"])

    expect(status).toBe(0)
    expect(stdout).toContain(`Updated .herb.yml version from unversioned to ${version}`)
    expect(readFileSync(configPath, "utf-8")).toBe(`version: ${version}\nlinter:\n  enabled: true\n`)
  })

  test("updates the version of a config file with a custom name", () => {
    const configPath = join(directory, "custom.herb.yml")
    writeFileSync(configPath, "version: 0.0.1\n")
    writeFileSync(join(directory, ".herb.yml"), "version: 0.0.1\n")

    const { status } = run(["--upgrade", "--config-file", "custom.herb.yml"])

    expect(status).toBe(0)
    expect(readFileSync(configPath, "utf-8")).toBe(`version: ${version}\n`)
    expect(readFileSync(join(directory, ".herb.yml"), "utf-8")).toBe("version: 0.0.1\n")
  })
})
