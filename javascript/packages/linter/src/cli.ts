import { glob } from "tinyglobby"
import { Herb } from "@herb-tools/node-wasm"
import { Config, addHerbExtensionRecommendation, getExtensionsJsonRelativePath } from "@herb-tools/config"

import { existsSync, statSync } from "fs"
import { dirname, resolve, relative } from "path"
import { setFlagsFromString } from "node:v8"
import { colorize } from "@herb-tools/highlighter"
import { DIAGNOSTIC_SEVERITIES, meetsSeverityThreshold } from "@herb-tools/core"

import { Linter } from "./linter.js"
import { rules } from "./rules.js"
import { loadCustomRules as loadCustomRulesFromDisk, customRuleDirectories, exitOnDeprecatedCustomRule } from "./loader.js"
import { ArgumentParser } from "./cli/argument-parser.js"
import { isStructuredFormat } from "./cli/output-format.js"
import { configuredRuleName } from "./renamed-rules.js"
import { replacementForRetiredRule } from "./retired-rules.js"
import { FileProcessor } from "./cli/file-processor.js"
import { OutputManager } from "./cli/output-manager.js"
import { version } from "../package.json"

import type { DiagnosticSeverity } from "@herb-tools/core"
import type { ProcessingContext } from "./cli/file-processor.js"
import type { FormatOption, OutputTarget } from "./cli/output-format.js"
import type { RuleFilterFlag } from "./cli/summary-reporter.js"
import type { RuleClass } from "./types.js"

export * from "./cli/index.js"

const NOT_FAILING_TIP_THRESHOLD = 10
const EVERYTHING_SKIPPED_MESSAGE = "No files were linted because every matching file was skipped."
const WASM_SIGILL_WORKAROUND_FLAG = "--no-wasm-generic-wrapper"

export class CLI {
  protected argumentParser = new ArgumentParser()
  protected fileProcessor = new FileProcessor()
  protected outputManager = new OutputManager()
  protected projectPath: string = process.cwd()
  protected outputs?: OutputTarget[]

  getProjectPath(): string {
    return this.projectPath
  }

  protected exitWithError(message: string, formatOption: FormatOption, exitCode: number = 1): never {
    this.outputManager.outputError(message, {
      formatOption,
      outputs: this.outputs,
      theme: 'auto',
      wrapLines: false,
      truncateLines: false,
      showTiming: false,
      useGitHubActions: false,
      startTime: 0,
      startDate: new Date()
    })
    process.exit(exitCode || process.exitCode)
  }

  protected exitWithInfo(message: string, formatOption: FormatOption, exitCode: number = 0, timingData?: { startTime: number, startDate: Date, showTiming: boolean }): never {
    const outputOptions = {
      formatOption,
      outputs: this.outputs,
      theme: 'auto' as const,
      wrapLines: false,
      truncateLines: false,
      showTiming: timingData?.showTiming ?? false,
      useGitHubActions: false,
      startTime: timingData?.startTime ?? Date.now(),
      startDate: timingData?.startDate ?? new Date()
    }

    this.outputManager.outputInfo(message, outputOptions)
    process.exit(exitCode || process.exitCode)
  }

  protected determineProjectPath(patterns: string[]): void {
    const pattern = patterns[0]
    if (pattern) {
      const resolvedPattern = resolve(pattern)

      if (existsSync(resolvedPattern)) {
        this.projectPath = Config.findProjectRootSync(resolvedPattern)
      }
    }
  }

  protected adjustPattern(pattern: string | undefined, configGlobPatterns: string[]): string {
    if (!pattern) {
      return configGlobPatterns.length === 1 ? configGlobPatterns[0] : `{${configGlobPatterns.join(',')}}`
    }

    const resolvedPattern = resolve(pattern)

    if (existsSync(resolvedPattern)) {
      const stats = statSync(resolvedPattern)

      if (stats.isDirectory()) {
        const relativeDir = relative(this.projectPath, resolvedPattern)

        if (relativeDir) {
          const scopedPatterns = configGlobPatterns.map(pattern => `${relativeDir}/${pattern}`)

          return scopedPatterns.length === 1 ? scopedPatterns[0] : `{${scopedPatterns.join(',')}}`
        }

        return configGlobPatterns.length === 1 ? configGlobPatterns[0] : `{${configGlobPatterns.join(',')}}`
      } else if (stats.isFile()) {
        return relative(this.projectPath, resolvedPattern)
      }
    }

    return pattern
  }

