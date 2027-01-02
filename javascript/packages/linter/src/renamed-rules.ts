import type { Config, RuleConfig } from "@herb-tools/config"
import type { RuleClass } from "./types.js"

/**
 * Maps the former names of rules to their current names
 */
export type CurrentRuleNames = ReadonlyMap<string, string>

/**
 * Collects the former names of the given rules. A name that one of the rules still uses is left out,
 * so a custom rule can be named like the former name of a built-in rule.
 */
export function currentRuleNamesFor(ruleClasses: RuleClass[]): CurrentRuleNames {
  const usedNames = new Set(ruleClasses.map(ruleClass => ruleClass.ruleName))
  const currentNames = new Map<string, string>()

  for (const ruleClass of ruleClasses) {
    for (const formerName of ruleClass.formerNames ?? []) {
      if (!usedNames.has(formerName)) currentNames.set(formerName, ruleClass.ruleName)
    }
  }

  return currentNames
}

/**
 * Moves the configuration of renamed rules to their current names. A rule that is also configured
 * under its current name keeps that configuration.
 */
export function rulesConfigWithCurrentNames(rulesConfig: Record<string, RuleConfig>, currentNames: CurrentRuleNames): Record<string, RuleConfig> {
  if (!Object.keys(rulesConfig).some(name => currentNames.has(name))) return rulesConfig

  const renamed: Record<string, RuleConfig> = {}

  for (const [name, ruleConfig] of Object.entries(rulesConfig)) {
    const currentName = currentNames.get(name)

    if (currentName === undefined) {
      renamed[name] = ruleConfig
    } else if (!Object.hasOwn(rulesConfig, currentName)) {
      renamed[currentName] = ruleConfig
    }
  }

  return renamed
}

/**
 * Returns the name to write a rule's configuration under. This is the former name when only that one
 * is configured, so a change doesn't replace the rest of the existing configuration.
 */
export function configuredRuleName(ruleName: string, rulesConfig: Record<string, RuleConfig>, currentNames: CurrentRuleNames): string {
  if (Object.hasOwn(rulesConfig, ruleName)) return ruleName

  return Object.keys(rulesConfig).filter(name => currentNames.get(name) === ruleName).at(-1) ?? ruleName
}

/**
 * Returns the config with the configuration of renamed rules moved to their current names
 */
export function configWithCurrentNames(config: Config, currentNames: CurrentRuleNames): Config {
  const rulesConfig = config.linter?.rules
  if (!rulesConfig) return config

  const renamed = rulesConfigWithCurrentNames(rulesConfig, currentNames)
  if (renamed === rulesConfig) return config

  const options = { ...config.config, linter: { ...config.config.linter, rules: renamed } }

  return Object.assign(Object.create(Object.getPrototypeOf(config)), config, { config: options })
}
