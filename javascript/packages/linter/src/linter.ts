import { BackendLintResult } from "@herb-tools/core"
import picomatch from "picomatch"

import { DEFAULT_FRAMEWORK, Location, ParseResult, ParserOptions, semverGreaterThan } from "@herb-tools/core"

import { IdentityPrinter, IndentPrinter } from "@herb-tools/printer"

import { rules } from "./rules.js"
import { findNodeByLocation } from "./utils/rule-utils.js"
import { parseHerbDisableLine } from "./herb-disable-comment-utils.js"
import { hasLinterIgnoreDirective } from "./linter-ignore.js"
import { ParseCache } from "./parse-cache.js"
import { contextForRule } from "./cross-file-guard.js"
import { domToAST, sourcePathsIn, domNodesIn } from "./browser/dom-to-ast.js"
import { browserRules } from "./browser/rules.js"

import type { DOMNodeLike } from "./browser/dom-to-ast.js"

import { ParserNoErrorsRule } from "./rules/parser-no-errors.js"

import { DEFAULT_RULE_CONFIG, DEFAULT_ENVIRONMENT } from "./types.js"
import { resolveSeverity, ALL_RULES_KEY } from "@herb-tools/config/schema"

import type { RuleClass, ParserRuleClass, LexerRuleClass, SourceRuleClass, Rule, ParserRule, LexerRule, SourceRule, LintResult, LintOffense, UnboundLintOffense, LintContext, AutofixResult, RuleVersion, LinterMode, Framework, TemplateEngine, FullRuleConfig, HerbCounterCacheEntry, HerbCounterDrift, LinterRule } from "./types.js"
import type { DocumentNode, LexResult, HerbBackend, BackendLintOffense } from "@herb-tools/core"
import type { SerializedPartialIndex, SerializedRenderGraph } from "@herb-tools/analysis"
import type { Environment } from "@herb-tools/config"
import type { RuleConfig, Config } from "@herb-tools/config"

export interface LinterOptions {
  /**
   * Array of rule classes to use. If not provided, uses default rules.
   */
  rules?: RuleClass[]

  /**
   * Whether to load custom rules from the project.
   * Defaults to false for backward compatibility.
   */
  loadCustomRules?: boolean

  /**
   * Base directory to search for custom rules.
   * Defaults to current working directory.
   */
  customRulesBaseDir?: string

  /**
   * Custom glob patterns to search for rule files.
   */
  customRulesPatterns?: string[]

  /**
   * Whether to suppress custom rule loading errors.
   * Defaults to false.
   */
  silentCustomRules?: boolean
}

/**
 * Controls which linting backend is used.
 * - "auto": Uses the Rust linter if available, otherwise falls back to JavaScript rules.
 * - "javascript": Always uses JavaScript-based rules, even if the backend supports Rust linting.
 * - "rust": Always uses the Rust linter. Throws if the backend doesn't support it.
 */
export type BackendMode = "auto" | "javascript" | "rust"

export interface VersionSkippedRule {
  ruleName: string
  introducedIn: RuleVersion
  defaultEnabledIn?: RuleVersion
}

export interface FilterRulesResult {
  enabled: RuleClass[]
  skippedByVersion: VersionSkippedRule[]
  disabledByConfig: number
  notEnabledByDefault: number
}

export interface FilterRulesOptions {
  only?: string[]
  all?: boolean
}
export class Linter {
  public rules: RuleClass[]
  public rulesSkippedByVersion: VersionSkippedRule[] = []
  public rulesDisabledByConfig: number = 0
  public rulesNotEnabledByDefault: number = 0
  public mode: LinterMode = "cli"
  public onlyRules?: string[]
  public allRules: boolean = false

  protected allAvailableRules: RuleClass[]
  protected herb: HerbBackend
  protected parseCache: ParseCache
  protected offenses: LintOffense[]
  protected config?: Config

  /**
   * Controls which linting backend is used.
   * - "javascript" (default): Always uses JavaScript rules.
   * - "auto": Uses Rust linter if available, otherwise JavaScript rules.
   * - "rust": Always uses the Rust linter. Throws if not available.
   */
  backendMode: BackendMode = "javascript"

  /**
   * Creates a new Linter instance with automatic rule filtering based on config.
   *
   * @param herb - The Herb backend instance for parsing and lexing
   * @param config - Optional full Config instance for rule filtering, severity overrides, and path-based filtering
   * @param customRules - Optional array of custom rules to include alongside built-in rules
   * @param options - Optional filtering options, like restricting the linter to a set of rules via `only`
   * @returns A configured Linter instance
   */
  static from(herb: HerbBackend, config?: Config, customRules?: RuleClass[], options?: FilterRulesOptions): Linter {
    const allRules = customRules ? [...rules, ...customRules] : rules
    const configVersion = config?.configVersion
    const filterResult = Linter.filterRulesByConfig(allRules, config?.linter?.rules, configVersion, options)

    const linter = new Linter(herb, filterResult.enabled, config, allRules)
    linter.rulesSkippedByVersion = filterResult.skippedByVersion
    linter.rulesDisabledByConfig = filterResult.disabledByConfig
    linter.rulesNotEnabledByDefault = filterResult.notEnabledByDefault
    linter.onlyRules = Linter.normalizeOnlyRules(options?.only)
    linter.allRules = options?.all ?? false

    return linter
  }

  /**
   * Creates a new Linter instance.
   *
   * For most use cases, prefer `Linter.from()` which handles config-based filtering.
   * Use this constructor directly when you need explicit control over rules.
   *
   * @param herb - The Herb backend instance for parsing and lexing
   * @param rules - Array of rule classes (Parser/AST or Lexer) to use. If not provided, uses default rules.
   * @param config - Optional full Config instance for severity overrides and path-based rule filtering
   * @param allAvailableRules - Optional array of ALL available rules (including disabled) for herb:disable validation
   */
  constructor(herb: HerbBackend, rules?: RuleClass[], config?: Config, allAvailableRules?: RuleClass[]) {
    this.herb = herb
    this.parseCache = new ParseCache(herb, config?.parserOptions ?? {})
    this.config = config
    this.rules = rules !== undefined ? rules : this.getDefaultRules()
    this.allAvailableRules = allAvailableRules !== undefined ? allAvailableRules : this.rules
    this.offenses = []
  }

  /**
   * Whether a rule reads the partial index or the render graph, so a run
   * without them would see only part of its offenses.
   */
  static needsCrossFileIndexes(ruleClass: RuleClass): boolean {
    return ruleClass.needsPartialIndex === true || ruleClass.needsPartialCallerIndex === true
  }