  protected async resolvePatternToFiles(pattern: string, config: Config, force: boolean): Promise<{ files: string[], explicitFile: string | undefined }> {
    const resolvedPattern = resolve(pattern)
    const isExplicitFile = existsSync(resolvedPattern) && statSync(resolvedPattern).isFile()
    let explicitFile: string | undefined

    if (isExplicitFile) {
      explicitFile = pattern
    }

    const filesConfig = config.getFilesConfigForTool('linter')
    const configGlobPatterns = filesConfig.include && filesConfig.include.length > 0
      ? filesConfig.include
      : ['**/*.html.erb']

    const adjustedPattern = this.adjustPattern(pattern, configGlobPatterns)

    let files = await glob(adjustedPattern, {
      cwd: this.projectPath,
      ignore: filesConfig.exclude || []
    })

    files.sort()

    if (explicitFile && files.length === 0 && force) {
      console.error(`⚠️  Forcing linter on excluded file: ${explicitFile}`)
      console.error()
      files = [adjustedPattern]
    }

    return { files, explicitFile }
  }

  /**
   * Leave out files that don't match the configured patterns, and fail when a glob selected nothing else.
   * Git hooks pass the paths of staged files, which may all be unrelated, so explicit paths alone don't fail.
   */
  protected rejectUnsupportedFiles(files: string[], config: Config, force: boolean, formatOption: FormatOption, selectedByPattern: boolean): string[] {
    if (force) {
      return files
    }

    const supported = files.filter(file => config.isPathIncludedForTool(file, 'linter'))
    const unsupported = files.filter(file => !config.isPathIncludedForTool(file, 'linter'))

    if (unsupported.length > 0 && !isStructuredFormat(formatOption)) {
      console.error(`⚠️  Skipped ${unsupported.length} ${unsupported.length === 1 ? 'file' : 'files'} that ${unsupported.length === 1 ? "doesn't" : "don't"} match the configured file patterns:`)

      for (const file of unsupported) {
        console.error(`  ${colorize(relative(process.cwd(), resolve(file)), "cyan")}`)
      }

      const plainTemplatePattern = config.plainTemplatePatternFor(unsupported.map(file => resolve(this.projectPath, file)))

      if (plainTemplatePattern) {
        console.error(`   If your plain .erb files contain HTML, add '${plainTemplatePattern}' to linter.include in .herb.yml.`)
      }

      console.error(`   Use --force to lint ${unsupported.length === 1 ? 'it' : 'them'} anyway.\n`)
    }

    if (unsupported.length > 0 && supported.length === 0 && selectedByPattern) {
      this.exitWithError(`✗ ${EVERYTHING_SKIPPED_MESSAGE}`, formatOption)
    }

    return supported
  }

  protected async resolveFiles(patterns: string[], config: Config, force: boolean, formatOption: FormatOption): Promise<{ files: string[], explicitFiles: string[] }> {
    if (patterns.length === 0) {
      return { files: await config.findFilesForTool('linter', this.projectPath), explicitFiles: [] }
    }

    const allFiles: string[] = []
    const explicitFiles: string[] = []
    const excludedFiles: string[] = []

    for (const pattern of patterns) {
      const { files: patternFiles, explicitFile } = await this.resolvePatternToFiles(pattern, config, force)

      if (explicitFile) {
        explicitFiles.push(explicitFile)
      }

      if (explicitFile && patternFiles.length === 0) {
        excludedFiles.push(explicitFile)
      } else if (patternFiles.length === 0) {
        this.exitWithError(`✗ No files found matching pattern: ${pattern}`, formatOption)
      }

      allFiles.push(...patternFiles)
    }

    if (excludedFiles.length > 0) {
      const message = excludedFiles.map(file => `⚠️  File ${file} is excluded by configuration patterns. Use --force to lint it anyway.`).join("\n")

      if (allFiles.length === 0) {
        this.exitWithInfo(message, formatOption)
      }

      if (!isStructuredFormat(formatOption)) {
        console.error(message)
      }
    }

    const files = this.rejectUnsupportedFiles([...new Set(allFiles)], config, force, formatOption, explicitFiles.length < patterns.length)

    return { files, explicitFiles }
  }

  protected async beforeProcess(): Promise<void> {
    // Hook for subclasses to add custom output before processing
  }

  protected additionalRuleNames(): string[] {
    return []
  }

