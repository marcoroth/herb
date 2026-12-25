#!/usr/bin/env -S npx tsx

import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { parseArgs } from "node:util"

import type { ChangedRules, CorpusOffense, CorpusPosition, CorpusRun } from "./types.js"

interface OffensePair {
  before: CorpusOffense
  after: CorpusOffense
}

interface Comparison {
  gained: CorpusOffense[]
  lost: CorpusOffense[]
  reworded: OffensePair[]
  moved: OffensePair[]
}

interface Entry {
  offense: CorpusOffense
  /** The text that entries are grouped under, usually the message. */
  heading: string
  note?: string
}

const MARKER = "<!-- corpus-linter-report -->"
const SAMPLE_SIZE = 25
const MAX_SOURCE_LENGTH = 140
const MAX_WARNINGS = 10
const MAX_ERROR_LENGTH = 200

/** GitHub rejects comments above 65,536 characters. */
const MAX_REPORT_LENGTH = 65_000

const number = new Intl.NumberFormat("en-US")

function plural(count: number, noun: string): string {
  return `${number.format(count)} ${noun}${count === 1 ? "" : "s"}`
}

function appOf(offense: CorpusOffense): string {
  return offense.file.split("/")[0]
}

function comparePositions(a: CorpusPosition, b: CorpusPosition): number {
  return a.line - b.line || a.column - b.column
}

function samePosition(a: CorpusOffense, b: CorpusOffense): boolean {
  return comparePositions(a.start, b.start) === 0 && comparePositions(a.end, b.end) === 0
}

function sameText(a: CorpusOffense, b: CorpusOffense): boolean {
  return a.message === b.message && a.severity === b.severity
}

function overlaps(a: CorpusOffense, b: CorpusOffense): boolean {
  return comparePositions(a.start, b.end) < 0 && comparePositions(b.start, a.end) < 0
}

/**
 * Pairs the offenses of both runs, from the strictest match to the loosest.
 * What is left over afterwards was either gained or lost.
 */
function compare(before: CorpusOffense[], after: CorpusOffense[]): Comparison {
  const remaining = new Map<string, CorpusOffense[]>()

  for (const offense of before) {
    remaining.set(offense.file, [...(remaining.get(offense.file) ?? []), offense])
  }

  let gained = after

  const pair = (matches: (a: CorpusOffense, b: CorpusOffense) => boolean): OffensePair[] => {
    const pairs: OffensePair[] = []

    gained = gained.filter(offense => {
      const candidates = remaining.get(offense.file) ?? []
      const index = candidates.findIndex(candidate => matches(candidate, offense))

      if (index === -1) return true

      pairs.push({ before: candidates.splice(index, 1)[0], after: offense })

      return false
    })

    return pairs
  }

  pair((a, b) => samePosition(a, b) && sameText(a, b))

  const reworded = pair(samePosition)
  const moved = pair((a, b) => sameText(a, b) && overlaps(a, b))

  return { gained, lost: [...remaining.values()].flat(), reworded, moved }
}

/** Takes one entry per app in turn, so that a single app can't fill the whole sample. */
function sample(entries: Entry[]): Entry[] {
  const byApp = new Map<string, Entry[]>()

  for (const entry of entries) {
    const app = appOf(entry.offense)

    byApp.set(app, [...(byApp.get(app) ?? []), entry])
  }

  const sampled: Entry[] = []
  const groups = [...byApp.values()]

  for (let index = 0; sampled.length < Math.min(SAMPLE_SIZE, entries.length); index++) {
    for (const group of groups) {
      if (group[index] && sampled.length < SAMPLE_SIZE) sampled.push(group[index])
    }
  }

  return sampled.sort((a, b) => a.offense.file.localeCompare(b.offense.file) || comparePositions(a.offense.start, b.offense.start))
}