  /**
   * Which cross-file indexes the given rules need. The render graph is built
   * from the partial index, so needing it implies needing both.
   */
  static crossFileIndexesFor(ruleClasses: RuleClass[]): { partials: boolean, partialCallers: boolean } {
    const partialCallers = ruleClasses.some(ruleClass => ruleClass.needsPartialCallerIndex === true)
    const partials = partialCallers || ruleClasses.some(ruleClass => ruleClass.needsPartialIndex === true)

    return { partials, partialCallers }
  }

  /**
   * Filters rules based on default config, user config overrides, and version gating.
   *
   * Priority:
   * 1. User explicitly enabled/disabled (if rule config exists in userRulesConfig)
   * 2. Version gating (if rule.introducedIn > configVersion, skip unless explicitly enabled)
   * 3. The `all` pseudo rule in userRulesConfig, if configured
   * 4. Default config from rule's defaultConfig getter
   *
   * The `all` pseudo rule replaces every rule's own default. When it enables
   * everything, version gating is bypassed as well, since holding rules back
   * would contradict the setting. When it disables everything, gating stays in
   * place but can't change the outcome: the rule ends up disabled either way.
   *
   * When `options.only` is provided all of the above is bypassed and exactly the
   * requested rules are enabled, regardless of the user configuration.
   *
   * When `options.all` is provided all of the above is bypassed and every available
   * rule is enabled, regardless of the user configuration.
   *
   * @param allRules - All available rule classes to filter from
   * @param userRulesConfig - Optional user configuration for rules
   * @param configVersion - Optional version from the user's .herb.yml for version-gated filtering
   * @param options - Optional filtering options, like restricting the linter to a set of rules via `only`
   * @returns Object with enabled rules and rules skipped due to version gating
   */
  static filterRulesByConfig(
    allRules: RuleClass[],
    userRulesConfig?: Record<string, RuleConfig>,
    configVersion?: string,
    options?: FilterRulesOptions
  ): FilterRulesResult {
    const onlyRules = Linter.normalizeOnlyRules(options?.only)

    if (onlyRules) {
      return {
        enabled: allRules.filter(ruleClass => onlyRules.includes(ruleClass.ruleName)),
        skippedByVersion: [],
        disabledByConfig: 0,
        notEnabledByDefault: 0
      }
    }

    if (options?.all) {
      return {
        enabled: [...allRules],
        skippedByVersion: [],
        disabledByConfig: 0,
        notEnabledByDefault: 0
      }
    }

    const enabled: RuleClass[] = []
    const skippedByVersion: VersionSkippedRule[] = []
    let disabledByConfig = 0
    let notEnabledByDefault = 0

    const allRulesDefault = userRulesConfig?.[ALL_RULES_KEY]?.enabled

    for (const ruleClass of allRules) {
      const instance = new ruleClass()
      const defaultEnabled = allRulesDefault ?? instance.defaultConfig?.enabled ?? DEFAULT_RULE_CONFIG.enabled
      const userRuleConfig = userRulesConfig?.[ruleClass.ruleName]

      if (userRuleConfig !== undefined) {
        if (userRuleConfig.enabled !== false) {
          enabled.push(ruleClass)
        } else {
          disabledByConfig++
        }

        continue
      }

      const gateVersion = ruleClass.defaultEnabledIn ?? ruleClass.introducedIn

      if (allRulesDefault !== true && configVersion && gateVersion) {
        if (semverGreaterThan(gateVersion, configVersion)) {
          if (defaultEnabled) {
            skippedByVersion.push({
              ruleName: ruleClass.ruleName,
              introducedIn: ruleClass.introducedIn,
              defaultEnabledIn: ruleClass.defaultEnabledIn,
            })
          } else {
            notEnabledByDefault++
          }

          continue
        }
      }

      if (defaultEnabled) {
        enabled.push(ruleClass)
      } else {
        notEnabledByDefault++
      }
    }

    return { enabled, skippedByVersion, disabledByConfig, notEnabledByDefault }
  }

  /**
   * Normalizes a list of rule names for `only` filtering.
   * @param only - Optional list of rule names
   * @returns Deduplicated list of rule names, or undefined when no rules were requested
   */
  protected static normalizeOnlyRules(only?: string[]): string[] | undefined {
    if (!only || only.length === 0) return undefined

    return [...new Set(only)]
  }

  /**
   * Returns the default set of rule classes used by the linter.
   * These are the rules enabled when no custom rules are provided.
   * Filters all available rules to only include those enabled by default.
   * @returns Array of default rule classes
   */
  protected getDefaultRules(): RuleClass[] {
    return Linter.filterRulesByConfig(rules).enabled
  }

  /**
   * Returns all available rule classes that can be referenced in herb:disable comments.
   * This includes all rules that exist, regardless of whether they're currently enabled.
   * Includes both built-in rules and any loaded custom rules.
   * @returns Array of all available rule classes
   */
  protected getAvailableRules(): RuleClass[] {
    return this.allAvailableRules
  }

  /**
   * Meta-linting rules for herb:disable comments cannot be disabled
   * This ensures that invalid herb:disable comments are always caught
   */
  protected get nonExcludableRules() {
    return [
      "herb-disable-comment-valid-rule-name",
      "herb-disable-comment-no-redundant-all",
      "herb-disable-comment-no-duplicate-rules",
      "herb-disable-comment-malformed",
      "herb-disable-comment-missing-rules",
      "herb-disable-comment-unnecessary",
      "herb-disable-comment-out-of-date",
    ]
  }

  getRuleCount(): number {
    if (this.useNativeBackend) {
      return this.herb.lintRuleCount()
    }

    return this.rules.length
  }

  getRuleNames(): string[] {
    if (this.useNativeBackend) {
      return this.herb.lintRuleNames()
    }

    return this.rules.map(RuleClass => RuleClass.ruleName)
  }

  get supportsNativeLint(): boolean {
    return this.herb.supportsLint
  }

  protected get useNativeBackend(): boolean {
    if (this.backendMode === "rust") return true
    if (this.backendMode === "javascript") return false
    return this.herb.supportsLint
  }

  protected findRuleClass(ruleName: string): RuleClass | undefined {
    return this.rules.find(ruleClass => ruleClass.ruleName === ruleName)
  }

  /**
   * Type guard to check if a rule class is a LexerRule class
   */
  protected isLexerRuleClass(ruleClass: RuleClass): ruleClass is LexerRuleClass {
    return ruleClass.type === "lexer"
  }

