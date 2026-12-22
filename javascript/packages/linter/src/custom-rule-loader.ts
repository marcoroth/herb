import { pathToFileURL } from "url"
import { glob } from "tinyglobby"

import type { RuleClass } from "./types.js"

export interface CustomRuleLoaderOptions {
  /**
   * Base directory, or directories, to search for custom rules
   * Defaults to current working directory
   */
  baseDir?: string | string[]

  /**
   * Glob patterns to search for custom rule files
   * Defaults to looking in common locations
   */
  patterns?: string[]

  /**
   * Whether to suppress errors when loading custom rules
   * Defaults to false
   */
  silent?: boolean
}

export class DeprecatedCustomRuleError extends Error {
  constructor(filePath: string, name: string) {
    super(`Custom rule in "${filePath}" sets 'name' as an instance property, which is no longer supported. Use 'static ruleName = "${name}"' instead.`)
    this.name = "DeprecatedCustomRuleError"
  }
}

const DEFAULT_PATTERNS = [
  ".herb/rules/**/*.mjs",
]

/**
 * Loads custom linter rules from the user's project
 */
export class CustomRuleLoader {
  private baseDirs: string[]
  private patterns: string[]
  private silent: boolean

  constructor(options: CustomRuleLoaderOptions = {}) {
    const baseDirs = [options.baseDir ?? []].flat()
    this.baseDirs = baseDirs.length > 0 ? baseDirs : [process.cwd()]
    this.patterns = options.patterns || DEFAULT_PATTERNS
    this.silent = options.silent || false
  }

  /**
   * Discovers custom rule files in the project
   */
  async discoverRuleFiles(): Promise<string[]> {
    const allFiles: string[] = []

    for (const baseDir of this.baseDirs) {
      for (const pattern of this.patterns) {
        try {
          const files = await glob(pattern, {
            cwd: baseDir,
            absolute: true,
            onlyFiles: true
          })

          allFiles.push(...files.sort())
        } catch (error) {
          if (!this.silent) {
            console.warn(`Warning: Failed to search pattern "${pattern}": ${error}`)
          }
        }
      }
    }

    return [...new Set(allFiles)]
  }

  /**
   * Loads a single rule file
   */
  async loadRuleFile(filePath: string): Promise<RuleClass[]> {
    try {
      const fileUrl = pathToFileURL(filePath).href
      const cacheBustedUrl = `${fileUrl}?t=${Date.now()}`
      const module = await import(cacheBustedUrl)

      if (this.isValidRuleClass(module.default)) {
        return [module.default]
      }

      if (this.hasDeprecatedNameProperty(module.default)) {
        throw new DeprecatedCustomRuleError(filePath, new module.default().name)
      }

      if (!this.silent) {
        console.warn(`Warning: No valid default export found in "${filePath}". Custom rules must use default export.`)
      }

      return []
    } catch (error) {
      if (error instanceof DeprecatedCustomRuleError) throw error

      if (!this.silent) {
        console.error(`Error loading rule file "${filePath}": ${error}`)
      }
      return []
    }
  }

  /**
   * Type guard to check if an export is a valid rule class
   */
  private isValidRuleClass(value: any): value is RuleClass {
    if (!value) return false
    if (typeof value !== 'function') return false
    if (!value.prototype) return false

    return typeof value.ruleName === 'string' && typeof value.prototype.check === 'function'
  }

  /**
   * Check for usage of deprecated 'name' property instead of 'static ruleName'
   */
  private hasDeprecatedNameProperty(value: any): boolean {
    if (!value) return false
    if (typeof value !== 'function') return false

    const instance = new value()
    return Object.prototype.hasOwnProperty.call(instance, 'name')
  }

  /**
   * Loads all custom rules from the project
   */
  async loadRules(): Promise<RuleClass[]> {
    const { rules } = await this.loadRulesWithInfo()

    return rules
  }

  /**
   * Loads all custom rules and returns detailed information about each rule
   */
  async loadRulesWithInfo(): Promise<{ rules: RuleClass[], ruleInfo: Array<{ name: string, path: string }>, duplicateWarnings: string[] }> {
    const ruleFiles = await this.discoverRuleFiles()

    if (ruleFiles.length === 0) {
      return { rules: [], ruleInfo: [], duplicateWarnings: [] }
    }

    const duplicateWarnings: string[] = []
    const loaded = new Map<string, { rule: RuleClass, path: string }>()

    for (const filePath of ruleFiles) {
      const rules = await this.loadRuleFile(filePath)

      for (const RuleClass of rules) {
        const ruleName = RuleClass.ruleName
        const previous = loaded.get(ruleName)

        if (previous) {
          duplicateWarnings.push(
            `Custom rule "${ruleName}" is defined in multiple files: "${previous.path}" and "${filePath}". The later one will be used.`
          )

          loaded.delete(ruleName)
        }

        loaded.set(ruleName, { rule: RuleClass, path: filePath })
      }
    }

    const entries = [...loaded.values()]

    return {
      rules: entries.map(entry => entry.rule),
      ruleInfo: entries.map(entry => ({ name: entry.rule.ruleName, path: entry.path })),
      duplicateWarnings
    }
  }

  /**
   * Static helper to check if custom rules exist in a project
   */
  static async hasCustomRules(baseDir: string = process.cwd()): Promise<boolean> {
    const loader = new CustomRuleLoader({ baseDir, silent: true })
    const files = await loader.discoverRuleFiles()
    return files.length > 0
  }

  /**
   * Static helper to load custom rules and merge with default rules
   */
  static async loadAndMergeRules(
    defaultRules: RuleClass[],
    options: CustomRuleLoaderOptions = {}
  ): Promise<RuleClass[]> {
    const loader = new CustomRuleLoader(options)
    const customRules = await loader.loadRules()

    return [...defaultRules, ...customRules]
  }
}
