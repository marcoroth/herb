import { workerData, parentPort } from "node:worker_threads"

import { readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"

import { Herb } from "@herb-tools/node-wasm"
import { Config } from "@herb-tools/config"

import { Linter } from "../linter.js"
import { rules } from "../rules.js"
import { loadCustomRules, customRuleDirectories, exitOnDeprecatedCustomRule } from "../loader.js"
import { fixabilityFor } from "../fixability.js"
import { partialIndexFrom, refreshPartialAfterFix } from "@herb-tools/analysis/node"
import { renderGraphFrom } from "@herb-tools/analysis/node"

import { compareBackendOffenses } from "../backend-comparison.js"

import type { BackendMismatch } from "../backend-comparison.js"
import type { SerializedDiagnostic } from "@herb-tools/core"
import type { Fixability } from "../fixability.js"
import type { LintOffense } from "../types.js"
import type { AncestorChain, SerializedRenderGraph, SerializedPartialIndex } from "@herb-tools/analysis"

export interface WorkerInput {
  files: string[]
  projectPath: string
  configPath?: string
  fix: boolean
  fixUnsafe: boolean
  ignoreDisableComments: boolean
  crossFile?: boolean
  loadCustomRules: boolean
  backendMode?: "javascript" | "rust"
  only?: string[]
  allRules: boolean
  compareBackends: boolean
  partials?: SerializedPartialIndex
  partialCallers?: SerializedRenderGraph
}

export interface WorkerOffense {
  filename: string
  offense: SerializedDiagnostic
  renderedFrom?: AncestorChain
  autocorrectable: boolean
  unsafeAutocorrectable: boolean
}

export interface WorkerResult {
  totalErrors: number
  totalWarnings: number
  totalInfo: number
  totalHints: number
  totalIgnored: number
  totalWouldBeIgnored: number
  totalCounterSuppressed: number
  filesWithOffenses: number
  filesFixed: number
  ruleCount: number
  offenses: WorkerOffense[]
  ruleOffenses: [string, { count: number, files: string[] }][]
  fixMessages: string[]
  backendMismatches?: BackendMismatch[]
  error?: string
}

async function run() {
  const data = workerData as WorkerInput

  await Herb.load()

  const config = await Config.load(data.configPath || data.projectPath, {
    exitOnError: false,
    createIfMissing: false,
    silent: true
  })

  let customRules = undefined

  if (data.loadCustomRules) {
    try {
      const result = await loadCustomRules({ baseDir: customRuleDirectories(data.projectPath, data.configPath), silent: true })
      customRules = result.rules
    } catch (error) {
      exitOnDeprecatedCustomRule(error)
    }
  }

  const buildLinter = () => Linter.from(Herb, config, customRules, { only: data.only, all: data.allRules })

  const linter = buildLinter()

  if (data.backendMode) {
    linter.backendMode = data.backendMode
  }

  const shouldCompare = data.compareBackends && Herb.supportsLint
  const backendMismatches: BackendMismatch[] = []
  let rustLinter: Linter | undefined

  if (shouldCompare) {
    rustLinter = buildLinter()
    rustLinter.backendMode = "rust"
  }

  const partials = partialIndexFrom(data.partials)
  const partialCallers = renderGraphFrom(data.partialCallers)

  let totalErrors = 0
  let totalWarnings = 0
  let totalInfo = 0
  let totalHints = 0
  let totalIgnored = 0
  let totalWouldBeIgnored = 0
  let totalCounterSuppressed = 0
  let filesWithOffenses = 0
  let filesFixed = 0

  const ruleCount = linter.getRuleCount()
  const allOffenses: WorkerOffense[] = []
  const ruleOffenses = new Map<string, { count: number, files: Set<string> }>()
  const fixMessages: string[] = []

  const fixabilityOf = (offense: LintOffense): Fixability => {
    const ruleClass = linter.rules.find(
      (rule) => rule.ruleName === offense.rule
    )

    return fixabilityFor(offense, ruleClass)
  }

  for (const filename of data.files) {
    const filePath = data.projectPath ? resolve(data.projectPath, filename) : resolve(filename)
    let content = readFileSync(filePath, "utf-8")
    const originalContent = content

    const lintContext = {
      fileName: filename,
      ignoreDisableComments: data.ignoreDisableComments,
      crossFile: data.crossFile,
      partials,
      partialCallers,
      projectPath: data.projectPath
    }
    const lintResult = linter.lint(content, lintContext)

    if (data.fix && lintResult.offenses.length > 0) {
      const autofixResult = linter.autofix(content, lintContext, lintResult.offenses, { includeUnsafe: data.fixUnsafe })

      if (autofixResult.fixed.length > 0) {
        writeFileSync(filePath, autofixResult.source, "utf-8")
        refreshPartialAfterFix(Herb, partials, filename, content, autofixResult.source)
        filesFixed++
        fixMessages.push(`${filename}\t${autofixResult.fixed.length}`)
      }

      for (const offense of autofixResult.unfixed) {
        allOffenses.push({
          filename,
          offense,
          renderedFrom: offense.renderedFrom,
          ...fixabilityOf(offense)
        })

        const ruleData = ruleOffenses.get(offense.rule) || { count: 0, files: new Set() }
        ruleData.count++
        ruleData.files.add(filename)
        ruleOffenses.set(offense.rule, ruleData)
      }

      if (autofixResult.unfixed.length > 0) {
        totalErrors += autofixResult.unfixed.filter(o => o.severity === "error").length
        totalWarnings += autofixResult.unfixed.filter(o => o.severity === "warning").length
        totalInfo += autofixResult.unfixed.filter(o => o.severity === "info").length
        totalHints += autofixResult.unfixed.filter(o => o.severity === "hint").length
        filesWithOffenses++
      }
    } else if (lintResult.offenses.length > 0) {
      for (const offense of lintResult.offenses) {
        allOffenses.push({
          filename,
          offense,
          renderedFrom: offense.renderedFrom,
          ...fixabilityOf(offense)
        })

        const ruleData = ruleOffenses.get(offense.rule) || { count: 0, files: new Set() }
        ruleData.count++
        ruleData.files.add(filename)
        ruleOffenses.set(offense.rule, ruleData)
      }

      totalErrors += lintResult.errors
      totalWarnings += lintResult.warnings
      totalInfo += lintResult.offenses.filter(o => o.severity === "info").length
      totalHints += lintResult.offenses.filter(o => o.severity === "hint").length
      filesWithOffenses++
    }

    totalIgnored += lintResult.ignored

    if (lintResult.counterSuppressed) {
      totalCounterSuppressed += lintResult.counterSuppressed
    }

    if (lintResult.wouldBeIgnored) {
      totalWouldBeIgnored += lintResult.wouldBeIgnored
    }

    if (rustLinter) {
      parentPort!.postMessage({ progress: 1 })

      const rustResult = rustLinter.lint(originalContent, {
        fileName: filename,
        ignoreDisableComments: data.ignoreDisableComments,
        partials,
        partialCallers,
        projectPath: data.projectPath
      })

      const mismatch = compareBackendOffenses(filename, lintResult.offenses, rustResult.offenses)

      if (mismatch) {
        backendMismatches.push(mismatch)
      }
    }
  }

  const serializedRuleOffenses: [string, { count: number, files: string[] }][] =
    Array.from(ruleOffenses.entries()).map(
      ([rule, data]) => [rule, { count: data.count, files: Array.from(data.files) }]
    )

  const result: WorkerResult = {
    totalErrors,
    totalWarnings,
    totalInfo,
    totalHints,
    totalIgnored,
    totalWouldBeIgnored,
    totalCounterSuppressed,
    filesWithOffenses,
    filesFixed,
    ruleCount,
    offenses: allOffenses,
    ruleOffenses: serializedRuleOffenses,
    fixMessages,
    backendMismatches: shouldCompare ? backendMismatches : undefined
  }

  parentPort!.postMessage(result)
}

run().catch(error => {
  const errorResult: WorkerResult = {
    totalErrors: 0,
    totalWarnings: 0,
    totalInfo: 0,
    totalHints: 0,
    totalIgnored: 0,
    totalWouldBeIgnored: 0,
    totalCounterSuppressed: 0,
    filesWithOffenses: 0,
    filesFixed: 0,
    ruleCount: 0,
    offenses: [],
    ruleOffenses: [],
    fixMessages: [],
    error: error instanceof Error ? error.message : String(error)
  }

  parentPort!.postMessage(errorResult)
})