  /**
   * Type guard to check if a rule class is a SourceRule class
   */
  protected isSourceRuleClass(ruleClass: RuleClass): ruleClass is SourceRuleClass {
    return ruleClass.type === "source"
  }

  /**
   * Type guard to check if a rule class is a ParserRule class
   */
  protected isParserRuleClass(ruleClass: RuleClass): ruleClass is ParserRuleClass {
    return ruleClass.type === "parser" || ruleClass.type === undefined
  }

  /**
   * Whether a rule applies to the framework the template is linted as.
   *
   * A rule that leaves `frameworks` open applies everywhere. One that narrows it
   * only runs when the framework it is linted against is listed, and since an
   * unset `framework` means `ruby`, a rule scoped to `actionview` stays quiet
   * until a project sets `framework: actionview` in its `.herb.yml`.
   *
   * `--only` and `--all-rules` skip this the same way they skip the path
   * filters, since asking for a rule by name is answer enough about whether it
   * should run.
   *
   * @param rule - The rule instance to check
   * @param framework - The framework from the lint context, if any
   * @returns true when the rule applies to the framework
   */
  protected appliesToFramework(rule: Rule, framework: Framework | undefined): boolean {
    const userFrameworks = this.config?.linter?.rules?.[rule.ruleName]?.frameworks
    const frameworks = userFrameworks ?? rule.defaultConfig?.frameworks

    if (!frameworks) return true

    return frameworks.includes(framework ?? DEFAULT_FRAMEWORK)
  }

  /**
   * Whether a rule answers in the environment it is being run in.
   *
   * The rule says where it applies, config overrides that, and a rule that says nothing runs only
   * where templates are read from source. That last part is where this differs from
   * `appliesToFramework`, which treats silence as "everywhere": most rules have never considered a
   * rendered page, so silence there has to mean no.
   */
  appliesTo(rule: { ruleName: string; defaultConfig?: FullRuleConfig }, environment: Environment | undefined): boolean {
    return this.appliesToEnvironment(rule as Rule, environment)
  }

  protected appliesToEnvironment(rule: Rule, environment: Environment | undefined): boolean {
    const userEnvironments = this.config?.linter?.rules?.[rule.ruleName]?.environments
    const environments = userEnvironments ?? rule.defaultConfig?.environments ?? [DEFAULT_ENVIRONMENT]

    return environments.includes(environment ?? DEFAULT_ENVIRONMENT)
  }

  /**
   * The parser options a rule is run with.
   *
   * A rule asking for `action_view_helpers` is saying it wants to see Action
   * View helpers as the elements they render, which only makes sense where
   * those helpers exist. Outside Action View a call like `tag.ubid` is an
   * ordinary method call, so the transform is turned off and the rule sees the
   * ERB it was actually given.
   *
   * @param ruleClass - The rule class being run
   * @param rule - The rule instance being run
   * @param framework - The framework from the lint context, if any
   * @returns The parser options to parse the source with
   */
  protected parserOptionsFor(ruleClass: RuleClass, rule: Rule, framework: Framework | undefined): Partial<ParserOptions> {
    if (!this.isParserRuleClass(ruleClass)) return {}

    const parserOptions = (rule as ParserRule).parserOptions ?? {}

    if (!parserOptions.action_view_helpers) return parserOptions
    if ((framework ?? DEFAULT_FRAMEWORK) === "actionview") return parserOptions

    return { ...parserOptions, action_view_helpers: false }
  }

  /**
   * Check whether a rule runs on a file, from its configured path patterns and its default excludes.
   * Without a config only the default excludes apply, and an absolute file name has no project to be
   * relative to, so `**` is allowed to cross dot directories in it, UNC paths included. A leading `./`
   * is dropped, since picomatch does not match it against `**`. On Windows the file name may use
   * backslashes, which picomatch only accepts as separators when told it runs on Windows, so a
   * leading `.\` is dropped there too.
   */
  private isRuleEnabledForFile(rule: Rule, fileName: string): boolean {
    const defaultExclude = rule.defaultConfig?.exclude ?? DEFAULT_RULE_CONFIG.exclude ?? []

    if (this.config) {
      const explicitlySelected = !!this.onlyRules || this.allRules

      return this.config.isRuleEnabledForPath(rule.ruleName, fileName, { defaultExclude, explicitlySelected })
    }

    const windows = typeof process !== "undefined" && process.platform === "win32"
    const matchPath = fileName.replace(windows ? /^(?:\.[\\/])+/ : /^(?:\.\/)+/, "")
    const dot = /^(?:\/|\\\\|[A-Za-z]:[\\/])/.test(matchPath)

    return !defaultExclude.some(pattern => picomatch.isMatch(matchPath, pattern, { dot, windows }))
  }

  /**
   * Execute a single rule and return its unbound offenses.
   * Handles rule type checking (Lexer/Parser/Source) and isEnabled checks.
   */
  private executeRule(
    ruleClass: RuleClass,
    rule: Rule,
    parseResult: ParseResult,
    lexResult: LexResult,
    source: string,
    context?: Partial<LintContext>
  ): UnboundLintOffense[] {
    if (!this.onlyRules && !this.allRules && !this.appliesToFramework(rule, context?.framework)) {
      return []
    }

    if (!this.appliesToEnvironment(rule, context?.environment)) {
      return []
    }

    if (context?.fileName && !this.isRuleEnabledForFile(rule, context.fileName)) {
      return []
    }

    context = contextForRule(ruleClass, context)

    let isEnabled = true
    let ruleOffenses: UnboundLintOffense[]

    if (this.isLexerRuleClass(ruleClass)) {
      const lexerRule = rule as LexerRule

      if (lexerRule.isEnabled) {
        isEnabled = lexerRule.isEnabled(lexResult, context)
      }

      if (isEnabled) {
        ruleOffenses = lexerRule.check(lexResult, context)
      } else {
        ruleOffenses = []
      }

    } else if (this.isSourceRuleClass(ruleClass)) {
      const sourceRule = rule as SourceRule

      if (sourceRule.isEnabled) {
        isEnabled = sourceRule.isEnabled(source, context)
      }

      if (isEnabled) {
        ruleOffenses = sourceRule.check(source, context)
      } else {
        ruleOffenses = []
      }
    } else {
      const parserRule = rule as ParserRule

      if (parserRule.isEnabled) {
        isEnabled = parserRule.isEnabled(parseResult, context)
      }

      if (isEnabled) {
        ruleOffenses = parserRule.check(parseResult, context)
      } else {
        ruleOffenses = []
      }
    }

    return ruleOffenses
  }