  protected async rejectUnknownRules(ruleNames: string[], flag: string, context: ProcessingContext, formatOption: FormatOption, details?: () => Promise<string>): Promise<void> {
    const unknownRules = await this.fileProcessor.findUnknownRules(ruleNames, context, formatOption, this.additionalRuleNames())

    if (unknownRules.length === 0) return

    const messages = unknownRules.map(({ name, suggestion, replacement }) => {
      if (replacement) return `✗ Rule ${colorize(name, "cyan")} passed to ${flag} was retired in favor of ${colorize(replacement, "cyan")}.`

      const suggestionText = suggestion ? ` Did you mean ${colorize(suggestion, "cyan")}?` : ""

      return `✗ Unknown rule ${colorize(name, "cyan")} passed to ${flag}.${suggestionText}`
    })

    if (details) {
      messages.push(await details())
    }

    this.exitWithError(messages.filter(Boolean).join("\n"), formatOption)
  }

  /**
   * Returns the given rule names with former names of renamed rules replaced by their current names
   */
  private async replaceFormerRuleNames(ruleNames: string[], flag: string, context: ProcessingContext, formatOption: FormatOption): Promise<string[]> {
    const currentNames = await this.fileProcessor.currentRuleNames(context, formatOption)

    if (!isStructuredFormat(formatOption)) {
      for (const ruleName of ruleNames) {
        const currentName = currentNames.get(ruleName)
        if (!currentName) continue

        console.error(`⚠️  Rule ${colorize(ruleName, "cyan")} passed to ${flag} was renamed to ${colorize(currentName, "cyan")}.`)
      }
    }

    return [...new Set(ruleNames.map(ruleName => currentNames.get(ruleName) ?? ruleName))]
  }

  private async warnAboutOutdatedRuleNames(config: Config, context: ProcessingContext, formatOption: FormatOption): Promise<void> {
    if (isStructuredFormat(formatOption)) return

    const configuredRules = Object.keys(config.linter?.rules ?? {})
    if (configuredRules.length === 0) return

    const currentNames = await this.fileProcessor.currentRuleNames(context, formatOption)

    for (const ruleName of configuredRules) {
      const currentName = currentNames.get(ruleName)
      if (!currentName) continue

      const consequence = configuredRules.includes(currentName) ? " Its configuration is ignored, because the new name is configured too." : ""

      console.error(`⚠️  Rule ${colorize(ruleName, "cyan")} in ${colorize(".herb.yml", "cyan")} was renamed to ${colorize(currentName, "cyan")}.${consequence}`)
    }

    const retiredRules = configuredRules.filter(replacementForRetiredRule)
    const unknownRules = await this.fileProcessor.findUnknownRules(retiredRules, context, formatOption, this.additionalRuleNames())

    for (const { name, replacement } of unknownRules) {
      console.error(`⚠️  Rule ${colorize(name, "cyan")} in ${colorize(".herb.yml", "cyan")} was retired in favor of ${colorize(replacement!, "cyan")}.`)
    }
  }

