export * from "./index.js"

export { CustomRuleLoader, DeprecatedCustomRuleError } from "./custom-rule-loader.js"
export type { CustomRuleLoaderOptions } from "./custom-rule-loader.js"

import { dirname, resolve } from "node:path"
import { Config } from "@herb-tools/config"

import { CustomRuleLoader, DeprecatedCustomRuleError } from "./custom-rule-loader.js"
import type { RuleClass } from "./types.js"

/**
 * The directories custom rules are loaded from for a lint run. Rules always
 * come from the project root. With `--config-file`, the directory holding that
 * config file is searched too, and its rules win over root rules of the same
 * name. Like `Config.load`, a path that does not end in `.herb.yml` resolves
 * to the nearest directory holding one.
 */
export function customRuleDirectories(projectPath?: string, configPath?: string): string[] {
  const directories = projectPath ? [resolve(projectPath)] : []

  if (configPath) {
    const resolved = resolve(configPath)

    directories.push(resolved.endsWith(Config.configPath) ? dirname(resolved) : Config.findProjectRootSync(resolved))
  }

  return [...new Set(directories)]
}

/**
 * Ends the process when a custom rule still uses the removed `name` instance
 * property.
 */
export function exitOnDeprecatedCustomRule(error: unknown): void {
  if (!(error instanceof DeprecatedCustomRuleError)) return

  console.error(`Error: ${error.message}`)
  process.exit(1)
}

/**
 * Loads custom rules from the filesystem.
 * Only available in Node.js environments.
 */
export async function loadCustomRules(options?: {
  baseDir?: string | string[]
  patterns?: string[]
  silent?: boolean
}): Promise<{
  rules: RuleClass[]
  ruleInfo: Array<{ name: string, path: string }>
  warnings: string[]
}> {
  const loader = new CustomRuleLoader(options)
  const { rules: customRules, ruleInfo, duplicateWarnings } = await loader.loadRulesWithInfo()

  return {
    rules: customRules,
    ruleInfo,
    warnings: duplicateWarnings
  }
}