  private filterOffenses(
    ruleOffenses: LintOffense[],
    ruleName: string,
    ignoredOffensesByLine?: Map<number, Set<string>>,
    herbDisableCache?: Map<number, string[]>,
    ignoreDisableComments?: boolean
  ): { kept: LintOffense[], ignored: LintOffense[], wouldBeIgnored: LintOffense[] } {
    const kept: LintOffense[] = []
    const ignored: LintOffense[] = []
    const wouldBeIgnored: LintOffense[] = []

    if (this.nonExcludableRules.includes(ruleName)) {
      return { kept: ruleOffenses, ignored: [], wouldBeIgnored: [] }
    }

    if (ignoreDisableComments) {
      for (const offense of ruleOffenses) {
        const line = offense.location?.start?.line ?? null

        if (line === null) continue

        const disabledRules = herbDisableCache?.get(line) || []

        if (disabledRules.includes(ruleName) || disabledRules.includes("all")) {
          wouldBeIgnored.push(offense)
        }
      }

      return { kept: ruleOffenses, ignored: [], wouldBeIgnored }
    }

    for (const offense of ruleOffenses) {
      const line = offense.location?.start?.line ?? null

      if (line === null) {
        kept.push(offense)
        continue
      }

      const disabledRules = herbDisableCache?.get(line) || []

      if (disabledRules.includes(ruleName) || disabledRules.includes("all")) {
        ignored.push(offense)

        if (ignoredOffensesByLine) {
          if (!ignoredOffensesByLine.has(line)) {
            ignoredOffensesByLine.set(line, new Set())
          }

          const usedRuleName = disabledRules.includes(ruleName) ? ruleName : "all"
          ignoredOffensesByLine.get(line)!.add(usedRuleName)
        }

        continue
      }

      kept.push(offense)
    }

    return { kept, ignored, wouldBeIgnored: [] }
  }

  /**
   * Compute counter-based suppression for one rule after `filterOffenses`
   * has already stripped herb:disable-ignored offenses.
   *
   * Semantics (per spec):
   *   - No comment: pass-through, nothing suppressed.
   *   - Comment, E == N: suppress all N.
   *   - Comment, N > E: keep all offenses (they still surface), and let the
   *     drift map trigger `herb-disable-comment-out-of-date`.
   *   - Comment, 0 < N < E: suppress all N; drift map triggers
   *     `herb-disable-comment-out-of-date` (autocorrectable).
   *   - Comment, N > 0 and E == 0: nothing to suppress; drift map triggers
   *     `herb-disable-comment-out-of-date` with the "remove the count" variant.
   *   - Comment, `all`: suppress every offense, never emit drift.
   *   - Rule in `incompleteRuleNames`: the count is an upper bound, since a
   *     caller or partial may hold the rest. Suppress up to E, never emit drift.
   *
   * Drift is recorded on `counterDriftByRule` for the file-scoped meta-rule
   * to consume after the main rule loop.
   */
  private applyCounterSuppression(offenses: LintOffense[], ruleName: string, herbCounterCache: Map<string, HerbCounterCacheEntry>, context: Partial<LintContext>): { kept: LintOffense[], suppressed: LintOffense[] } {
    if (this.nonExcludableRules.includes(ruleName)) {
      return { kept: offenses, suppressed: [] }
    }

    const entry = herbCounterCache.get(ruleName)
    if (!entry) {
      return { kept: offenses, suppressed: [] }
    }

    const ignoreCounterComments = context.ignoreCounterComments || context.ignoreDisableComments
    const incomplete = context.incompleteRuleNames?.has(ruleName) ?? false
    const actual = offenses.length

    if (entry.count === "all") {
      if (ignoreCounterComments) return { kept: offenses, suppressed: [] }

      return { kept: [], suppressed: offenses }
    }

    const expected = entry.count

    if (!incomplete) {
      context.counterDriftByRule?.set(ruleName, {
        ruleName,
        expected,
        actual,
        line: entry.line,
        column: entry.column,
        raw: entry.raw,
        countOffset: entry.countOffset,
        countLength: entry.countLength,
        measurable: true,
      })
    }

    if (ignoreCounterComments) {
      return { kept: offenses, suppressed: [] }
    }

    if (actual === 0) return { kept: [], suppressed: [] }
    if (expected === 0) return { kept: offenses, suppressed: [] }

    if (expected > actual && !incomplete) {
      return { kept: offenses, suppressed: [] }
    }

    if (expected === actual) {
      return { kept: [], suppressed: offenses }
    }

    return {
      kept: offenses.slice(expected),
      suppressed: offenses.slice(0, expected),
    }
  }


  /**
   * Lint source code using the native Rust linter backend if available,
   * otherwise falls back to JavaScript-based Parser/AST, Lexer, and Source rules.
   * @param source - The source code to lint, or a DOM node to lint as a rendered page
   * @param context - Optional context for linting (e.g., fileName for distinguishing files vs snippets)
   */
  lint(source: string | DOMNodeLike, context?: Partial<LintContext>): LintResult {
    if (typeof source !== "string") {
      return this.lintElement(source, context)
    }

    if (this.backendMode === "rust") {
      return this.lintWithBackend(source, context)
    }

    if (this.backendMode === "javascript") {
      return this.lintWithJavaScript(source, context)
    }

    if (this.herb.supportsLint) {
      return this.lintWithBackend(source, context)
    }

    return this.lintWithJavaScript(source, context)
  }

  /**
   * The backend runs every rule it knows about, so the linter's rule selection
   * has to be sent along as explicit enable/disable flags.
   */
  protected backendRuleConfig(): Record<string, any> {
    const enabled = new Set(this.rules.map(ruleClass => ruleClass.ruleName))
    const configured = this.config?.linter?.rules ?? {}
    const result: Record<string, any> = {}

    for (const ruleClass of rules) {
      result[ruleClass.ruleName] = {
        ...(configured[ruleClass.ruleName] ?? {}),
        enabled: enabled.has(ruleClass.ruleName),
      }
    }

    return result
  }

  /**
   * The backend resolves file patterns and per-path rule filtering itself, so it
   * needs the same `HerbConfigOptions` this linter was built with, with the rule
   * selection folded into `linter.rules`.
   */
  protected backendConfigJSON(indentWidth?: number, framework?: Framework, partials?: SerializedPartialIndex, partialCallers?: SerializedRenderGraph, projectPath?: string, templateEngine?: TemplateEngine, indentStyle?: "space" | "tab"): string {
    const formatter = this.config?.formatter ?? {}

    return JSON.stringify({
      ...(this.config?.options ?? {}),
      ...(framework !== undefined && { framework }),
      ...(templateEngine !== undefined && { template_engine: templateEngine }),
      ...(partials !== undefined && { partials }),
      ...(partialCallers !== undefined && { partialCallers }),
      ...(projectPath !== undefined && { projectPath }),
      ...(this.config?.configVersion !== undefined && { version: this.config.configVersion }),
      formatter: { ...formatter, ...(indentWidth !== undefined && { indentWidth }), ...(indentStyle !== undefined && { indentStyle }) },
      linter: {
        ...(this.config?.linter ?? {}),
        rules: this.backendRuleConfig(),
      }
    })
  }

