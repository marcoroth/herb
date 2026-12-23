#!/usr/bin/env -S npx tsx

import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { parseArgs } from "node:util"

import type { ChangedRules, CorpusOffense, CorpusRun } from "./types.js"

const MARKER = "<!-- corpus-linter-report -->"
const SAMPLE_SIZE = 25
const MAX_SOURCE_LENGTH = 140
const MAX_FAILURES = 10

/** GitHub rejects comments above 65,536 characters. */
const MAX_DETAILS_LENGTH = 55_000

const number = new Intl.NumberFormat("en-US")

function plural(count: number, noun: string): string {
  return `${number.format(count)} ${noun}${count === 1 ? "" : "s"}`
}

function appOf(offense: CorpusOffense): string {
  return offense.file.split("/")[0]
}

function keyOf({ rule, file, line, column }: CorpusOffense): string {
  return [rule, file, line, column].join("\0")
}

/** Returns the offenses of `run` that have no counterpart in `other`. */
function difference(run: CorpusOffense[], other: CorpusOffense[]): CorpusOffense[] {
  const remaining = new Map<string, number>()

  for (const offense of other) {
    remaining.set(keyOf(offense), (remaining.get(keyOf(offense)) ?? 0) + 1)
  }

  return run.filter(offense => {
    const count = remaining.get(keyOf(offense)) ?? 0

    if (count > 0) remaining.set(keyOf(offense), count - 1)

    return count === 0
  })
}

/** Takes one offense per app in turn, so that a single app can't fill the whole sample. */
function sample(offenses: CorpusOffense[]): CorpusOffense[] {
  const byApp = new Map<string, CorpusOffense[]>()

  for (const offense of offenses) {
    byApp.set(appOf(offense), [...(byApp.get(appOf(offense)) ?? []), offense])
  }

  const sampled: CorpusOffense[] = []
  const groups = [...byApp.values()]

  for (let index = 0; sampled.length < Math.min(SAMPLE_SIZE, offenses.length); index++) {
    for (const group of groups) {
      if (group[index] && sampled.length < SAMPLE_SIZE) sampled.push(group[index])
    }
  }

  return sampled.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)
}

