#!/usr/bin/env -S npx tsx

import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { rolldown } from "rolldown"

import type { ChangedRules } from "./types.js"

const RULE_NAME = /static ruleName = "([a-z0-9-]+)"/

function ruleFiles(linterPath: string): Map<string, string> {
  const directory = join(linterPath, "src/rules")
  const files = new Map<string, string>()

  for (const entry of readdirSync(directory).sort()) {
    if (!entry.endsWith(".ts")) continue

    const path = join(directory, entry)
    const ruleName = readFileSync(path, "utf8").match(RULE_NAME)?.[1]

    if (ruleName) files.set(ruleName, path)
  }

  return files
}

/**
 * Bundles a single rule together with the helpers it uses. Tree shaking drops
 * everything else, so the output only differs when the code of that rule does.
 */
async function bundleRule(path: string): Promise<string> {
  const bundle = await rolldown({
    input: path,
    external: id => !id.startsWith(".") && !id.startsWith("/"),
    logLevel: "silent",
  })

  const { output } = await bundle.generate({ format: "esm", minify: true })
  await bundle.close()

  return output[0].code
}

async function main() {
  const { values } = parseArgs({
    options: {
      base: { type: "string" },
      branch: { type: "string" },
      out: { type: "string" },
    },
  })

  if (!values.base || !values.branch || !existsSync(values.base) || !existsSync(values.branch)) {
    console.error("usage: changed-rules.ts --base <linter package> --branch <linter package> [--out <file>]")
    process.exit(1)
  }

  const baseRules = ruleFiles(resolve(values.base))
  const branchRules = ruleFiles(resolve(values.branch))
  const result: ChangedRules = { added: [], changed: [], removed: [] }

  for (const [ruleName, branchFile] of branchRules) {
    const baseFile = baseRules.get(ruleName)

    if (!baseFile) {
      result.added.push(ruleName)
    } else if (await bundleRule(baseFile) !== await bundleRule(branchFile)) {
      result.changed.push(ruleName)
    }
  }

  result.removed = [...baseRules.keys()].filter(ruleName => !branchRules.has(ruleName))

  const json = JSON.stringify(result, null, 2)

  if (values.out) writeFileSync(values.out, `${json}\n`)

  console.log(json)
}

main()