  /**
   * Apply autofixes using the native Rust linter backend.
   * @param source - The source code to fix
   * @param context - Optional context for linting
   * @param includeUnsafe - Whether to apply fixes marked as unsafe
   */
  protected autofixWithBackend(source: string, context?: Partial<LintContext>, includeUnsafe: boolean = false): AutofixResult {
    const configJson = this.backendConfigJSON(context?.indentWidth ?? this.config?.formatter?.indentWidth, context?.framework ?? this.config?.framework, context?.partials?.toJSON(), context?.partialCallers?.toJSON(), context?.projectPath, context?.templateEngine ?? this.config?.templateEngine, context?.indentStyle ?? this.config?.formatter?.indentStyle)

    const result = this.herb.autofix(source, configJson, context?.fileName ?? undefined, includeUnsafe)

    const toOffense = (offense: BackendLintOffense): LintOffense => ({
      rule: offense.rule as LintOffense["rule"],
      code: offense.code,
      source: offense.source,
      message: offense.message,
      severity: offense.severity,
      location: offense.location,
      tags: offense.tags,
    })

    return {
      source: result.source,
      fixed: result.fixed.map(toOffense),
      unfixed: result.unfixed.map(toOffense),
    }
  }

  /**
   * Lint source code using the native Rust linter backend.
   * Delegates linting to the compiled Rust linter via the backend FFI.
   * @param source - The source code to lint
   * @param context - Optional context for linting
   */
  protected lintWithBackend(source: string, context?: Partial<LintContext>): LintResult {
    const configJson = this.backendConfigJSON(undefined, context?.framework ?? this.config?.framework, context?.partials?.toJSON(), context?.partialCallers?.toJSON(), context?.projectPath, context?.templateEngine ?? this.config?.templateEngine, context?.indentStyle ?? this.config?.formatter?.indentStyle)

    const fileName = context?.fileName ?? undefined

    const result: BackendLintResult = this.herb.lint(source, configJson, fileName)

    const offenses: LintOffense[] = result.offenses.map(offense => ({
      rule: offense.rule as LintOffense["rule"],
      code: offense.code,
      source: offense.source,
      message: offense.message,
      severity: offense.severity,
      location: offense.location,
      tags: offense.tags,
    }))

    return {
      offenses,
      errors: result.errors,
      warnings: result.warnings,
      info: result.info,
      hints: result.hints,
      ignored: result.ignored,
    }
  }