/** Templates contain characters that Markdown would interpret, even inside of `<code>`. */
function escapeCell(text: string): string {
  return text.replace(/[&<>|\\`*_[\]~@#]/g, character => `&#${character.charCodeAt(0)};`)
}

function sourceLine(corpus: string, offense: CorpusOffense): string {
  const path = join(corpus, offense.file)
  const line = existsSync(path) ? readFileSync(path, "utf8").split("\n")[offense.line - 1] ?? "" : ""
  const start = line.length > MAX_SOURCE_LENGTH ? Math.max(0, offense.column - 20) : 0
  const excerpt = line.slice(start, start + MAX_SOURCE_LENGTH).trim()

  return `${start > 0 ? "…" : ""}${excerpt}${start + MAX_SOURCE_LENGTH < line.length ? "…" : ""}`
}

function offenseTable(title: string, offenses: CorpusOffense[], corpus: string, commit: string): string[] {
  if (offenses.length === 0) return []

  const byLine = new Map(offenses.map(offense => [`${offense.file}:${offense.line}`, offense]))
  const sampled = sample([...byLine.values()])
  const lines = [`<details><summary>${title}</summary>`, "", "| Template | Source |", "| --- | --- |"]

  for (const offense of sampled) {
    const path = offense.file.split("/").map(encodeURIComponent).join("/")
    const url = `https://github.com/marcoroth/herb-corpus/blob/${commit}/erb/${path}?plain=1#L${offense.line}`

    lines.push(`| [${escapeCell(offense.file)}:${offense.line}](${url}) | <code>${escapeCell(sourceLine(corpus, offense))}</code> |`)
  }

  if (sampled.length < byLine.size) {
    lines.push("", `_Showing ${sampled.length} of ${number.format(byLine.size)} lines, spread over as many apps as possible._`)
  }

  return [...lines, "", "</details>", ""]
}

function readRun(path: string | undefined): CorpusRun | undefined {
  return path && existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) as CorpusRun : undefined
}

function main() {
  const { values } = parseArgs({
    options: {
      rules: { type: "string" },
      base: { type: "string" },
      branch: { type: "string" },
      corpus: { type: "string" },
      commit: { type: "string", default: "main" },
      out: { type: "string" },
    },
  })

  const branch = readRun(values.branch)
  const base = readRun(values.base)

  if (!values.rules || !values.corpus || !values.out || !branch) {
    console.error("usage: report.ts --rules <file> --branch <run> --corpus <directory> --out <file> [--base <run>] [--commit <sha>]")
    process.exit(1)
  }

  const rules = JSON.parse(readFileSync(values.rules, "utf8")) as ChangedRules

  if (rules.changed.length > 0 && !base) {
    console.error("The pull request changes existing rules, so --base is required")
    process.exit(1)
  }

  const summary: string[] = []
  const details: string[] = []
  const omitted: string[] = []

  for (const rule of [...rules.added, ...rules.changed]) {
    const isNew = rules.added.includes(rule)
    const after = branch.offenses.filter(offense => offense.rule === rule)
    const before = base?.offenses.filter(offense => offense.rule === rule) ?? []
    const gained = difference(after, before)
    const lost = difference(before, after)
    const templates = new Set(after.map(offense => offense.file)).size
    const apps = new Set(after.map(appOf)).size
    const change = isNew ? "new rule" : gained.length + lost.length === 0 ? "no change" : `+${number.format(gained.length)} / -${number.format(lost.length)}`

    summary.push(`| \`${rule}\` | ${isNew ? "–" : number.format(before.length)} | ${number.format(after.length)} | ${change} | ${number.format(templates)} | ${number.format(apps)} |`)

    const tables = [
      ...offenseTable(`<code>${rule}</code>: ${plural(gained.length, isNew ? "offense" : "new offense")}`, gained, values.corpus, values.commit),
      ...offenseTable(`<code>${rule}</code>: ${plural(lost.length, "offense")} no longer reported`, lost, values.corpus, values.commit),
    ]

    if ([...details, ...tables].join("\n").length > MAX_DETAILS_LENGTH) {
      omitted.push(`\`${rule}\``)
    } else {
      details.push(...tables)
    }
  }

  const failures = [...(base?.failures ?? []).map(failure => ({ ...failure, run: "base" })), ...branch.failures.map(failure => ({ ...failure, run: "branch" }))]

  const report = [
    MARKER,
    "### Corpus: Linter offenses",
    "",
    "| Rule | Before | After | Change | Templates | Apps |",
    "| --- | ---: | ---: | ---: | ---: | ---: |",
    ...summary,
    "",
    `Only the rules this pull request adds or changes were run, over ${plural(branch.templates, "template")} from ${plural(branch.apps, "app")} in [\`herb-corpus\`](https://github.com/marcoroth/herb-corpus).`,
    "",
    ...details,
  ]

  if (omitted.length > 0) {
    report.push(`The offenses of ${omitted.join(", ")} don't fit into this comment. The \`corpus-linter-runs\` artifact lists all of them.`, "")
  }

  if (failures.length > 0) {
    report.push("> [!WARNING]", `> The linter failed on ${plural(failures.length, "run")}, so the counts are incomplete:`)
    report.push(...failures.slice(0, MAX_FAILURES).map(({ app, run, error }) => `> - \`${app}\` (${run}): <code>${escapeCell(error)}</code>`))

    if (failures.length > MAX_FAILURES) report.push(`> - and ${number.format(failures.length - MAX_FAILURES)} more`)

    report.push("")
  }

  writeFileSync(values.out, report.join("\n"))
  console.log(report.join("\n"))
}

main()