  private async setRulesEnabled(action: "enable" | "disable", requestedRules: string[], configFile: string | undefined, loadCustomRules: boolean, formatOption: FormatOption): Promise<never> {
    const enabling = action === "enable"
    const explicitConfigPath = configFile?.endsWith(Config.configPath) ? resolve(configFile) : undefined

    const config = explicitConfigPath && !existsSync(explicitConfigPath)
      ? Config.fromObject({}, { projectPath: dirname(explicitConfigPath), version })
      : await Config.load(configFile || this.projectPath, { version, exitOnError: true, createIfMissing: false, quiet: true })

    const targetPath = explicitConfigPath ?? config.path

    const context: ProcessingContext = { projectPath: this.projectPath, configPath: targetPath, loadCustomRules }

    const ruleNames = await this.replaceFormerRuleNames(requestedRules, `--${action}`, context, formatOption)

    await this.rejectUnknownRules(ruleNames, `--${action}`, context, formatOption, enabling ? async () => {
      const disabledRules = await this.fileProcessor.findDisabledRules(config, context, formatOption, this.additionalRuleNames())

      if (disabledRules.length === 0) return ""

      return `\nDisabled rules you can enable:\n\n${disabledRules.map(ruleName => `  ${colorize(ruleName, "cyan")}`).join("\n")}\n`
    } : undefined)

    const configPath = relative(process.cwd(), targetPath)

    const currentNames = await this.fileProcessor.currentRuleNames(context, formatOption)
    const configuredNames = ruleNames.map(ruleName => configuredRuleName(ruleName, config.linter?.rules ?? {}, currentNames))

    const mutation = enabling ? Config.enableRules(targetPath, configuredNames, version) : Config.disableRules(targetPath, configuredNames, version)
    const result = await mutation.catch((error: Error) => {
      console.error(`\n✗ Could not update ${configPath}: ${error.message}\n`)
      process.exit(1)
    })

    const { aliasedTargets, created } = result
    const toCurrentName = (ruleName: string) => currentNames.get(ruleName) ?? ruleName
    const changed = ("enabled" in result ? result.enabled : result.disabled).map(toCurrentName)
    const unchanged = ("alreadyEnabled" in result ? result.alreadyEnabled : result.alreadyDisabled).map(toCurrentName)
    const verb = enabling ? "Enabled" : "Disabled"

    if (created) {
      console.log(`\n${colorize("✓", "brightGreen")} Created ${colorize(configPath, "cyan")}`)
    }

    if (changed.length > 0) {
      console.log(`\n${colorize("✓", "brightGreen")} ${verb} ${colorize(String(changed.length), "bold")} ${changed.length === 1 ? "rule" : "rules"} in ${colorize(configPath, "cyan")}:\n`)

      for (const ruleName of changed) {
        console.log(`  ${colorize("✓", "brightGreen")} ${colorize(ruleName, "white")}`)
      }
    }

    if (unchanged.length > 0) {
      console.log(`\n${colorize("✓", "brightGreen")} Already ${verb.toLowerCase()} in ${colorize(configPath, "cyan")}:\n`)

      for (const ruleName of unchanged) {
        console.log(`  ${colorize("-", "gray")} ${colorize(ruleName, "white")}`)
      }
    }

    if (aliasedTargets.length > 0) {
      console.log(`\n${colorize("!", "yellow")} These values are aliased elsewhere in ${colorize(configPath, "cyan")}, so the keys using them changed too:\n`)

      for (const target of aliasedTargets) {
        console.log(`  ${colorize("!", "yellow")} ${colorize(target, "white")}`)
      }
    }

    if (!enabling && changed.includes("parser-no-errors")) {
      console.log(`\n${colorize("!", "yellow")} Files with syntax errors are no longer reported. Most other rules skip these files.`)
    }

    if (enabling && changed.length > 0) {
      console.log(`\n  Run ${colorize(`herb-lint --only ${changed.join(",")}`, "cyan")} to see what ${changed.length === 1 ? "it reports" : "they report"}.`)
    }

    console.log("")
    process.exit(0)
  }

  protected async afterProcess(_results: any, _outputOptions: any): Promise<void> {
    // Hook for subclasses to add custom output after processing
  }

  /**
   * Returns the severity `--only` or `--all-rules` should lower the log level to, together with the flag
   * that asked for it, or `undefined` when the log level stays as configured.
   */
  protected loweredLogLevel(counts: Record<DiagnosticSeverity, number>, effectiveLogLevel: DiagnosticSeverity, options: { only?: string[], allRules?: boolean, logLevelFlag?: DiagnosticSeverity }): { severity: DiagnosticSeverity, flag: RuleFilterFlag } | undefined {
    const { only, allRules, logLevelFlag } = options
    const flag: RuleFilterFlag | undefined = (only && only.length > 0) ? "--only" : (allRules ? "--all-rules" : undefined)

    if (!flag) return undefined
    if (logLevelFlag !== undefined) return undefined

    const lowestSeverity = DIAGNOSTIC_SEVERITIES.filter(severity => counts[severity] > 0).pop()

    if (!lowestSeverity) return undefined
    if (meetsSeverityThreshold(lowestSeverity, effectiveLogLevel)) return undefined

    return { severity: lowestSeverity, flag }
  }