  /**
   * Lint source code using JavaScript-based Parser/AST, Lexer, and Source rules.
   * This is the fallback when the native Rust linter is not available.
   * @param source - The source code to lint
   * @param context - Optional context for linting (e.g., fileName for distinguishing files vs snippets)
   */
  protected lintWithJavaScript(source: string, context?: Partial<LintContext>): LintResult {
    this.offenses = []
    this.parseCache.clear()

    let ignoredCount = 0
    let wouldBeIgnoredCount = 0

    const deferredRuleNames = new Set([
      "herb-disable-comment-unnecessary",
      "herb-disable-comment-out-of-date",
    ])

    const regularRules = this.rules.filter(ruleClass => !deferredRuleNames.has(ruleClass.ruleName))
    const regularRuleInstances = regularRules.map(ruleClass => ({ ruleClass, rule: new ruleClass() }))
    const framework = context?.framework ?? this.config?.framework

    const [baseParserOptions, ...sharedParserOptions] = this.parseCache.share([
      {},
      ...regularRuleInstances.map(({ ruleClass, rule }) => this.parserOptionsFor(ruleClass, rule, framework)),
    ])

    const parseResult = this.parseCache.get(source, baseParserOptions)

    if (hasLinterIgnoreDirective(parseResult)) {
      return {
        offenses: [],
        errors: 0,
        warnings: 0,
        info: 0,
        hints: 0,
        ignored: 0
      }
    }

    const lexResult = this.herb.lex(source)
    const hasParserErrors = parseResult.recursiveErrors().length > 0
    const sourceLines = source.split("\n")
    const ignoredOffensesByLine = new Map<number, Set<string>>()
    const herbDisableCache = new Map<number, string[]>()
    const herbCounterCache = new Map<string, HerbCounterCacheEntry>()
    const counterDriftByRule = new Map<string, HerbCounterDrift>()
    const incompleteRuleNames = context?.crossFile === false
      ? new Set(this.rules.filter(ruleClass => Linter.needsCrossFileIndexes(ruleClass)).map(ruleClass => ruleClass.ruleName))
      : undefined

    let counterSuppressedCount = 0

    if (hasParserErrors) {
      const hasParserRule = this.findRuleClass("parser-no-errors")

      if (hasParserRule) {
        const rule = new ParserNoErrorsRule()
        const offenses = rule.check(parseResult)

        this.offenses.push(...offenses)
      }
    }

    for (let i = 0; i < sourceLines.length; i++) {
      const line = sourceLines[i]
      const lineNumber = i + 1

      if (line.includes("herb:disable")) {
        const herbDisable = parseHerbDisableLine(line)

        if (herbDisable) {
          herbDisableCache.set(lineNumber, herbDisable.ruleNames)

          for (const entry of herbDisable.fileScopedEntries) {
            if (herbCounterCache.has(entry.name)) continue

            const matchOffset = line.indexOf(herbDisable.match)

            herbCounterCache.set(entry.name, {
              ruleName: entry.name,
              count: entry.count,
              line: lineNumber,
              column: matchOffset + 1,
              raw: herbDisable.match,
              countOffset: entry.countOffset - matchOffset,
              countLength: entry.countLength,
            })
          }
        } else {
          herbDisableCache.set(lineNumber, [])
        }
      }
    }

    context = {
      ...context,
      validRuleNames: this.getAvailableRules().map(ruleClass => ruleClass.ruleName),
      ignoredOffensesByLine,
      counterDriftByRule,
      incompleteRuleNames,
      ignoreCounterComments: context?.ignoreCounterComments,
      indentWidth: context?.indentWidth ?? this.config?.formatter?.indentWidth,
      indentStyle: context?.indentStyle ?? this.config?.formatter?.indentStyle,
      framework,
      templateEngine: context?.templateEngine ?? this.config?.templateEngine,
      environment: context?.environment ?? this.backendEnvironment,
      projectPath: context?.projectPath ?? this.config?.projectPath,
      herb: context?.herb ?? this.herb
    }

    const configuredRuleNames = new Set(this.rules.map(ruleClass => ruleClass.ruleName))
    const availableRuleNames = new Set(this.getAvailableRules().map(ruleClass => ruleClass.ruleName))

    for (const [ruleName, entry] of herbCounterCache) {
      if (entry.count === "all") continue
      if (configuredRuleNames.has(ruleName)) continue
      if (!availableRuleNames.has(ruleName)) continue

      counterDriftByRule.set(ruleName, {
        ruleName,
        expected: entry.count,
        actual: 0,
        line: entry.line,
        column: entry.column,
        raw: entry.raw,
        countOffset: entry.countOffset,
        countLength: entry.countLength,
        measurable: false,
      })
    }

    for (const [index, { ruleClass, rule }] of regularRuleInstances.entries()) {
      const parseResult = this.parseCache.get(source, sharedParserOptions[index])

      if (this.isParserRuleClass(ruleClass)) {
        if (parseResult.recursiveErrors().length > 0 && !ruleClass.consumesParserErrors) continue
      } else if (hasParserErrors) {
        continue
      }

      const unboundOffenses = this.executeRule(ruleClass, rule, parseResult, lexResult, source, context)
      const boundOffenses = this.bindSeverity(unboundOffenses, ruleClass.ruleName)

      const { kept, ignored, wouldBeIgnored } = this.filterOffenses(
        boundOffenses,
        ruleClass.ruleName,
        ignoredOffensesByLine,
        herbDisableCache,
        context?.ignoreDisableComments
      )

      ignoredCount += ignored.length
      wouldBeIgnoredCount += wouldBeIgnored.length

      const { kept: postCounter, suppressed } = this.applyCounterSuppression(
        kept,
        ruleClass.ruleName,
        herbCounterCache,
        context,
      )

      counterSuppressedCount += suppressed.length
      this.offenses.push(...postCounter)
    }

    for (const deferredRuleName of deferredRuleNames) {
      const deferredRuleClass = this.findRuleClass(deferredRuleName)
      if (!deferredRuleClass) continue

      const deferredRule = new deferredRuleClass() as Rule

      if (this.isSourceRuleClass(deferredRuleClass)) {
        const unboundOffenses = (deferredRule as SourceRule).check(source, contextForRule(deferredRuleClass, context))
        const boundOffenses = this.bindSeverity(unboundOffenses, deferredRuleClass.ruleName)
        this.offenses.push(...boundOffenses)
      } else {
        const parserRule = deferredRule as ParserRule
        const deferredParseResult = this.parseCache.get(source, parserRule.parserOptions)
        const unboundOffenses = parserRule.check(deferredParseResult, contextForRule(deferredRuleClass, context))
        const boundOffenses = this.bindSeverity(unboundOffenses, deferredRuleClass.ruleName)
        this.offenses.push(...boundOffenses)
      }
    }

    const finalOffenses = this.offenses

    const errors = finalOffenses.filter(offense => offense.severity === "error").length
    const warnings = finalOffenses.filter(offense => offense.severity === "warning").length
    const info = finalOffenses.filter(offense => offense.severity === "info").length
    const hints = finalOffenses.filter(offense => offense.severity === "hint").length

    const result: LintResult = {
      offenses: finalOffenses,
      errors,
      warnings,
      info,
      hints,
      ignored: ignoredCount
    }

    if (wouldBeIgnoredCount > 0) {
      result.wouldBeIgnored = wouldBeIgnoredCount
    }

    if (counterSuppressedCount > 0) {
      result.counterSuppressed = counterSuppressedCount
    }

    return result
  }

  /**
   * The environment a backend puts the linter in, when it is one that says so.
   *
   * `HerbDOMBackend` parses with the browser, so a tree it produced carries what a DOM carries and
   * not what a template does. Rules that have not said they answer on a rendered page would be
   * reading locations that are not there, whether the markup arrived as a string or as an element.
   */
  protected get backendEnvironment(): Environment | undefined {
    return (this.herb as Partial<{ lintEnvironment: Environment }>).lintEnvironment
  }

  /**
   * Lints what the browser built for a page, after every template behind it has run.
   *
   * Takes anything the DOM calls a node: a `Document`, a `DocumentFragment`, or a single element
   * such as `document.body`. Both the rules that read an AST and the rules that can only be
   * answered against a live DOM run, each one filtered by the environment it declares.
   *
   *     const linter = Linter.from(new HerbDOMBackend())
   *
   *     linter.lintElement(document.body)
   *
   * `lint` accepts the same thing, so `linter.lint(document.body)` reaches here too.
   *
   * An offense comes back carrying the template it was written in whenever the element it points
   * at was stamped, or sits inside a region the engine marked.
   */
  lintElement(root: DOMNodeLike, context?: Partial<LintContext>): LintResult {
    const document = domToAST(root)
    const result = this.lintDocument(document, context)
    const sources = sourcePathsIn(document)
    const elements = domNodesIn(document)

    const offenses = result.offenses.map(offense => {
      const file = sources.get(offense.location)
      const element = elements.get(offense.location)

      if (!file && !element) return offense

      return { ...offense, ...(file ? { file } : {}), ...(element ? { element } : {}) }
    })

    for (const ruleClass of browserRules) {
      const rule = new ruleClass()

      if (!this.appliesTo(rule, context?.environment ?? "browser")) continue

      offenses.push(...this.bindSeverity(rule.check(root, context), ruleClass.ruleName, rule))
    }

    return {
      ...result,
      offenses,
      errors: offenses.filter((offense) => offense.severity === "error").length,
      warnings: offenses.filter((offense) => offense.severity === "warning").length,
      info: offenses.filter((offense) => offense.severity === "info").length,
      hints: offenses.filter((offense) => offense.severity === "hint").length,
    }
  }