/** Templates contain characters that Markdown would interpret, even inside of `<code>`. */
function escapeText(text: string): string {
  return text.replace(/[&<>|\\`*_[\]~@#]/g, character => `&#${character.charCodeAt(0)};`)
}

function sourceLine(corpus: string, offense: CorpusOffense): string {
  const path = join(corpus, offense.file)
  const line = existsSync(path) ? readFileSync(path, "utf8").split("\n")[offense.start.line - 1] ?? "" : ""
  const start = line.length > MAX_SOURCE_LENGTH ? Math.max(0, offense.start.column - 20) : 0
  const excerpt = line.slice(start, start + MAX_SOURCE_LENGTH).trim()

  return `${start > 0 ? "…" : ""}${excerpt}${start + MAX_SOURCE_LENGTH < line.length ? "…" : ""}`
}

/** Messages quote code from the template, so only their backticks are kept as formatting. */
function describe({ severity, message }: CorpusOffense): string {
  const text = message.replace(/\s+/g, " ").trim().split(/`([^`]+)`/)
    .map((part, index) => index % 2 === 1 ? `<code>${escapeText(part)}</code>` : escapeText(part))
    .join("")

  return `**${severity}** ${text}`
}

function offenseList(title: string, entries: Entry[], corpus: string, commit: string): string[] {
  if (entries.length === 0) return []

  const byLine = new Map(entries.map(entry => [[entry.offense.file, entry.offense.start.line, entry.heading, entry.note].join("\0"), entry]))
  const sampled = sample([...byLine.values()])
  const byHeading = new Map<string, Entry[]>()

  for (const entry of sampled) {
    byHeading.set(entry.heading, [...(byHeading.get(entry.heading) ?? []), entry])
  }

  const lines = [`<details><summary>${title}</summary>`, ""]

  for (const [heading, group] of byHeading) {
    lines.push(heading, "")

    for (const { offense, note } of group) {
      const path = offense.file.split("/").map(encodeURIComponent).join("/")
      const url = `https://github.com/marcoroth/herb-corpus/blob/${commit}/erb/${path}?plain=1#L${offense.start.line}`

      lines.push(`- [${escapeText(offense.file)}:${offense.start.line}](${url})${note ? ` (${note})` : ""}<br><code>${escapeText(sourceLine(corpus, offense))}</code>`)
    }

    lines.push("")
  }

  if (sampled.length < byLine.size) {
    lines.push(`_Showing ${sampled.length} of ${number.format(byLine.size)} lines, spread over as many apps as possible._`, "")
  }

  return [...lines, "</details>", ""]
}

function describeChange({ gained, lost, reworded, moved }: Comparison): string {
  const changes: string[] = []

  if (gained.length + lost.length > 0) changes.push(`+${number.format(gained.length)} / -${number.format(lost.length)}`)
  if (reworded.length > 0) changes.push(`${number.format(reworded.length)} reworded`)
  if (moved.length > 0) changes.push(`${number.format(moved.length)} moved`)

  return changes.join(", ") || "no change"
}