  async run() {
    setFlagsFromString(WASM_SIGILL_WORKAROUND_FLAG)

    await Herb.load()

    const startTime = Date.now()
    const startDate = new Date()

    const { patterns, configFile, formatOption, outputs, showTiming, theme, wrapLines, truncateLines, showFixDiff, useGitHubActions, fix, fixUnsafe, ignoreDisableComments, updateCounters, force, init, upgrade, enable, disable, disableFailing, loadCustomRules, crossFile, failLevel, logLevel, jobs, only: requestedRules, allRules } = this.argumentParser.parse(process.argv)

    this.outputs = outputs
    this.determineProjectPath(patterns)

    if (init) {
      const configPath = configFile || this.projectPath

      if (Config.exists(configPath)) {
        const fullPath = configFile || Config.configPathFromProjectPath(this.projectPath)
        console.error(`\n✗ Configuration file already exists at ${fullPath}`)
        console.error(`  Use --config-file to specify a different location.\n`)
        process.exit(1)
      }

      const createdPath = await Config.createConfigFile(configPath, version).catch((error: Error) => {
        console.error(`\n✗ Configuration could not be created at ${configFile ? resolve(configFile) : Config.configPathFromProjectPath(this.projectPath)}`)
        console.error(`  ${error.message}\n`)
        process.exit(1)
      })

      const extensionAdded = addHerbExtensionRecommendation(this.projectPath)

      console.log(`\n✓ Configuration initialized at ${createdPath}`)

      if (extensionAdded) {
        console.log(`✓ VSCode extension recommended in ${getExtensionsJsonRelativePath()}`)
      }

      console.log(`  Edit this file to customize linter and formatter settings.\n`)
      process.exit(0)
    }

    if (upgrade) {
      const configPath = configFile || this.projectPath

      if (!Config.exists(configPath)) {
        console.error(`\n✗ No .herb.yml found. Run ${colorize("herb-lint --init", "cyan")} first.\n`)
        process.exit(1)
      }

      const config = await Config.load(configPath, { version, exitOnError: true, createIfMissing: false, silent: true })
      const configVersion = config.configVersion

      if (configVersion === version) {
        console.log(`\n✓ Your .herb.yml is already at version ${version}. Nothing to upgrade.\n`)
        process.exit(0)
      }

      const { skippedByVersion } = Linter.filterRulesByConfig(rules, config.linter?.rules, configVersion)

      let rulesToDisable: typeof skippedByVersion = []
      let rulesToEnable: typeof skippedByVersion = []
      const ruleOffenseCounts = new Map<string, number>()

      if (skippedByVersion.length > 0) {
        console.log(`\n${colorize("↻", "cyan")} Checking ${colorize(String(skippedByVersion.length), "bold")} new ${skippedByVersion.length === 1 ? "rule" : "rules"} against your codebase...`)

        const skippedRulesConfig: Record<string, { enabled: boolean }> = {}

        for (const rule of skippedByVersion) {
          skippedRulesConfig[rule.ruleName] = { enabled: true }
        }

        const upgradeConfig = Config.fromObject({
          ...config.options,
          linter: {
            ...config.options.linter,
            rules: { ...config.options.linter?.rules, ...skippedRulesConfig }
          }
        }, { projectPath: this.projectPath, configVersion: version })

        const upgradeContext: ProcessingContext = {
          projectPath: this.projectPath,
          config: upgradeConfig,
          crossFile,
          jobs: 1,
        }

        await Herb.load()

        const files = await config.findFilesForTool('linter', this.projectPath)
        const results = await this.fileProcessor.processFiles(files, 'json', upgradeContext)

        for (const { offense } of results.allOffenses) {
          if (offense.severity !== "error" && offense.severity !== "warning") continue

          const ruleName = offense.code || ""
          ruleOffenseCounts.set(ruleName, (ruleOffenseCounts.get(ruleName) || 0) + 1)
        }

        rulesToDisable = skippedByVersion.filter(rule => ruleOffenseCounts.has(rule.ruleName))
        rulesToEnable = skippedByVersion.filter(rule => !ruleOffenseCounts.has(rule.ruleName))

        const rulesMutation: Record<string, { enabled: boolean }> = {}

        for (const rule of rulesToDisable) {
          rulesMutation[rule.ruleName] = { enabled: false }
        }

        if (Object.keys(rulesMutation).length > 0) {
          await Config.mutateConfigFile(config.path, {
            linter: { rules: rulesMutation }
          })
        }
      }

      await Config.updateConfigVersion(config.path, version)

      console.log(`\n${colorize("✓", "brightGreen")} Updated ${colorize(".herb.yml", "cyan")} version from ${colorize(configVersion ?? "unversioned", "cyan")} to ${colorize(version, "cyan")}`)

      if (rulesToEnable.length > 0) {
        console.log(`\n${colorize("✓", "brightGreen")} Enabled ${colorize(String(rulesToEnable.length), "bold")} new ${rulesToEnable.length === 1 ? "rule" : "rules"} (no offenses found):\n`)

        for (const rule of rulesToEnable) {
          console.log(`  ${colorize("✓", "brightGreen")} ${colorize(rule.ruleName, "white")}`)
        }
      }

      if (rulesToDisable.length > 0) {
        const totalOffenses = Array.from(ruleOffenseCounts.values()).reduce((sum, count) => sum + count, 0)

        console.log(`\n${colorize("!", "yellow")} Found ${colorize(String(totalOffenses), "bold")} ${totalOffenses === 1 ? "offense" : "offenses"} across ${colorize(String(rulesToDisable.length), "bold")} new ${rulesToDisable.length === 1 ? "rule" : "rules"}. Disabled to ease the upgrade:\n`)

        for (const rule of rulesToDisable) {
          const offenseCount = ruleOffenseCounts.get(rule.ruleName) || 0
          console.log(`  ${colorize("✗", "red")} ${colorize(rule.ruleName, "white")} ${colorize(`(${offenseCount} ${offenseCount === 1 ? "offense" : "offenses"})`, "gray")}`)
        }

        console.log(`\n  When you're ready, review the disabled ${rulesToDisable.length === 1 ? "rule" : "rules"} in your ${colorize(".herb.yml", "cyan")} and re-enable them after fixing the offenses.`)
      }

      if (skippedByVersion.length === 0) {
        console.log(`\n${colorize("✓", "brightGreen")} No new rules to configure.`)
      }

      console.log("")
      process.exit(0)
    }

    const ruleNames = enable ?? disable

    if (ruleNames) {
      await this.setRulesEnabled(enable ? "enable" : "disable", ruleNames, configFile, loadCustomRules, formatOption)
    }

    if (disableFailing) {
      const configPath = configFile || this.projectPath

      if (!Config.exists(configPath)) {
        console.error(`\n✗ No .herb.yml found. Run ${colorize("herb-lint --init", "cyan")} first.\n`)
        process.exit(1)
      }

      const config = await Config.load(configPath, { version, exitOnError: true, createIfMissing: false, silent: true })

      console.log(`\n${colorize("↻", "cyan")} Linting codebase to find rules with offenses...`)

      await Herb.load()

      const { files } = await this.resolveFiles(patterns, config, force, formatOption)

      const disableFailingContext: ProcessingContext = {
        projectPath: this.projectPath,
        configPath: configFile,
        loadCustomRules,
        crossFile,
        config,
        jobs,
      }

      const results = await this.fileProcessor.processFiles(files, 'json', disableFailingContext)
      const failingRules = new Map<string, number>()
      const PROTECTED_RULES = new Set(["parser-no-errors"])

      for (const { offense } of results.allOffenses) {
        if (PROTECTED_RULES.has(offense.code || "")) continue
        if (offense.severity !== "error" && offense.severity !== "warning") continue

        failingRules.set(offense.code || "", (failingRules.get(offense.code || "") || 0) + 1)
      }

      if (failingRules.size === 0) {
        console.log(`\n${colorize("✓", "brightGreen")} No offenses found. All rules are passing!\n`)
        process.exit(0)
      }

      const rulesMutation: Record<string, { enabled: boolean }> = {}

      const currentNames = await this.fileProcessor.currentRuleNames(disableFailingContext, 'json')

      for (const ruleName of failingRules.keys()) {
        rulesMutation[configuredRuleName(ruleName, config.linter?.rules ?? {}, currentNames)] = { enabled: false }
      }

      await Config.mutateConfigFile(config.path, {
        linter: { rules: rulesMutation }
      })

      const totalOffenses = Array.from(failingRules.values()).reduce((sum, count) => sum + count, 0)
      const sortedRules = Array.from(failingRules.entries()).sort((a, b) => b[1] - a[1])

      console.log(`\n${colorize("!", "yellow")} Found ${colorize(String(totalOffenses), "bold")} ${totalOffenses === 1 ? "offense" : "offenses"} across ${colorize(String(failingRules.size), "bold")} ${failingRules.size === 1 ? "rule" : "rules"}. Disabled in ${colorize(".herb.yml", "cyan")}:\n`)

      for (const [ruleName, count] of sortedRules) {
        console.log(`  ${colorize("✗", "red")} ${colorize(ruleName, "white")} ${colorize(`(${count} ${count === 1 ? "offense" : "offenses"})`, "gray")}`)
      }

      console.log(`\n  When you're ready, review the disabled rules in your ${colorize(".herb.yml", "cyan")} and re-enable them after fixing the offenses.\n`)
      process.exit(0)
    }

    if (updateCounters) {
      const configPath = configFile || this.projectPath

      if (!Config.exists(configPath)) {
        console.error(`\n✗ No .herb.yml found. Run ${colorize("herb-lint --init", "cyan")} first.\n`)
        process.exit(1)
      }

      const loadedConfig = await Config.load(configPath, { version, exitOnError: true, createIfMissing: false, silent: true })

      console.log(`\n${colorize("↻", "cyan")} Reconciling file-scoped <%# herb:disable rule N %> counts...`)

      await Herb.load()

      const { files } = await this.resolveFiles(patterns, loadedConfig, force, formatOption)

      let customRules: RuleClass[] | undefined = undefined
      if (loadCustomRules) {
        try {
          const result = await loadCustomRulesFromDisk({ baseDir: customRuleDirectories(this.projectPath, configFile), silent: true })
          customRules = result.rules
        } catch (error) {
          exitOnDeprecatedCustomRule(error)
        }
      }

      const linter = Linter.from(Herb, loadedConfig, customRules, { all: false })

      const { readFileSync, writeFileSync } = await import("node:fs")
      const { resolve } = await import("node:path")

      let filesTouched = 0
      let totalRewritten = 0
      let totalDeleted = 0

      for (const filename of files) {
        const filePath = resolve(this.projectPath, filename)
        const content = readFileSync(filePath, "utf-8")

        const { source: updated, rewritten, deleted } = linter.updateCounters(content, {
          fileName: filename,
          projectPath: this.projectPath,
        })

        if (updated !== content) {
          writeFileSync(filePath, updated, "utf-8")
          filesTouched++
          totalRewritten += rewritten
          totalDeleted += deleted
        }
      }

      const parts: string[] = []
      if (totalRewritten > 0) parts.push(`${totalRewritten} updated`)
      if (totalDeleted > 0) parts.push(`${totalDeleted} removed`)

      if (parts.length === 0) {
        console.log(`\n${colorize("✓", "brightGreen")} All file-scoped <%# herb:disable %> counts already match. Nothing to update.\n`)
      } else {
        console.log(`\n${colorize("✓", "brightGreen")} Reconciled ${parts.join(", ")} across ${filesTouched} ${filesTouched === 1 ? "file" : "files"}.\n`)
      }

      process.exit(0)
    }

    const silent = isStructuredFormat(formatOption)
    const writesReport = silent || outputs.some(output => output.path !== undefined)
    let config: Config

    try {
      config = await Config.load(configFile || this.projectPath, { version, exitOnError: !writesReport, createIfMissing: false, silent })
    } catch (error) {
      this.exitWithError(`✗ ${error instanceof Error ? error.message : error}`, formatOption)
    }

    const linterConfig = config.options.linter || {}

    const effectiveFailLevel = failLevel || linterConfig.failLevel || "error"
    const effectiveLogLevel = logLevel || linterConfig.logLevel || "hint"
    const hasLogLevel = logLevel !== undefined || linterConfig.logLevel !== undefined

    const outputOptions = {
      formatOption,
      outputs,
      theme,
      wrapLines,
      truncateLines,
      showTiming,
      useGitHubActions,
      startTime,
      startDate,
      toolVersion: version,
      failLevel: effectiveFailLevel,
      logLevel: effectiveLogLevel
    }

    try {
      await this.beforeProcess()

      if (linterConfig.enabled === false && !force) {
        this.exitWithInfo("Linter is disabled in .herb.yml configuration. Use --force to lint anyway.", formatOption, 0, { startTime, startDate, showTiming })
      }

      if (force && linterConfig.enabled === false) {
        console.error("⚠️  Forcing linter run (disabled in .herb.yml)")
        console.error()
      }

      const ruleContext: ProcessingContext = { projectPath: this.projectPath, configPath: configFile, loadCustomRules }
      const only = requestedRules && await this.replaceFormerRuleNames(requestedRules, "--only", ruleContext, formatOption)

      if (only) {
        await this.rejectUnknownRules(only, "--only", ruleContext, formatOption)
      }

      await this.warnAboutOutdatedRuleNames(config, ruleContext, formatOption)

      const { files, explicitFiles } = await this.resolveFiles(patterns, config, force, formatOption)

      if (files.length === 0 && patterns.length > 0) {
        this.exitWithInfo(EVERYTHING_SKIPPED_MESSAGE, formatOption, 0, { startTime, startDate, showTiming })
      }

      if (files.length === 0) {
        this.exitWithInfo("No files found matching patterns: from config", formatOption, 0, { startTime, startDate, showTiming })
      }

      if (files.length > 1 && !isStructuredFormat(formatOption) && !useGitHubActions) {
        console.error(colorize(`Found ${files.length} files, linting...`, "gray"))
      }

      let processingConfig = config

      if (force && explicitFiles.length > 0) {
        const modifiedConfig = Object.create(Object.getPrototypeOf(config))
        Object.assign(modifiedConfig, config)

        modifiedConfig.config = {
          ...config.config,
          linter: {
            ...config.config.linter,
            exclude: []
          }
        }

        processingConfig = modifiedConfig
      }

      const hasConfigFile = Config.exists(configFile || this.projectPath)

      const context: ProcessingContext = {
        projectPath: this.projectPath,
        configPath: configFile,
        pattern: patterns.join(' '),
        fix,
        fixUnsafe,
        ignoreDisableComments,
        showFixDiff,
        linterConfig,
        config: processingConfig,
        hasConfigFile,
        loadCustomRules,
        crossFile,
        jobs,
        only,
        allRules
      }

      const results = await this.fileProcessor.processFiles(files, formatOption, context)

      const counts: Record<DiagnosticSeverity, number> = {
        error: results.totalErrors,
        warning: results.totalWarnings,
        info: results.totalInfo,
        hint: results.totalHints
      }

      const lowered = this.loweredLogLevel(counts, effectiveLogLevel, { only, allRules, logLevelFlag: logLevel })

      await this.outputManager.outputResults({ ...results, files }, {
        ...outputOptions,
        logLevel: lowered?.severity ?? effectiveLogLevel,
        logLevelLoweredFrom: lowered ? effectiveLogLevel : undefined,
        logLevelLoweredBy: lowered?.flag
      })

      const showTips = !isStructuredFormat(formatOption) && !useGitHubActions

      if (!Config.exists(this.projectPath) && showTips) {
        console.log("")
        console.log(` ${colorize("TIP:", "bold")} Run ${colorize("herb-lint --init", "cyan")} to create a ${colorize(".herb.yml", "cyan")} and lock the ${colorize("version", "cyan")}.`)
        console.log(`      This ensures upgrading Herb won't enable new rules until you update the ${colorize("version", "cyan")} in ${colorize(".herb.yml", "cyan")}.`)
      }

      const notFailingSeverities = DIAGNOSTIC_SEVERITIES.filter(severity => !meetsSeverityThreshold(severity, effectiveFailLevel) && counts[severity] > 0)
      const notFailingCount = notFailingSeverities.reduce((sum, severity) => sum + counts[severity], 0)
      const lowestNotFailingSeverity = notFailingSeverities[notFailingSeverities.length - 1]

      // TODO: once we have `yerba` and the config mutation features on the JavaScript
      // side, offer to write `linter.logLevel` into `.herb.yml` from here instead of
      // asking the user to edit it by hand.
      if (showTips && !hasLogLevel && notFailingCount > NOT_FAILING_TIP_THRESHOLD) {
        console.log("")
        console.log(` ${colorize("TIP:", "bold")} ${colorize(String(notFailingCount), "bold")} of the logged offenses don't fail the build.`)
        console.log(`      Run ${colorize(`herb-lint --log-level=${effectiveFailLevel}`, "cyan")} to stop logging them, or set ${colorize("linter.logLevel", "cyan")} in your ${colorize(".herb.yml", "cyan")}.`)
        console.log(`      To start enforcing them instead, set ${colorize("linter.failLevel", "cyan")} to ${colorize(lowestNotFailingSeverity, "cyan")} in your ${colorize(".herb.yml", "cyan")}.`)
      }

      await this.afterProcess(results, outputOptions)

      const shouldFail = DIAGNOSTIC_SEVERITIES.some(severity => counts[severity] > 0 && meetsSeverityThreshold(severity, effectiveFailLevel))

      if (shouldFail) {
        process.exitCode = 1
      }

    } catch (error) {
      this.exitWithError(`Error: ${error}`, formatOption)
    }
  }
}