  /**
   * Lints a document that did not come from source text.
   *
   * A tree built from a live DOM has no source behind it, so the parts of `lint` that read one are
   * left out: there are no `herb:disable` comments to honour, no lexing, and no autofix. Only
   * parser rules run, and the rules that can only be answered against a live DOM are not among
   * them, so `lintElement` is what a caller holding a DOM wants.
   *
   * Positions are whatever the tree carries. A tree from `domToAST` has the ones its stamps named,
   * and one built by hand has none.
   */
  lintDocument(document: DocumentNode, context?: Partial<LintContext>): LintResult {
    this.offenses = []

    const parseResult = new ParseResult(document, "", [], [], new ParserOptions(), null)

    const fullContext: Partial<LintContext> = {
      ...context,
      validRuleNames: this.getAvailableRules().map(ruleClass => ruleClass.ruleName),
      framework: context?.framework ?? this.config?.framework,
      templateEngine: context?.templateEngine ?? this.config?.templateEngine,
      environment: context?.environment ?? "browser",
      herb: context?.herb ?? this.herb
    }

    for (const ruleClass of this.rules) {
      if (!this.isParserRuleClass(ruleClass)) continue

      const rule = new ruleClass() as ParserRule
      const unboundOffenses = this.executeRule(ruleClass, rule, parseResult, null as unknown as LexResult, "", fullContext)

      this.offenses.push(...this.bindSeverity(unboundOffenses, ruleClass.ruleName))
    }

    const offenses = this.offenses

    return {
      offenses,
      errors: offenses.filter(offense => offense.severity === "error").length,
      warnings: offenses.filter(offense => offense.severity === "warning").length,
      info: offenses.filter(offense => offense.severity === "info").length,
      hints: offenses.filter(offense => offense.severity === "hint").length,
      ignored: 0
    }
  }

  /**
   * Bind severity to unbound offenses based on rule's defaultConfig and user config overrides.
   *
   * Priority:
   * 1. User config severity override (if specified in config)
   * 2. The `all` pseudo rule's severity (if specified in config)
   * 3. Rule's default severity (from defaultConfig.severity)
   *
   * @param unboundOffenses - Array of offenses without severity
   * @param ruleName - Name of the rule that produced the offenses
   * @returns Array of offenses with severity bound
   */
  protected bindSeverity(unboundOffenses: UnboundLintOffense[], ruleName: string, rule?: { defaultConfig?: FullRuleConfig }): LintOffense[] {
    const ruleClass = this.findRuleClass(ruleName)

    if (!ruleClass && !rule) {
      return unboundOffenses.map(offense => ({
        ...offense,
        rule: offense.rule || ruleName as LinterRule,
        code: offense.code || ruleName,
        severity: "error" as const
      }))
    }

    const ruleInstance = rule ?? new ruleClass!()
    const defaultSeverityConfig = ruleInstance.defaultConfig?.severity ?? DEFAULT_RULE_CONFIG.severity

    const userRuleConfig = this.config?.linter?.rules?.[ruleName]
    const allSeverityConfig = this.config?.linter?.rules?.[ALL_RULES_KEY]?.severity
    const severityConfig = userRuleConfig?.severity ?? allSeverityConfig ?? defaultSeverityConfig
    const severity = resolveSeverity(severityConfig, this.mode)

    return unboundOffenses.map(offense => ({
      ...offense,
      rule: offense.rule || ruleName as LinterRule,
      code: offense.code || ruleName,
      severity: offense.severity ?? severity
    }))
  }

  /**
   * Automatically fix offenses in the source code.
   * Uses AST mutation for parser rules and token mutation for lexer rules.
   * @param source - The source code to fix
   * @param context - Optional context for linting (e.g., fileName)
   * @param offensesToFix - Optional array of specific offenses to fix. If not provided, all fixable offenses will be fixed.
   *   When a parser rule fix changes the source, the changed source is linted again for the source rules in this array,
   *   and every offense those rules report on it is fixed, including offenses that weren't passed in.
   * @param options - Options for autofix behavior
   * @param options.includeUnsafe - If true, also apply unsafe fixes (rules with unsafeAutocorrectable = true)
   * @returns AutofixResult containing the corrected source and lists of fixed/unfixed offenses
   */
  autofix(source: string, context?: Partial<LintContext>, offensesToFix?: LintOffense[], options?: { includeUnsafe?: boolean }): AutofixResult {
    this.parseCache.clear()

    const includeUnsafe = options?.includeUnsafe ?? false

    if (this.useNativeBackend && offensesToFix === undefined) {
      return this.autofixWithBackend(source, context, includeUnsafe)
    }

    context = {
      ...context,
      indentWidth: context?.indentWidth ?? this.config?.formatter?.indentWidth,
      indentStyle: context?.indentStyle ?? this.config?.formatter?.indentStyle,
      framework: context?.framework ?? this.config?.framework,
      templateEngine: context?.templateEngine ?? this.config?.templateEngine,
      herb: context?.herb ?? this.herb
    }

    const lintResult = offensesToFix ? { offenses: offensesToFix } : this.lint(source, context)

    const parserOffenses: LintOffense[] = []
    const lexerOffenses: LintOffense[] = []
    let sourceOffenses: LintOffense[] = []

    for (const offense of lintResult.offenses) {
      const ruleClass = this.findRuleClass(offense.rule)

      if (!ruleClass) continue

      if (this.isLexerRuleClass(ruleClass)) {
        lexerOffenses.push(offense)
      } else if (this.isSourceRuleClass(ruleClass)) {
        sourceOffenses.push(offense)
      } else {
        parserOffenses.push(offense)
      }
    }

    let currentSource = source
    const fixed: LintOffense[] = []
    const unfixed: LintOffense[] = []

    if (parserOffenses.length > 0) {
      const parseResult = this.parseCache.get(currentSource)
      let needsReindent = false

      for (const offense of parserOffenses) {
        const ruleClass = this.findRuleClass(offense.rule)

        if (!ruleClass) {
          unfixed.push(offense)

          continue
        }

        const rule = new ruleClass() as ParserRule
        const isUnsafe = (ruleClass as any).unsafeAutocorrectable === true || offense.autofixContext?.unsafe === true

        if (!rule.autofix) {
          unfixed.push(offense)

          continue
        }

        if (isUnsafe && !includeUnsafe) {
          unfixed.push(offense)

          continue
        }

        if (offense.autofixContext) {
          const originalNodeType = offense.autofixContext.nodeType ?? offense.autofixContext.node.type
          const location: Location = offense.autofixContext.node.location ? Location.from(offense.autofixContext.node.location) : offense.location

          const freshNode = findNodeByLocation(
            parseResult.value,
            location,
            (node) => node.type === originalNodeType
          )

          if (freshNode) {
            offense.autofixContext.node = freshNode
          } else {
            unfixed.push(offense)

            continue
          }
        }

        const fixedResult = rule.autofix(offense, parseResult, contextForRule(ruleClass, context))

        if (fixedResult) {
          fixed.push(offense)

          if (this.isParserRuleClass(ruleClass) && ruleClass.reindentAfterAutofix === true) {
            needsReindent = true
          }
        } else {
          unfixed.push(offense)
        }
      }

      if (fixed.length > 0) {
        if (needsReindent) {
          currentSource = new IndentPrinter().print(parseResult.value)
        } else {
          currentSource = new IdentityPrinter().print(parseResult.value)
        }
      }
    }

    if (sourceOffenses.length > 0 && currentSource !== source) {
      const sourceRuleNames = new Set(sourceOffenses.map(offense => offense.rule))

      sourceOffenses = this.lint(currentSource, context).offenses.filter(offense => sourceRuleNames.has(offense.rule))
    }

    if (sourceOffenses.length > 0) {
      const sortedSourceOffenses = sourceOffenses.sort((a, b) => {
        if (a.location.start.line !== b.location.start.line) {
          return b.location.start.line - a.location.start.line
        }

        return b.location.start.column - a.location.start.column
      })

      for (const offense of sortedSourceOffenses) {
        const ruleClass = this.findRuleClass(offense.rule)

        if (!ruleClass) {
          unfixed.push(offense)
          continue
        }

        const rule = new ruleClass() as SourceRule
        const isUnsafe = (ruleClass as any).unsafeAutocorrectable === true || offense.autofixContext?.unsafe === true

        if (!rule.autofix) {
          unfixed.push(offense)
          continue
        }

        if (isUnsafe && !includeUnsafe) {
          unfixed.push(offense)
          continue
        }

        const correctedSource = rule.autofix(offense, currentSource, contextForRule(ruleClass, context))

        if (correctedSource) {
          currentSource = correctedSource
          fixed.push(offense)
        } else {
          unfixed.push(offense)
        }
      }
    }

    return {
      source: currentSource,
      fixed,
      unfixed
    }
  }