function formatRange({ start, end }: CorpusOffense): string {
  return `${start.line}:${start.column}-${end.line}:${end.column}`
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
      head: { type: "string" },
      out: { type: "string" },
    },
  })

  const branch = readRun(values.branch)
  const base = readRun(values.base)

  if (!values.rules || !values.corpus || !values.out || !branch) {
    console.error("usage: report.ts --rules <file> --branch <run> --corpus <directory> --out <file> [--base <run>] [--commit <corpus sha>] [--head <pull request sha>]")
    process.exit(1)
  }

  const rules = JSON.parse(readFileSync(values.rules, "utf8")) as ChangedRules

  if (rules.changed.length > 0 && !base) {
    console.error("The pull request changes existing rules, so --base is required")
    process.exit(1)
  }

  const failures = [...(base?.failures ?? []).map(failure => ({ ...failure, run: "base" })), ...branch.failures.map(failure => ({ ...failure, run: "branch" }))]
  const failedApps = new Set(failures.map(failure => failure.app))
  const measured = (run: CorpusRun | undefined) => (run?.offenses ?? []).filter(offense => !failedApps.has(appOf(offense)))
  const branchOffenses = measured(branch)
  const baseOffenses = measured(base)
  const templateCount = Object.entries(branch.templates).reduce((sum, [app, count]) => failedApps.has(app) ? sum : sum + count, 0)

  const uneven = Object.entries(base?.templates ?? {})
    .map(([app, before]) => ({ app, before, after: branch.templates[app] ?? 0 }))
    .filter(({ app, before, after }) => !failedApps.has(app) && before !== after)

  const summary: string[] = []
  const listsByRule = new Map<string, string[]>()

  for (const rule of [...rules.added, ...rules.changed]) {
    const isNew = rules.added.includes(rule)
    const after = branchOffenses.filter(offense => offense.rule === rule)
    const before = baseOffenses.filter(offense => offense.rule === rule)
    const comparison = compare(before, after)
    const { gained, lost, reworded, moved } = comparison
    const templates = new Set(after.map(offense => offense.file)).size
    const apps = new Set(after.map(appOf)).size
    const change = isNew ? "new rule" : describeChange(comparison)
    const list = (title: string, entries: Entry[]) => offenseList(`<code>${rule}</code>: ${title}`, entries, values.corpus!, values.commit)
    const withMessage = (offense: CorpusOffense): Entry => ({ offense, heading: describe(offense) })

    summary.push(`| \`${rule}\` | ${isNew ? "–" : number.format(before.length)} | ${number.format(after.length)} | ${change} | ${number.format(templates)} | ${number.format(apps)} |`)

    listsByRule.set(rule, [
      ...list(plural(gained.length, isNew ? "offense" : "new offense"), gained.map(withMessage)),
      ...list(`${plural(lost.length, "offense")} no longer reported`, lost.map(withMessage)),
      ...list(`${plural(reworded.length, "offense")} reworded`, reworded.map(({ before, after }) => ({
        offense: after,
        heading: `Before: ${describe(before)}<br>After: ${describe(after)}`,
      }))),
      ...list(`${plural(moved.length, "offense")} moved`, moved.map(({ before, after }) => ({
        ...withMessage(after),
        note: `${formatRange(before)} → ${formatRange(after)}`,
      }))),
    ])
  }

  const render = (details: string[], omitted: string[]): string => {
    const report = [
      MARKER,
      "### Corpus: Linter offenses",
      "",
      "| Rule | Before | After | Change | Templates | Apps |",
      "| --- | ---: | ---: | ---: | ---: | ---: |",
      ...summary,
      "",
      `Only the rules this pull request adds or changes were run, over ${plural(templateCount, "template")} from ${plural(branch.apps - failedApps.size, "app")} in [\`herb-corpus\`](https://github.com/marcoroth/herb-corpus).${values.head ? ` Measured at ${values.head}.` : ""}`,
      "",
      ...details,
    ]

    if (omitted.length > 0) {
      report.push(`The offenses of ${omitted.map(rule => `\`${rule}\``).join(", ")} don't fit into this comment. The \`corpus-linter-runs\` artifact lists all of them.`, "")
    }

    if (failures.length > 0) {
      report.push("> [!WARNING]", `> The linter failed on ${plural(failedApps.size, "app")}, so the offenses in ${failedApps.size === 1 ? "it" : "them"} are not part of this report:`)
      report.push(...failures.slice(0, MAX_WARNINGS).map(({ app, run, error }) => `> - \`${app}\` (${run}): <code>${escapeText(error.slice(0, MAX_ERROR_LENGTH))}</code>`))

      if (failures.length > MAX_WARNINGS) report.push(`> - and ${number.format(failures.length - MAX_WARNINGS)} more`)

      report.push("")
    }

    if (uneven.length > 0) {
      report.push("> [!WARNING]", `> Both linters checked a different number of templates in ${plural(uneven.length, "app")}, so some changes may not come from the rules:`)
      report.push(...uneven.slice(0, MAX_WARNINGS).map(({ app, before, after }) => `> - \`${app}\`: ${number.format(before)} before, ${number.format(after)} after`))

      if (uneven.length > MAX_WARNINGS) report.push(`> - and ${number.format(uneven.length - MAX_WARNINGS)} more`)

      report.push("")
    }

    return report.join("\n")
  }

  const reserved = render([], [...listsByRule.keys()]).length
  const details: string[] = []
  const omitted: string[] = []

  for (const [rule, lists] of listsByRule) {
    if (reserved + [...details, ...lists, ""].join("\n").length > MAX_REPORT_LENGTH) {
      omitted.push(rule)
    } else {
      details.push(...lists)
    }
  }

  const report = render(details, omitted)

  writeFileSync(values.out, report)
  console.log(report)
}

main()
