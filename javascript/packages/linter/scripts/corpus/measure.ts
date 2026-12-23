#!/usr/bin/env -S npx tsx

import { spawn } from "node:child_process"
import { closeSync, constants, cpSync, mkdtempSync, openSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { availableParallelism, tmpdir } from "node:os"
import { join, relative, resolve } from "node:path"
import { parseArgs } from "node:util"

import type { CorpusPosition, CorpusRun } from "./types.js"

const CONFIG = "framework: actionview\nlinter:\n  enabled: true\n"

interface LinterReport {
  offenses: {
    filename: string
    message: string
    severity: string
    code: string
    location: { start: CorpusPosition, end: CorpusPosition }
  }[]
  summary: { filesChecked: number } | null
  message: string | null
}

function runLinter(linter: string, project: string, rules: string[], output: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdout = openSync(output, "w")
    const args = [linter, "--json", "--no-custom-rules", "--jobs", "1", "--only", rules.join(",")]
    const child = spawn(process.execPath, args, { cwd: project, stdio: ["ignore", stdout, "pipe"] })

    let stderr = ""

    child.stderr!.on("data", chunk => { stderr += chunk })
    child.on("error", reject)
    child.on("close", () => {
      closeSync(stdout)
      resolve(stderr)
    })
  })
}

/**
 * Lints a copy of the app, so that its own `.herb.yml` can be replaced. Apps
 * disable rules there, which would hide the offenses we want to count.
 */
async function measureApp(app: string, corpus: string, linter: string, workspace: string, run: CorpusRun): Promise<void> {
  const project = join(workspace, app)
  const output = join(workspace, `${app}.json`)

  cpSync(join(corpus, app), project, { recursive: true, mode: constants.COPYFILE_FICLONE })
  writeFileSync(join(project, ".herb.yml"), CONFIG)

  const stderr = await runLinter(linter, project, run.rules, output)

  try {
    const report = JSON.parse(readFileSync(output, "utf8")) as LinterReport

    if (!report.summary && !report.message?.startsWith("No files found")) {
      throw new Error(report.message ?? "the linter did not finish")
    }

    run.templates[app] = report.summary?.filesChecked ?? 0

    for (const { filename, code, location, severity, message } of report.offenses) {
      if (!run.rules.includes(code)) continue

      run.offenses.push({ rule: code, file: relative(workspace, resolve(project, filename)), start: location.start, end: location.end, severity, message })
    }
  } catch (error) {
    run.failures.push({ app, error: stderr.trim().split("\n")[0] || String(error) })
  }

  rmSync(project, { recursive: true, force: true })
  rmSync(output, { force: true })
}

async function main() {
  const { values } = parseArgs({
    options: {
      linter: { type: "string" },
      corpus: { type: "string" },
      only: { type: "string" },
      out: { type: "string" },
      jobs: { type: "string", default: String(availableParallelism()) },
    },
  })

  if (!values.linter || !values.corpus || !values.only || !values.out) {
    console.error("usage: measure.ts --linter <linter package> --corpus <directory> --only <rules> --out <file> [--jobs <n>]")
    process.exit(1)
  }

  const corpus = resolve(values.corpus)
  const linter = resolve(values.linter, "bin/herb-lint")
  const workspace = realpathSync(mkdtempSync(join(tmpdir(), "herb-corpus-")))

  const apps = readdirSync(corpus, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name)
  const run: CorpusRun = { rules: values.only.split(","), apps: apps.length, templates: {}, failures: [], offenses: [] }
  const queue = [...apps]

  try {
    await Promise.all(Array.from({ length: Math.max(1, Number(values.jobs)) }, async () => {
      for (let app = queue.shift(); app !== undefined; app = queue.shift()) {
        await measureApp(app, corpus, linter, workspace, run)
      }
    }))
  } finally {
    rmSync(workspace, { recursive: true, force: true })
  }

  run.offenses.sort((a, b) => a.file.localeCompare(b.file) || a.start.line - b.start.line || a.start.column - b.start.column || a.rule.localeCompare(b.rule))
  run.failures.sort((a, b) => a.app.localeCompare(b.app))

  writeFileSync(values.out, `${JSON.stringify(run, null, 2)}\n`)

  const templates = Object.values(run.templates).reduce((sum, count) => sum + count, 0)

  console.log(`${run.offenses.length} offenses in ${templates} templates across ${run.apps} apps, ${run.failures.length} apps failed`)

  if (templates === 0) {
    console.error("The linter did not check any template")
    process.exit(1)
  }
}

main()