  /**
   * Rewrite or delete the count/`all` portion of file-scoped
   * `<%# herb:disable rule N %>` entries so every declared count matches
   * reality for this file.
   *
   * Bulk-adoption entrypoint for `--update-disable-counts`, the analogue of
   * `erb_lint -a` for counter-style disable entries. Modelled on
   * `--disable-failing`: we run a lint pass with `ignoreCounterComments: true`
   * to get true offense counts per rule, then reconcile the source
   * line-by-line.
   *
   * Deliberately independent of `--fix`; per spec, `--fix` fixes code and
   * would silently mask new violations if it also rewrote counts.
   *
   * `all` entries are left alone — they intentionally waive drift tracking.
   *
   * @returns { source, updated } where `updated` reports how many entries
   * were inserted, rewritten, or deleted.
   */
  updateCounters(source: string, context?: Partial<LintContext>): { source: string, inserted: number, rewritten: number, deleted: number } {
    const lines = source.split("\n")

    interface ExistingEntry {
      line: number
      raw: string
      count: number
      countRaw: string
    }

    const existing = new Map<string, ExistingEntry>()
    const knownRuleNames = new Set(this.rules.map(ruleClass => ruleClass.ruleName))

    for (let i = 0; i < lines.length; i++) {
      const parsed = parseHerbDisableLine(lines[i])
      if (!parsed) continue

      for (const entry of parsed.fileScopedEntries) {
        if (entry.count === "all") continue // `all` opts out of drift updates
        if (!knownRuleNames.has(entry.name)) continue // unmeasurable — do not touch
        if (existing.has(entry.name)) continue // duplicates handled by dedicated rule

        existing.set(entry.name, {
          line: i + 1,
          raw: parsed.match,
          count: entry.count,
          countRaw: entry.countRaw,
        })
      }
    }

    if (existing.size === 0) {
      return { source, inserted: 0, rewritten: 0, deleted: 0 }
    }

    const result = this.lint(source, { ...context, ignoreCounterComments: true })
    const actualByRule = new Map<string, number>()

    for (const ruleName of existing.keys()) {
      actualByRule.set(ruleName, 0)
    }

    for (const offense of result.offenses) {
      if (!existing.has(offense.rule)) {
        continue
      }

      actualByRule.set(offense.rule, (actualByRule.get(offense.rule) || 0) + 1)
    }

    let rewritten = 0
    let deleted = 0

    const rewriteOps: Array<{ line: number, ruleName: string, oldRaw: string, newRaw: string }> = []
    const deleteOps: Array<{ line: number, ruleName: string, oldRaw: string }> = []

    for (const [ruleName, current] of existing) {
      const actual = actualByRule.get(ruleName) || 0

      if (actual === 0) {
        deleteOps.push({ line: current.line, ruleName, oldRaw: current.raw })
        deleted++

        continue
      }

      if (actual === current.count) continue

      const pattern = new RegExp(`(\\b${ruleName}\\s+)${current.countRaw}\\b`)
      const newRaw = current.raw.replace(pattern, `$1${actual}`)

      if (newRaw !== current.raw) {
        rewriteOps.push({ line: current.line, ruleName, oldRaw: current.raw, newRaw })
        rewritten++
      }
    }

    for (const op of rewriteOps) {
      const idx = op.line - 1
      lines[idx] = lines[idx].replace(op.oldRaw, op.newRaw)
    }

    for (const op of [...deleteOps].sort((a, b) => b.line - a.line)) {
      const index = op.line - 1
      const original = lines[index]
      const parsed = parseHerbDisableLine(original)
      if (!parsed) continue

      const remaining = parsed.ruleNameDetails.length +
        parsed.fileScopedEntries.filter(e => e.name !== op.ruleName).length

      if (remaining === 0) {
        const stripped = original.replace(parsed.match, "").replace(/[ \t]+$/, "")

        if (stripped.trim().length === 0) {
          lines.splice(index, 1)
        } else {
          lines[index] = stripped
        }
      } else {
        const entry = parsed.fileScopedEntries.find(e => e.name === op.ruleName)
        if (!entry) continue

        const kept: string[] = []

        for (const detail of parsed.ruleNameDetails) {
          kept.push(detail.name)
        }

        for (const fileEntry of parsed.fileScopedEntries) {
          if (fileEntry.name === op.ruleName) {
            continue
          }

          kept.push(`${fileEntry.name} ${fileEntry.countRaw}`)
        }

        const newRulesString = kept.join(", ")
        const newRaw = parsed.match.replace(parsed.rulesString, newRulesString)

        lines[index] = original.replace(parsed.match, newRaw)
      }
    }

    return { source: lines.join("\n"), inserted: 0, rewritten, deleted }
  }
}
