import { describe, test, expect, beforeEach, afterEach } from "vitest"
import { spawnSync } from "node:child_process"
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const binary = resolve(__dirname, "../bin/stimulus-lint")

describe("--disable", { timeout: 30_000 }, () => {
  let directory: string

  beforeEach(() => {
    directory = realpathSync(mkdtempSync(join(tmpdir(), "stimulus-lint-disable-")))
    writeFileSync(join(directory, "index.html.erb"), `<div data-controller="unknown"></div>\n`)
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

    return { stdout, stderr, status }
  }

  test("stops reporting a disabled Stimulus rule, except with --only and --all-rules", () => {
    const rule = "stimulus-data-controller-valid"

    expect(run("index.html.erb", "--simple").stdout).toContain(rule)
    expect(run("--disable", rule).status).toBe(0)

    const { stdout } = run("index.html.erb", "--simple")

    expect(stdout).toContain("Stimulus Project Info")
    expect(stdout).not.toContain(rule)
    expect(run("index.html.erb", "--simple", "--only", rule).stdout).toContain(rule)
    expect(run("index.html.erb", "--simple", "--all-rules").stdout).toContain(rule)
  })

  test("lists disabled Stimulus rules when --enable gets an unknown rule", () => {
    const listedStimulusRules = () => run("--enable", "zzzzzzzzzzzz").stderr.split("\n").map(line => line.trim()).filter(line => line.startsWith("stimulus-"))

    expect(listedStimulusRules()).toEqual([])

    run("--disable", "stimulus-data-controller-valid,stimulus-attribute-format")

    expect(listedStimulusRules()).toEqual(["stimulus-attribute-format", "stimulus-data-controller-valid"])
  })

  test("honors all.enabled for Stimulus rules and allows overrides", () => {
    const rule = "stimulus-data-controller-valid"
    const configPath = join(directory, ".herb.yml")
    const config = "linter:\n  rules:\n    all:\n      enabled: false\n"

    writeFileSync(configPath, config)

    const { stdout, status } = run("index.html.erb", "--simple")

    expect(stdout).not.toContain(rule)
    expect(status).toBe(0)
    expect(run("index.html.erb", "--simple", "--only", rule).stdout).toContain(rule)
    expect(run("index.html.erb", "--simple", "--all-rules").stdout).toContain(rule)

    writeFileSync(configPath, `${config}    ${rule}:\n      enabled: true\n`)

    expect(run("index.html.erb", "--simple").stdout).toContain(rule)
  })
})
