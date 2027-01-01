import path from "path"
import picomatch from "picomatch"
import packageJson from "../package.json"
import configTemplate from "./config-template.yml"
import defaultsYaml from "../../../../lib/herb/defaults.yml"

import { stringify, parse, parseDocument, isAlias, isMap, isNode, isScalar, visit, Pair, Scalar, YAMLMap } from "yaml"
import { semverGreaterThan } from "@herb-tools/core"

import type { Document } from "yaml"
import type { ParseOptions } from "@herb-tools/core"
import { promises as fs, accessSync, readFileSync, readdirSync, realpathSync, statSync } from "fs"
import { fromZodError } from "zod-validation-error"
import { deepMerge, isObject } from "./merge.js"

import { ZodError, z } from "zod"
import { HerbConfigSchema } from "./config-schema.js"

import type { FrameworkSchema, EnvironmentSchema, TemplateEngineSchema } from "./config-schema.js"

import type { DiagnosticSeverity } from "@herb-tools/core"

const DEFAULT_VERSION = packageJson.version
const PARSED_DEFAULTS = parse(defaultsYaml) as Omit<HerbConfig, 'version'>

const GLOB_CHARACTERS = /[*?[\]{}()|]/
const TEMPLATE_FORMAT = /(?:\.(?!erb$)[^./]+)?(\.erb)?$/i
const PLAIN_TEMPLATE_NAME = /^[^.]+\.erb$/
const PLAIN_TEMPLATE_PATTERN = "+([^.]).erb"
const UNKNOWN_TEMPLATE_FORMAT = ".herb-unknown-format"
const XML_TEMPLATE_PATTERNS = ["**/*.xml.erb", "**/*.xml+*.erb"]

export interface EnableRulesResult {
  enabled: string[]
  alreadyEnabled: string[]
  aliasedTargets: string[]
  created: boolean
}

export interface DisableRulesResult {
  disabled: string[]
  alreadyDisabled: string[]
  aliasedTargets: string[]
  created: boolean
}

/**
 * The preferences an editor owns rather than the project. Whether the linter
 * runs is a decision a team makes in `.herb.yml`, but whether fixes apply on
 * save, or how far apart two tags have to be before a hint appears, is nobody's
 * business but the person typing.
 *
 * They live here so that an editor integration can read them without depending
 * on the language server, which would pull the whole server into its bundle.
 */
export interface PersonalHerbSettings {
  trace?: {
    server?: string
  }
  linter?: {
    enabled?: boolean
    fixOnSave?: boolean
  }
  formatter?: {
    enabled?: boolean
    indentWidth?: number
    indentStyle?: "space" | "tab"
    maxLineLength?: number
  }
  inlayHints?: {
    enabled?: boolean
    minimumLines?: number
    maximumClasses?: number
  }
  runtimeReports?: {
    inlayHints?: boolean
  }
}

export const defaultPersonalSettings: PersonalHerbSettings = {
  linter: {
    enabled: PARSED_DEFAULTS.linter?.enabled ?? true,
    fixOnSave: true
  },
  formatter: {
    enabled: PARSED_DEFAULTS.formatter?.enabled ?? false,
    indentWidth: PARSED_DEFAULTS.formatter?.indentWidth ?? 2,
    indentStyle: PARSED_DEFAULTS.formatter?.indentStyle ?? "space",
    maxLineLength: PARSED_DEFAULTS.formatter?.maxLineLength ?? 80
  },
  inlayHints: {
    enabled: true,
    minimumLines: 10,
    maximumClasses: 2
  },
  runtimeReports: {
    inlayHints: true
  }
}

export interface ConfigValidationError {
  message: string
  path: (string | number | symbol)[]
  code: string
  line?: number
  column?: number
  severity?: 'error' | 'warning'
}

export type FilesConfig = {
  include?: string[]
  exclude?: string[]
}

export type ParserConfig = {
  erb_openers?: string[]
  ruby_version?: string | number
}

import { resolveSeverity, ALL_RULES_KEY } from "./config-schema.js"

import type { SeverityConfig, LinterMode } from "./config-schema.js"

export { resolveSeverity, ALL_RULES_KEY }

export type { SeverityConfig, LinterMode }

export type RuleConfig = {
  enabled?: boolean
  severity?: SeverityConfig
  frameworks?: Framework[]
  autoCorrect?: boolean
  include?: string[]
  only?: string[]
  exclude?: string[]
  environments?: Environment[]
}

export type LinterConfig = {
  enabled?: boolean
  failLevel?: DiagnosticSeverity
  logLevel?: DiagnosticSeverity
  include?: string[]
  exclude?: string[]
  rules?: Record<string, RuleConfig>
}

export type FormatterConfig = {
  enabled?: boolean
  include?: string[]
  exclude?: string[]
  indentWidth?: number
  indentStyle?: "space" | "tab"
  maxLineLength?: number
  rewriter?: {
    pre?: string[]
    post?: string[]
  }
}

export type EngineConfig = Record<string, unknown>

export type HerbConfigOptions = {
  framework?: Framework
  template_engine?: TemplateEngine
  files?: FilesConfig
  parser?: ParserConfig
  engine?: EngineConfig
  linter?: LinterConfig
  formatter?: FormatterConfig
}

export type Framework = z.infer<typeof FrameworkSchema>
export type Environment = z.infer<typeof EnvironmentSchema>
export type TemplateEngine = z.infer<typeof TemplateEngineSchema>

export type HerbConfig = HerbConfigOptions & {
  version: string
}

export type LoadOptions = {
  silent?: boolean
  quiet?: boolean
  version?: string
  createIfMissing?: boolean
  exitOnError?: boolean
}

export type FromObjectOptions = {
  projectPath?: string
  version?: string
  configVersion?: string
}

export const ANCHOR_DEFINITION_PREFIX = "x-"

/**
 * YAML reads an unquoted version such as `3.4` as a number, and `4.0` as `4`.
 */
function normalizeRubyVersion(version: string | number): string {
  return Number.isInteger(version) ? `${version}.0` : String(version)
}

/**
 * Remove top-level keys that only exist to hold YAML anchors.
 *
 * Anchors have to be declared somewhere before they can be aliased. Keys
 * prefixed with `x-` are reserved for that and are not validated as config:
 *
 * ```yaml
 * x-defaults: &defaults
 *   enabled: false
 *
 * formatter:
 *   <<: *defaults
 * ```
 */
function stripAnchorDefinitions(parsed: any): any {
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return parsed
  }

  for (const key of Object.keys(parsed)) {
    if (key.startsWith(ANCHOR_DEFINITION_PREFIX)) {
      delete parsed[key]
    }
  }

  return parsed
}

export class Config {
  static configPath = ".herb.yml"

  static misnamedConfigPaths = [".herb.yaml", "herb.yml", "herb.yaml"]

  private static PROJECT_INDICATORS = [
    '.git',
    '.herb',
    '.herb.yml',
    'Gemfile',
    'package.json',
    'Rakefile',
    'README.md',
    '*.gemspec',
    'config/application.rb'
  ]

  public readonly path: string
  public config: HerbConfig
  public readonly configVersion: string | undefined

  constructor(projectPath: string, config: HerbConfig, configVersion?: string, configPath: string = Config.configPathFromProjectPath(projectPath)) {
    this.path = configPath
    this.config = config
    this.configVersion = configVersion
  }

  get projectPath(): string {
    return path.dirname(this.path)
  }

  get version(): string {
    return this.config.version
  }

  get options(): HerbConfigOptions {
    return {
      framework: this.config.framework,
      files: this.config.files,
      parser: this.config.parser,
      linter: this.config.linter,
      formatter: this.config.formatter
    }
  }

  get framework() {
    return this.config.framework
  }

  get templateEngine() {
    return this.config.template_engine
  }

  get parser() {
    return this.config.parser
  }

  get parserOptions(): ParseOptions {
    const options: ParseOptions = {}
    const erbOpeners = this.config.parser?.erb_openers
    const rubyVersion = this.config.parser?.ruby_version

    if (erbOpeners) options.erb_openers = erbOpeners
    if (rubyVersion) options.ruby_version = normalizeRubyVersion(rubyVersion)

    return options
  }

  get linter() {
    return this.config.linter
  }

  get formatter() {
    return this.config.formatter
  }

  public toJSON() {
    return JSON.stringify(this.config, null, "  ")
  }

  /**
   * Check if the linter is enabled.
   * @returns true if linter is enabled (default), false if explicitly disabled
   */
  public get isLinterEnabled(): boolean {
    return this.config.linter?.enabled ?? Config.getDefaultConfig().linter?.enabled ?? true
  }

  /**
   * Check if the formatter is enabled.
   * @returns true if formatter is explicitly enabled, false otherwise (default)
   */
  public get isFormatterEnabled(): boolean {
    return this.config.formatter?.enabled ?? Config.getDefaultConfig().formatter?.enabled ?? false
  }

  /**
   * The default `enabled` state for rules that aren't explicitly configured,
   * set via the `all` pseudo rule in `linter.rules`.
   *
   * `false` disables every rule that isn't explicitly listed, `true` enables
   * every rule that isn't explicitly listed (including rules that are off by
   * default). Returns `undefined` when `all` isn't configured, in which case
   * each rule falls back to its own default.
   *
   * @returns The configured default, or undefined when `all` isn't configured
   */
  public get defaultRuleEnabled(): boolean | undefined {
    return this.config.linter?.rules?.[ALL_RULES_KEY]?.enabled
  }

  /**
   * Check if a specific rule is disabled.
   *
   * A rule that appears in `linter.rules` is disabled only when it sets
   * `enabled: false`. A rule that doesn't appear falls back to the `all`
   * pseudo rule, if configured.
   *
   * @param ruleName - The name of the rule to check
   * @returns true if the rule is disabled, false otherwise
   */
  public isRuleDisabled(ruleName: string): boolean {
    const ruleConfig = this.config.linter?.rules?.[ruleName]

    if (ruleConfig !== undefined) {
      return ruleConfig.enabled === false
    }

    return this.defaultRuleEnabled === false
  }

  /**
   * Check if a specific rule is enabled.
   * @param ruleName - The name of the rule to check
   * @returns true if the rule is enabled, false otherwise
   */
  public isRuleEnabled(ruleName: string): boolean {
    return !this.isRuleDisabled(ruleName)
  }

  /**
   * Get the files configuration for a specific tool.
   * Both include and exclude patterns are additive:
   * - Include: defaults + files.include + tool.include
   * - Exclude: defaults + files.exclude + tool.exclude
   * @param tool - The tool to get files config for ('linter' or 'formatter')
   * @returns The merged files configuration
   */
  public getFilesConfigForTool(tool: 'linter' | 'formatter'): FilesConfig {
    const toolConfig = tool === 'linter' ? this.config.linter : this.config.formatter
    const topLevelFiles = this.config.files || {}

    const topLevelInclude = topLevelFiles.include || []
    const toolInclude = toolConfig?.include || []
    const include = [...topLevelInclude, ...toolInclude]

    const topLevelExclude = topLevelFiles.exclude || []
    const toolExclude = toolConfig?.exclude || []
    const exclude = [...topLevelExclude, ...toolExclude]

    return {
      include,
      exclude
    }
  }

  /**
   * Get the files configuration for the linter.
   * Linter-specific file config takes precedence over top-level config.
   * @returns The merged files configuration for linter
   */
  public get filesConfigForLinter(): FilesConfig {
    return this.getFilesConfigForTool('linter')
  }

  /**
   * Get the files configuration for the formatter.
   * Formatter-specific file config takes precedence over top-level config.
   * @returns The merged files configuration for formatter
   */
  public get filesConfigForFormatter(): FilesConfig {
    return this.getFilesConfigForTool('formatter')
  }

  /**
   * Find files for a specific tool based on its configuration.
   * Uses include patterns from config, applies exclude patterns. An include pattern that is
   * more specific than an exclude pattern wins over it, see {@link isEnabledForPath}.
   *
   * Inside the project the patterns stay relative to the project, so a search that starts in a
   * subdirectory finds exactly the files of that directory a search from the project root would.
   * The default exclude patterns also apply relative to that directory, so the `node_modules` of a
   * nested package is left out. A directory outside of the project anchors the patterns itself.
   * @param tool - The tool to find files for ('linter' or 'formatter')
   * @param cwd - The directory to search in (defaults to project path)
   * @returns Promise resolving to array of absolute file paths
   */
  public async findFilesForTool(tool: 'linter' | 'formatter', cwd?: string): Promise<string[]> {
    const searchDirectory = path.resolve(cwd || this.projectPath)
    const scope = this.scopeWithinProject(searchDirectory)
    const anchor = this.searchAnchor(searchDirectory)
    const { include, negated } = this.includePatternsForTool(tool, anchor)

    if (include.length === 0) {
      return []
    }

    const excludePatterns = this.excludePatternsForSearch(tool, searchDirectory, anchor)

    const searchPatterns = scope
      ? [...new Set(include.flatMap(pattern => Config.includePatternWithin(pattern, scope) ?? []))]
      : include

    if (searchPatterns.length === 0) {
      return []
    }

    const { glob } = await import("tinyglobby")

    const files = await glob(searchPatterns, {
      cwd: searchDirectory,
      absolute: true,
      ignore: Config.patternsWithin([...Config.prunablePatterns(excludePatterns, include), ...negated], scope)
    })

    const isIncluded = scope ? picomatch(Config.withExpandedDirectories(include)) : () => true
    const isNegated = Config.excludedPathMatcher(Config.withDirectoryPatterns(negated))
    const isExcluded = Config.excludedPathMatcher(Config.withDirectoryPatterns(excludePatterns), include)

    return files.filter(file => {
      const relative = Config.relativeFromAnchor(anchor, file) ?? Config.toPosixPath(path.relative(anchor, file))

      return isIncluded(relative) && !Config.matchesFromAnchor(isNegated, anchor, file) && !Config.matchesFromAnchor(isExcluded, anchor, file)
    }).sort()
  }

  /**
   * Find the files a glob pattern matches that a tool doesn't exclude, see {@link isPathExcludedForTool}.
   * Unlike {@link findFilesForTool}, the include patterns don't limit the result. The exclude patterns
   * are matched like in {@link findFilesForTool}, against the project or a directory outside of it.
   * @param tool - The tool to find files for ('linter' or 'formatter')
   * @param pattern - The glob pattern, relative to `cwd`
   * @param cwd - The directory to match the pattern from (defaults to the working directory)
   * @param options - Pass `includeOverrides: false` for a tool that borrows another tool's patterns, so its include patterns don't opt excluded files back in
   * @returns Promise resolving to the matching file paths, relative to `cwd`
   */
  public async globFilesForTool(tool: 'linter' | 'formatter', pattern: string, cwd: string = process.cwd(), options: { includeOverrides?: boolean } = {}): Promise<string[]> {
    const searchDirectory = path.resolve(cwd)
    const anchor = this.searchAnchor(searchDirectory)
    const include = options.includeOverrides === false ? [] : this.includePatternsForTool(tool, anchor).include
    const excludePatterns = this.excludePatternsForSearch(tool, searchDirectory, anchor)
    const scope = this.scopeWithinProject(searchDirectory)

    const { glob } = await import("tinyglobby")

    const files = await glob(pattern, {
      cwd: searchDirectory,
      ignore: Config.patternsWithin(Config.prunablePatterns(excludePatterns, include), scope)
    })

    const isExcluded = Config.excludedPathMatcher(Config.withDirectoryPatterns(excludePatterns), include)

    return files.filter(file => !Config.matchesFromAnchor(isExcluded, anchor, path.resolve(searchDirectory, file)))
  }

  /**
   * Check if a tool's exclude patterns leave out a file, matched like in {@link findFilesForTool}, against the project
   * or a search directory outside of it. Independent of whether the tool is enabled, so it also answers for a forced run.
   * An exclude pattern that matches a directory, such as `mail`, `mail/` or `mail*`, leaves out its files too.
   * @param filePath - An absolute path, or a path relative to the working directory
   * @param tool - The tool to check ('linter' or 'formatter')
   * @param searchDirectory - The directory a search for the file started in, whose default excludes apply as well
   * @param options - Pass `includeOverrides: false` for a tool that borrows another tool's patterns, so its include patterns don't opt excluded files back in
   * @returns true if the file is excluded
   */
  public isPathExcludedForTool(filePath: string, tool: 'linter' | 'formatter', searchDirectory: string = this.projectPath, options: { includeOverrides?: boolean } = {}): boolean {
    const absolutePath = path.resolve(filePath)
    const resolvedSearchDirectory = path.resolve(searchDirectory)
    const anchor = this.searchAnchor(resolvedSearchDirectory)
    const include = options.includeOverrides === false ? [] : this.includePatternsForTool(tool, anchor).include
    const excludePatterns = Config.withDirectoryPatterns(this.excludePatternsForSearch(tool, resolvedSearchDirectory, anchor))

    return Config.matchesFromAnchor(Config.excludedPathMatcher(excludePatterns, include), anchor, absolutePath)
  }

  /**
   * Match a file by its path relative to the anchor. A file written outside of the anchor is matched with its symbolic
   * links resolved, and by its absolute path as well, because absolute patterns for paths outside of the anchor stay
   * absolute, see {@link relativePattern}.
   * @param matches - The check for a path
   * @param anchor - The directory the patterns are matched against
   * @param absolutePath - The absolute path of the file
   * @returns true if the check matches the file
   */
  private static matchesFromAnchor(matches: (filePath: string) => boolean, anchor: string, absolutePath: string): boolean {
    const relative = Config.relativeWithin(anchor, absolutePath)

    if (relative !== undefined) {
      return matches(relative)
    }

    const resolved = Config.relativeWithin(Config.realPath(anchor), Config.realPath(absolutePath))

    return (resolved !== undefined && matches(resolved)) || matches(Config.toPosixPath(path.relative(anchor, absolutePath))) || matches(Config.toPosixPath(absolutePath))
  }

  /**
   * Split a tool's include patterns into the ones that select files and the negated ones that leave files out.
   * @param tool - The tool to get the patterns for
   * @param anchor - The directory the patterns are matched against, see {@link relativePattern}
   * @returns The selecting patterns, and the negated patterns without their `!`
   */
  private includePatternsForTool(tool: 'linter' | 'formatter', anchor: string): { include: string[], negated: string[] } {
    const patterns = this.getFilesConfigForTool(tool).include || []
    const isNegated = (pattern: string) => /^!(?!\()/.test(pattern)
    const anchorPaths = this.anchorPaths(anchor)

    return {
      include: patterns.filter(pattern => !isNegated(pattern)).map(pattern => Config.relativePattern(pattern, anchorPaths)),
      negated: patterns.filter(isNegated).map(pattern => Config.relativePattern(pattern.slice(1), anchorPaths))
    }
  }

  /**
   * The ways an anchor can be written in a pattern. The project is also written as configured and with its symbolic links resolved.
   * @param anchor - The directory the patterns are matched against
   * @returns The absolute paths that name the anchor
   */
  private anchorPaths(anchor: string): string[] {
    const projectPaths = [path.resolve(this.projectPath), Config.realPath(path.resolve(this.projectPath))]

    return [...new Set(projectPaths.includes(anchor) ? [anchor, ...projectPaths] : [anchor])]
  }

  /**
   * The directory a search matches the patterns against: the project, or the search directory when it's outside of the project.
   * @param searchDirectory - The absolute directory the search starts in
   * @returns The absolute directory
   */
  private searchAnchor(searchDirectory: string): string {
    return this.projectWithin(searchDirectory)?.projectPath ?? searchDirectory
  }

  /**
   * Find the project around a directory, comparing the paths with their symbolic links resolved when they differ only in those.
   * @param directory - An absolute directory
   * @returns The project path and the directory, both written the same way, or undefined when the directory is outside of the project
   */
  private projectWithin(directory: string): { projectPath: string, directory: string } | undefined {
    const projectPath = path.resolve(this.projectPath)

    if (Config.relativeWithin(projectPath, directory) !== undefined) {
      return { projectPath, directory }
    }

    const realProjectPath = Config.realPath(projectPath)
    const realDirectory = Config.realPath(directory)

    return Config.relativeWithin(realProjectPath, realDirectory) === undefined ? undefined : { projectPath: realProjectPath, directory: realDirectory }
  }

  /**
   * The path of a file or directory relative to a directory that contains it.
   * @param directory - An absolute directory
   * @param filePath - An absolute path
   * @returns The relative path with forward slashes, empty for the directory itself, undefined outside of it
   */
  private static relativeWithin(directory: string, filePath: string): string | undefined {
    const relative = path.relative(directory, filePath)

    if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      return undefined
    }

    return Config.toPosixPath(relative)
  }

  /**
   * The path of a file relative to the anchor, compared with symbolic links resolved when only those put it outside.
   * @param anchor - The directory the patterns are matched against
   * @param absolutePath - The absolute path of the file
   * @returns The relative path with forward slashes, or undefined when the file is outside of the anchor
   */
  private static relativeFromAnchor(anchor: string, absolutePath: string): string | undefined {
    return Config.relativeWithin(anchor, absolutePath) ?? Config.relativeWithin(Config.realPath(anchor), Config.realPath(absolutePath))
  }

  /**
   * Resolve the symbolic links in a path.
   * @param filePath - An absolute path
   * @returns The path without symbolic links, or the path itself when it doesn't exist
   */
  private static realPath(filePath: string): string {
    try {
      return realpathSync.native(filePath)
    } catch {
      return filePath
    }
  }

  /**
   * Write a pattern relative to the directory it's matched against, like the paths it's matched with.
   * A leading `./` is dropped, and an absolute pattern for a path in that directory becomes relative to it.
   * @param pattern - The pattern
   * @param anchorPaths - The absolute paths that name the directory the pattern is matched against, see {@link anchorPaths}
   * @returns The pattern relative to the directory, or absolute when it's outside of it
   */
  private static relativePattern(pattern: string, anchorPaths: string[]): string {
    const relativeToCurrent = pattern.replace(/^(?:\.\/)+/, "")

    if (!path.isAbsolute(relativeToCurrent)) {
      return relativeToCurrent
    }

    const relative = anchorPaths.map(anchorPath => Config.relativeWithin(anchorPath, relativeToCurrent)).find(Boolean)

    return relative ?? relativeToCurrent
  }

  /**
   * The exclude patterns for a search, relative to the project. A search in a subdirectory of the
   * project also leaves out what the default exclude patterns match relative to that directory.
   * @param tool - The tool to get the patterns for
   * @param searchDirectory - The absolute directory the search starts in
   * @param anchor - The directory the patterns are matched against, see {@link relativePattern}
   * @returns The exclude patterns
   */
  private excludePatternsForSearch(tool: 'linter' | 'formatter', searchDirectory: string, anchor: string): string[] {
    const anchorPaths = this.anchorPaths(anchor)
    const namesAnchor = (pattern: string) => path.isAbsolute(pattern) && anchorPaths.includes(path.resolve(pattern))

    const excludePatterns = (this.getFilesConfigForTool(tool).exclude || [])
      .map(pattern => namesAnchor(pattern) ? "**" : Config.relativePattern(pattern, anchorPaths))
    const scope = this.scopeWithinProject(searchDirectory)

    if (!scope) {
      return excludePatterns
    }

    const nestedDefaults = (PARSED_DEFAULTS.files?.exclude || [])
      .filter(pattern => Config.literalPrefixSegments(pattern).length > 0)
      .map(pattern => path.posix.join(Config.escapeGlob(scope), pattern))

    return [...excludePatterns, ...nestedDefaults]
  }

  /**
   * The path of a directory relative to the project.
   * @param directory - An absolute directory
   * @returns The relative path with forward slashes, empty for the project itself, undefined outside of the project
   */
  private scopeWithinProject(directory: string): string | undefined {
    const project = this.projectWithin(directory)

    return project && Config.relativeWithin(project.projectPath, project.directory)
  }

  /**
   * The exclude patterns a search can prune right away, because no include pattern opts anything they match back in.
   * @param excludePatterns - The exclude patterns
   * @param includePatterns - The include patterns that may override them
   * @returns The exclude patterns no include pattern overrides
   */
  private static prunablePatterns(excludePatterns: string[], includePatterns: string[]): string[] {
    return excludePatterns.filter(excludePattern => (
      !includePatterns.some(includePattern => Config.includeOverridesExclude(includePattern, excludePattern))
    ))
  }

  /**
   * Rewrite project-relative patterns relative to a subdirectory, keeping only the ones that are
   * certain to match the same files there. The others are left to the check after the search.
   * @param patterns - Patterns relative to the project
   * @param scope - The subdirectory relative to the project, empty or undefined to keep the patterns as they are
   * @returns The patterns relative to the subdirectory
   */
  private static patternsWithin(patterns: string[], scope: string | undefined): string[] {
    if (!scope) {
      return patterns
    }

    return patterns.flatMap(pattern => {
      const rewritten = Config.patternBelowScope(pattern, scope)

      if (rewritten !== undefined) return [rewritten]
      if (pattern.startsWith("**/")) return [pattern]

      return []
    })
  }

  /**
   * The rest of a pattern that starts with the path of a subdirectory, written as it is or with its glob characters escaped.
   * @param pattern - A pattern relative to the project
   * @param scope - The subdirectory relative to the project
   * @returns The rest of the pattern, relative to the subdirectory, or undefined when the pattern doesn't start with it
   */
  private static patternBelowScope(pattern: string, scope: string): string | undefined {
    const prefix = [scope, Config.escapeGlob(scope)].find(prefix => pattern.startsWith(`${prefix}/`))

    return prefix === undefined ? undefined : pattern.slice(prefix.length + 1)
  }

  /**
   * Escape the glob characters in a path, so a pattern matches it literally.
   * @param literalPath - The path
   * @returns The path with a backslash before each glob character
   */
  private static escapeGlob(literalPath: string): string {
    return literalPath.replace(/[*?[\]{}()|!@+\\]/g, "\\$&")
  }

  /**
   * Rewrite a project-relative include pattern into a search pattern for a subdirectory. The search may
   * find more than the pattern matches, the include patterns are checked against each file afterwards.
   * @param pattern - The include pattern, relative to the project
   * @param scope - The subdirectory relative to the project
   * @returns The search pattern relative to the subdirectory, or undefined when the pattern can't match anything in it
   */
  private static includePatternWithin(includePattern: string, scope: string): string | undefined {
    const pattern = includePattern.replace(/\/+$/, "")
    const rewritten = Config.patternBelowScope(pattern, scope)

    if (rewritten !== undefined) {
      return rewritten
    }

    const scopeSegments = scope.split("/")
    const patternSegments = pattern.split("/")
    const prefix = Config.literalPrefixSegments(pattern)

    if (!prefix.every((segment, index) => index >= scopeSegments.length || scopeSegments[index] === segment)) {
      return undefined
    }

    if (prefix.length === patternSegments.length && prefix.length <= scopeSegments.length) {
      return "**"
    }

    return /\{[^}]*\//.test(pattern) ? "**/*" : `**/${path.posix.basename(pattern)}`
  }

  /**
   * Add a pattern for the contents of each directory the patterns match, because a search leaves out
   * everything in a directory that matches `mail`, `mail/` or `mail*` while a path check needs `mail/**`.
   * @param patterns - The exclude patterns
   * @returns The patterns, followed by one for the contents of whatever each of them matches
   */
  private static withDirectoryPatterns(patterns: string[]): string[] {
    return [...patterns, ...patterns.map(pattern => `${pattern.replace(/\/+$/, "")}/**`)]
  }

  /**
   * Add a pattern for the contents of each directory the include patterns name, the way a search expands them.
   * A pattern that ends in `*`, such as `ma*`, isn't expanded, so it never includes the files in a `mail` directory.
   * @param patterns - The include patterns
   * @returns The patterns, followed by one for the contents of each one a search expands
   */
  private static withExpandedDirectories(patterns: string[]): string[] {
    const expandable = patterns.map(pattern => pattern.replace(/\/+$/, "")).filter(pattern => !pattern.endsWith("*"))

    return [...patterns, ...expandable.map(pattern => `${pattern}/**`)]
  }

  /**
   * Find files for the linter based on linter configuration.
   * @param cwd - The directory to search from (defaults to project path)
   * @returns Promise resolving to array of absolute file paths
   */
  public async findFilesForLinter(cwd?: string): Promise<string[]> {
    return this.findFilesForTool('linter', cwd)
  }

  /**
   * Find files for the formatter based on formatter configuration.
   * @param cwd - The directory to search from (defaults to project path)
   * @returns Promise resolving to array of absolute file paths
   */
  public async findFilesForFormatter(cwd?: string): Promise<string[]> {
    return this.findFilesForTool('formatter', cwd)
  }

  /**
   * Resolve a file path to the project-relative form that include and exclude patterns are matched against.
   * @param filePath - An absolute path, or a path relative to the project
   * @returns The path with forward slashes, relative to the project path or the working directory when it lies inside one
   */
  private normalizeFilePath(filePath: string): string {
    const posixPath = Config.toPosixPath(filePath)

    if (path.isAbsolute(filePath)) {
      for (const baseDir of [this.projectPath, process.cwd()]) {
        const prefix = Config.toPosixPath(baseDir) + "/"

        if (posixPath.startsWith(prefix)) {
          return posixPath.slice(prefix.length)
        }
      }

      return posixPath
    }

    return posixPath.replace(/^(?:\.\/)+/, "")
  }

  /**
   * Convert a path to forward slashes, so paths built by Node and paths returned by glob compare equal on Windows.
   * @param filePath - The path to convert
   * @returns The path with platform separators replaced by forward slashes
   */
  private static toPosixPath(filePath: string): string {
    return filePath.split(path.sep).join(path.posix.sep)
  }

  /**
   * Build the picomatch options for a normalized path.
   * A path that stayed absolute lies outside both the project and the working directory, so there are no
   * folders above a project to keep out of the match, and `**` is allowed to cross dot directories.
   * @param normalizedPath - A path returned by normalizeFilePath
   * @returns The options to match the path with
   */
  private static matchOptions(normalizedPath: string): picomatch.PicomatchOptions {
    return { dot: path.posix.isAbsolute(normalizedPath) || /^[A-Za-z]:\//.test(normalizedPath) }
  }

  /**
   * Check if a file path is excluded by glob patterns.
   * @param filePath - The file path to check
   * @param excludePatterns - Array of glob patterns to check against
   * @returns true if the path matches any exclude pattern
   */
  private isPathExcluded(filePath: string, excludePatterns?: string[], includePatterns?: string[]): boolean {
    if (!excludePatterns || excludePatterns.length === 0) {
      return false
    }

    return Config.isRelativePathExcluded(this.normalizeFilePath(filePath), excludePatterns, includePatterns)
  }

  /**
   * Decide whether a project-relative path is excluded, letting a sufficiently specific include
   * pattern win over an exclude pattern it out-specifies.
   * @param relativePath - The path to check, relative to the directory the patterns are anchored at
   * @param excludePatterns - Array of exclude glob patterns
   * @param includePatterns - Array of include glob patterns that may override them
   * @returns true if the path stays excluded
   */
  private static isRelativePathExcluded(relativePath: string, excludePatterns: string[], includePatterns?: string[]): boolean {
    return Config.excludedPathMatcher(excludePatterns, includePatterns)(relativePath)
  }

  /**
   * Compile the check of {@link isRelativePathExcluded} once, for a search that checks many paths.
   * @param excludePatterns - Array of exclude glob patterns
   * @param includePatterns - Array of include glob patterns that may override them
   * @returns A function that returns true if a relative path stays excluded
   */
  private static excludedPathMatcher(excludePatterns: string[], includePatterns: string[] = []): (relativePath: string) => boolean {
    const compiled = new Map<string, { pattern: string, isMatch: picomatch.Matcher }[]>()

    const matchersFor = (patterns: string[], kind: string, options: picomatch.PicomatchOptions) => {
      const key = `${kind}:${options.dot}`

      if (!compiled.has(key)) {
        compiled.set(key, patterns.map(pattern => ({ pattern, isMatch: picomatch(pattern, options) })))
      }

      return compiled.get(key)!
    }

    return (relativePath: string) => {
      const options = Config.matchOptions(relativePath)
      const matchingExcludes = matchersFor(excludePatterns, "exclude", options).filter(({ isMatch }) => isMatch(relativePath))

      if (matchingExcludes.length === 0) {
        return false
      }

      const matchingIncludes = matchersFor(includePatterns, "include", options).filter(({ isMatch }) => isMatch(relativePath))

      if (matchingIncludes.length === 0) {
        return true
      }

      return matchingExcludes.some(({ pattern: excludePattern }) => (
        !matchingIncludes.some(({ pattern: includePattern }) => Config.includeOverridesExclude(includePattern, excludePattern))
      ))
    }
  }

  /**
   * Check whether an include pattern is specific enough to override an exclude pattern.
   *
   * An include pattern wins only when it targets the same directory as the exclude pattern
   * or one below it, comparing the literal (non-glob) leading path segments of each. This is
   * what lets `vendor/keep/**\/*` opt a subdirectory back in past the default `vendor/**\/*`
   * exclude, while a broad `**\/*.html.erb` include overrides nothing.
   *
   * Exclude patterns with no literal prefix (`**\/*.generated.html.erb`) are never overridable,
   * because they select files by shape instead of by location.
   *
   * @param includePattern - The include pattern to test
   * @param excludePattern - The exclude pattern it would override
   * @returns true if the include pattern takes precedence over the exclude pattern
   */
  private static includeOverridesExclude(includePattern: string, excludePattern: string): boolean {
    const excludePrefix = Config.literalPrefixSegments(excludePattern)

    if (excludePrefix.length === 0) {
      return false
    }

    const includePrefix = Config.literalPrefixSegments(includePattern)

    return includePrefix.length >= excludePrefix.length && excludePrefix.every((segment, index) => includePrefix[index] === segment)
  }

  /**
   * Return the leading path segments of a glob pattern that contain no glob metacharacters.
   * An escaped metacharacter such as `\(` is literal, and the segment is returned without its backslash.
   * @param pattern - The glob pattern to inspect
   * @returns The literal leading segments, empty when the first segment is already a glob
   */
  private static literalPrefixSegments(pattern: string): string[] {
    const segments: string[] = []

    for (const segment of pattern.split("/")) {
      if (GLOB_CHARACTERS.test(segment.replace(/\\./g, ""))) break

      segments.push(segment.replace(/\\(.)/g, "$1"))
    }

    return segments
  }

  /**
   * Check if a file path matches any of the include patterns.
   * @param filePath - The file path to check
   * @param includePatterns - Array of glob patterns to check against
   * @returns true if the path matches any include pattern, or true if no patterns specified
   */
  private isPathIncluded(filePath: string, includePatterns?: string[]): boolean {
    if (!includePatterns || includePatterns.length === 0) {
      return true
    }

    const normalized = this.normalizeFilePath(filePath)
    const options = Config.matchOptions(normalized)

    return includePatterns.some(pattern => picomatch.isMatch(normalized, pattern, options))
  }

  /**
   * Check if a file path matches the include patterns of a tool (linter or formatter).
   * Answers whether the tool recognizes the path as a template it can process at all,
   * independent of exclude patterns and the tool's enabled state.
   * @param filePath - The file path to check
   * @param tool - The tool to check ('linter' or 'formatter')
   * @returns true if the path matches any include pattern for the tool
   */
  public isPathIncludedForTool(filePath: string, tool: 'linter' | 'formatter'): boolean {
    const filesConfig = this.getFilesConfigForTool(tool)

    return this.isPathIncluded(filePath, filesConfig.include)
  }

  /**
   * Check if a tool should process a file, based on whether its format is known to be markup.
   *
   * The default file patterns define the HTML formats, and XML is accepted as well. They are matched
   * against the file name, so the directory a file lives in makes no difference. Any other file,
   * such as `message.text.erb` or `template.erb`, needs a pattern that singles it out. The path
   * itself or `**\/*.text.erb` does, while a broad `**\/*.erb` matches whatever the format is and
   * opts nothing in.
   * @param filePath - The file path to check
   * @param tool - The tool to check ('linter' or 'formatter')
   * @param requestedPatterns - Additional paths or glob patterns that can opt a file in, such as CLI arguments.
   *   They are matched against `filePath` as given, so both need to be absolute or relative to the same directory.
   * @returns true if the file is a known markup template or is singled out by a pattern
   */
  public isTemplateFormatIncludedForTool(filePath: string, tool: 'linter' | 'formatter', requestedPatterns: string[] = []): boolean {
    const normalized = this.normalizeFilePath(filePath)
    const markupPatterns = [...Config.getDefaultFilePatterns(), ...XML_TEMPLATE_PATTERNS]

    if (picomatch.isMatch(path.posix.basename(normalized), markupPatterns, { dot: true, nocase: true })) return true

    const includePatterns = this.getFilesConfigForTool(tool).include || []
    const requestedPath = Config.toPosixPath(filePath).replace(/^(?:\.\/)+/, "")

    return (
      includePatterns.some(pattern => this.isSingledOutByInclude(filePath, pattern)) ||
      requestedPatterns.some(pattern => Config.isSingledOutBy(requestedPath, pattern.replace(/^(?:\.\/)+/, "")))
    )
  }

  /**
   * Check if a file is an ERB template without a format in its name, such as `template.erb`.
   * @param filePath - The file path to check
   * @returns true if the file name is a single word followed by `.erb`
   */
  public static isPlainTemplate(filePath: string): boolean {
    return PLAIN_TEMPLATE_NAME.test(path.posix.basename(Config.toPosixPath(filePath)))
  }

  /**
   * Build the include pattern that opts in the plain `.erb` templates among the given files, such as
   * `views/**\/+([^.]).erb`. It covers their closest common directory and leaves out names with a format.
   * @param filePaths - Absolute paths, or paths relative to the project
   * @returns The pattern, or undefined if there are no plain templates or no such pattern would match all of them
   */
  public plainTemplatePatternFor(filePaths: string[]): string | undefined {
    const plainTemplates = filePaths.filter(filePath => Config.isPlainTemplate(filePath))

    if (plainTemplates.length === 0) return undefined

    const directories = plainTemplates.map(filePath => {
      const relativePath = path.relative(this.projectPath, path.resolve(this.projectPath, filePath))

      return Config.toPosixPath(relativePath).split("/").slice(0, -1)
    })

    const commonDirectory = directories.reduce((common, directory) => {
      const difference = common.findIndex((segment, index) => segment !== directory[index])

      return difference === -1 ? common : common.slice(0, difference)
    })

    const literalSegments = commonDirectory.map(segment => Config.escapeGlob(segment))
    const pattern = [...literalSegments, "**", PLAIN_TEMPLATE_PATTERN].join("/")
    const matchesAll = plainTemplates.every(filePath => this.isPathIncluded(filePath, [pattern]) && this.isSingledOutByInclude(filePath, pattern))

    return matchesAll ? pattern : undefined
  }

  /**
   * Check if an include pattern singles out a file, see {@link isSingledOutBy}.
   * An absolute pattern is compared with the absolute path. A relative one is compared with the path relative
   * to the project and to the working directory, so `../shared/*.text.erb` can reach outside of either. A file
   * outside of both is compared by its absolute path as well, because `**` doesn't match `..`.
   * @param filePath - An absolute path, or a path relative to the project
   * @param pattern - The include pattern to test
   * @returns true if the pattern singles out the file
   */
  private isSingledOutByInclude(filePath: string, pattern: string): boolean {
    const absolutePath = path.resolve(this.projectPath, filePath)

    if (path.isAbsolute(pattern)) {
      return Config.isSingledOutBy(Config.toPosixPath(absolutePath), Config.toPosixPath(pattern))
    }

    const relativePaths = [this.projectPath, process.cwd()].map(root => Config.toPosixPath(path.relative(root, absolutePath)))
    const candidates = [this.normalizeFilePath(absolutePath), ...relativePaths]

    return candidates.some(candidate => Config.isSingledOutBy(candidate, this.normalizeFilePath(pattern)))
  }

  /**
   * Check if a pattern matches a path because of the format in its name, or because it is the path itself.
   * A pattern that still matches once the format is swapped for an unknown one doesn't care about the format.
   * @param filePath - The file path to check
   * @param pattern - The path or glob pattern to test, relative to the same directory as the file path
   * @returns true if the pattern singles out the path
   */
  private static isSingledOutBy(filePath: string, pattern: string): boolean {
    if (pattern === filePath) return true

    const options = Config.matchOptions(filePath)
    const withUnknownFormat = filePath.replace(TEMPLATE_FORMAT, `${UNKNOWN_TEMPLATE_FORMAT}$1`)

    return picomatch.isMatch(filePath, pattern, options) && !picomatch.isMatch(withUnknownFormat, pattern, options)
  }

  /**
   * Check if a tool (linter or formatter) is enabled for a specific file path.
   * Respects the tool's enabled state and all exclude patterns (defaults + files.exclude + tool.exclude).
   *
   * An include pattern overrides an exclude pattern when it targets the same directory or one
   * below it, so `files.include: ["vendor/keep/**\/*"]` opts that subdirectory back in past the
   * default `vendor/**\/*` exclude. A broad include such as `**\/*.html.erb` overrides nothing.
   * @param filePath - The file path to check
   * @param tool - The tool to check ('linter' or 'formatter')
   * @returns true if the tool is enabled for this path
   */
  public isEnabledForPath(filePath: string, tool: 'linter' | 'formatter'): boolean {
    const isEnabled = tool === 'linter' ? this.isLinterEnabled : this.isFormatterEnabled

    if (!isEnabled) {
      return false
    }

    const filesConfig = this.getFilesConfigForTool(tool)
    const excludePatterns = filesConfig.exclude || []

    return !this.isPathExcluded(filePath, excludePatterns, filesConfig.include || [])
  }

  /**
   * Check if the linter is enabled for a specific file path.
   * Respects both linter.enabled and linter.exclude patterns.
   * @param filePath - The file path to check
   * @returns true if the linter is enabled for this path
   */
  public isLinterEnabledForPath(filePath: string): boolean {
    return this.isEnabledForPath(filePath, 'linter')
  }

  /**
   * Check if the formatter is enabled for a specific file path.
   * Respects both formatter.enabled and formatter.exclude patterns.
   * @param filePath - The file path to check
   * @returns true if the formatter is enabled for this path
   */
  public isFormatterEnabledForPath(filePath: string): boolean {
    return this.isEnabledForPath(filePath, 'formatter')
  }

  /**
   * Check if a specific rule is enabled for a specific file path.
   * Respects rule.enabled, rule.include, rule.only, rule.exclude and the rule's default exclude patterns.
   *
   * Pattern precedence:
   * - If rule.only or rule.include matches the path: bypasses parent excludes (linter.exclude, files.exclude, defaults)
   * - If no rule.only/include patterns or path doesn't match: respects all parent excludes
   * - rule.exclude is always applied regardless of 'only' or 'include'
   * - The rule's default exclude patterns apply unless rule.exclude is configured, which replaces them
   *
   * A rule selected explicitly, such as with `--only` or `--all-rules`, runs whatever its enabled state
   * and skips the parent excludes, which already decided which files are linted. Its own path patterns
   * and default excludes still decide which of those files it runs on.
   *
   * @param ruleName - The name of the rule to check
   * @param filePath - The file path to check, absolute or relative to the project
   * @param options - The rule's default exclude patterns, and whether the rule was selected explicitly
   * @returns true if the rule is enabled for this path
   */
  public isRuleEnabledForPath(ruleName: string, filePath: string, options: { defaultExclude?: string[], explicitlySelected?: boolean } = {}): boolean {
    const { defaultExclude = [], explicitlySelected = false } = options

    if (!explicitlySelected) {
      if (!this.isLinterEnabled) {
        return false
      }

      if (this.isRuleDisabled(ruleName)) {
        return false
      }
    }

    const ruleConfig = this.config.linter?.rules?.[ruleName]
    const ruleOnlyPatterns = ruleConfig?.only || []
    const ruleIncludePatterns = ruleConfig?.include || []
    const ruleExcludePatterns = ruleConfig?.exclude ?? defaultExclude

    let bypassParentExcludes = explicitlySelected

    if (ruleOnlyPatterns.length > 0) {
      if (this.isPathIncluded(filePath, ruleOnlyPatterns)) {
        bypassParentExcludes = true
      } else {
        return false
      }
    } else if (ruleIncludePatterns.length > 0) {
      if (this.isPathIncluded(filePath, ruleIncludePatterns)) {
        bypassParentExcludes = true
      } else {
        return false
      }
    }

    if (!bypassParentExcludes) {
      if (!this.isLinterEnabledForPath(filePath)) {
        return false
      }
    }

    return !this.isPathExcluded(filePath, ruleExcludePatterns)
  }

  /**
   * Apply configured severity overrides to a lint offense.
   * Returns the configured severity if set, otherwise returns the original severity.
   */
  public getConfiguredSeverity(ruleName: string, defaultSeverity: DiagnosticSeverity, mode: LinterMode = "cli"): DiagnosticSeverity {
    const ruleConfig = this.config.linter?.rules?.[ruleName]

    if (ruleConfig && ruleConfig.severity) {
      return resolveSeverity(ruleConfig.severity, mode)
    }

    return defaultSeverity
  }

  /**
   * Apply severity overrides from config to an array of offenses.
   * Each offense must have a `rule` and `severity` property.
   */
  public applySeverityOverrides<T extends { rule: string; severity: DiagnosticSeverity }>(offenses: T[], mode: LinterMode = "cli"): T[] {
    if (!this.config.linter?.rules) {
      return offenses
    }

    return offenses.map(offense => {
      const ruleConfig = this.config.linter?.rules?.[offense.rule]
      if (ruleConfig && ruleConfig.severity) {
        return { ...offense, severity: resolveSeverity(ruleConfig.severity, mode) }
      }
      return offense
    })
  }

  static configPathFromProjectPath(projectPath: string) {
    return path.join(projectPath, this.configPath)
  }

  /**
   * Get the default file patterns that Herb recognizes.
   * These are the default extensions/patterns used when no custom patterns are specified.
   * @returns Array of glob patterns for HTML+ERB files
   */
  static getDefaultFilePatterns(): string[] {
    return this.getDefaultConfig().files?.include || []
  }

  /**
   * Check if a .herb.yml config file exists at the given path.
   *
   * @param pathOrFile - Path to directory or explicit config file path
   * @returns True if .herb.yml exists at the location, false otherwise
   */
  static exists(pathOrFile: string): boolean {
    try {
      let configPath: string

      if (pathOrFile.endsWith(this.configPath)) {
        configPath = pathOrFile
      } else {
        configPath = this.configPathFromProjectPath(pathOrFile)
      }

      statSync(configPath)

      return true
    } catch {
      return false
    }
  }

  static isMisnamedConfigPath(pathOrFile: string): boolean {
    return this.misnamedConfigPaths.includes(path.basename(pathOrFile))
  }

  static async findMisnamedConfigPaths(projectPath: string): Promise<string[]> {
    const candidates = await Promise.all(
      this.misnamedConfigPaths.map(async filename => {
        const candidate = path.join(projectPath, filename)

        try {
          await fs.access(candidate)

          return candidate
        } catch {
          return null
        }
      })
    )

    return candidates.filter((candidate): candidate is string => candidate !== null)
  }

  static misnamedConfigWarning(misnamedPath: string): string {
    return `⚠ Ignoring ${misnamedPath}: Herb only reads \`${this.configPath}\`. Rename it to \`${this.configPath}\` to apply it.`
  }

  private static async warnAboutMisnamedConfigFiles(projectPath: string, additionalPaths: string[] = []) {
    const misnamedPaths = new Set(await this.findMisnamedConfigPaths(projectPath))

    for (const additionalPath of additionalPaths) {
      if (this.isMisnamedConfigPath(additionalPath)) {
        misnamedPaths.add(path.resolve(additionalPath))
      }
    }

    for (const misnamedPath of misnamedPaths) {
      console.error(this.misnamedConfigWarning(misnamedPath))
    }
  }

  /**
   * Find the project root by walking up from a given path.
   * Looks for .herb.yml first, then falls back to project indicators
   * (.git, Gemfile, package.json, etc.)
   *
   * @param startPath - File or directory path to start searching from
   * @returns The project root directory path
   */
  static async findProjectRoot(startPath: string): Promise<string> {
    const { projectRoot } = await this.findConfigFile(startPath)

    return projectRoot
  }

  /**
   * Synchronous version of findProjectRoot for use in CLIs.
   *
   * @param startPath - File or directory path to start searching from
   * @returns The project root directory path
   */
  static findProjectRootSync(startPath: string): string {
    let currentPath = path.resolve(startPath)

    try {
      const stats = statSync(currentPath)

      if (stats.isFile()) {
        currentPath = path.dirname(currentPath)
      }
    } catch {
      currentPath = path.resolve(process.cwd())
    }

    let firstIndicatorMatch: string | undefined

    while (true) {
      const configPath = path.join(currentPath, this.configPath)

      try {
        accessSync(configPath)

        return currentPath
      } catch {
        // Config not in this directory, continue
      }

      if (!firstIndicatorMatch && this.isProjectRootSync(currentPath)) {
        firstIndicatorMatch = currentPath
      }

      const parentPath = path.dirname(currentPath)

      if (parentPath === currentPath) {
        return firstIndicatorMatch || process.cwd()
      }

      currentPath = parentPath
    }
  }

  /**
   * Read raw YAML content from a config file.
   * Handles both explicit .herb.yml paths and directory paths.
   *
   * @param pathOrFile - Path to .herb.yml file or directory containing it
   * @returns string - The raw YAML content
   */
  static readRawYaml(pathOrFile: string): string {
    const configPath = pathOrFile.endsWith(this.configPath)
      ? pathOrFile
      : this.configPathFromProjectPath(pathOrFile)

    return readFileSync(configPath, 'utf-8')
  }

  /**
   * Load Herb configuration from a file or directory
   *
   * This is the main entry point for loading configuration. It:
   * 1. Discovers the config file by walking up the directory tree
   * 2. Reads and validates the config
   * 3. Merges with defaults for a fully resolved config
   * 4. Auto-creates default config if createIfMissing option is true
   * 5. Prints informative messages to console
   *
   * @param pathOrFile - File path, directory path, or any path to start search from
   * @param options - Loading options
   * @returns Promise<Config> - Fully resolved config instance
   */
  static async load(
    pathOrFile: string,
    options: LoadOptions = {}
  ): Promise<Config> {
    const { silent = false, quiet = false, version = DEFAULT_VERSION, createIfMissing = false, exitOnError = false } = options
    const notify = !silent && !quiet

    try {
      if (pathOrFile.endsWith(this.configPath)) {
        if (createIfMissing && !this.exists(pathOrFile)) {
          const configPath = path.resolve(pathOrFile)

          return await this.createDefaultConfig(path.dirname(configPath), silent, notify, version, configPath)
        }

        return await this.loadFromExplicitPath(pathOrFile, silent, notify, version, exitOnError)
      }

      const { configPath, projectRoot } = await this.findConfigFile(pathOrFile)

      if (!silent) {
        await this.warnAboutMisnamedConfigFiles(projectRoot, [pathOrFile])
      }

      if (configPath) {
        return await this.loadFromPath(configPath, projectRoot, notify, version, exitOnError)
      } else if (createIfMissing) {
        return await this.createDefaultConfig(projectRoot, silent, notify, version)
      } else {
        const defaults = this.getDefaultConfig(version)

        return new Config(projectRoot, defaults)
      }
    } catch (error) {
      if (error instanceof Error) {
        throw error
      }
      throw new Error(`Failed to load Herb configuration: ${error}`)
    }
  }

  /**
   * Load config for editor/language server use (silent mode, no file creation).
   * This is a convenience method for the common pattern used in editors.
   *
   * @param pathOrFile - Directory path or explicit .herb.yml file path
   * @param version - Optional version string (defaults to package version)
   * @returns Config instance or throws on errors
   */
  static async loadForEditor(pathOrFile: string, version?: string): Promise<Config> {
    return await this.load(pathOrFile, {
      silent: true,
      version,
      createIfMissing: false,
      exitOnError: false
    })
  }

  /**
   * Load config for CLI use (may create file, show errors).
   * This is a convenience method for the common pattern used in CLI tools.
   *
   * @param pathOrFile - Directory path or explicit .herb.yml file path
   * @param version - Optional version string (defaults to package version)
   * @param createIfMissing - Whether to create config if missing (default: false)
   * @param options - `quiet` hides the "Using" and "Created" notices but keeps warnings (default: false)
   * @returns Config instance or throws on errors
   */
  static async loadForCLI(
    pathOrFile: string,
    version?: string,
    createIfMissing: boolean = false,
    options: { quiet?: boolean } = {}
  ): Promise<Config> {
    return await this.load(pathOrFile, {
      silent: false,
      quiet: options.quiet,
      version,
      createIfMissing,
      exitOnError: false
    })
  }

  /**
   * Mutate an existing config file by reading it, validating, merging with a mutation, and writing back.
   * This preserves the user's YAML file structure and only writes what's explicitly configured.
   *
   * @param configPath - Path to the .herb.yml file
   * @param mutation - Partial config to merge (e.g., { linter: { rules: { "rule-name": { enabled: false } } } })
   * @returns Promise<void>
   *
   * @example
   * // Disable a rule in .herb.yml
   * await Config.mutateConfigFile('/path/to/.herb.yml', {
   *   linter: {
   *     rules: {
   *       'html-img-require-alt': { enabled: false }
   *     }
   *   }
   * })
   */
  /**
   * Find mutation targets where the value, or a block containing it, carries a
   * YAML anchor that is aliased elsewhere in the config.
   *
   * Writing to such a value also changes every key aliasing it. That is what
   * the alias asks for, but it is easy to miss, so callers can surface it.
   *
   * @param yamlContent - The raw YAML content of the config file
   * @param mutation - The mutation about to be applied
   * @returns The affected paths, as dot-separated strings
   */
  static aliasedMutationTargets(
    yamlContent: string,
    mutation: Partial<HerbConfigOptions>
  ): string[] {
    let document

    try {
      document = parseDocument(yamlContent, { merge: true })
    } catch {
      return []
    }

    const aliased = new Set<string>()

    visit(document, {
      Alias(_key, node) {
        if (node.source) aliased.add(node.source)
      }
    })

    if (aliased.size === 0) return []

    const affected: string[] = []

    const walk = (value: any, pathParts: string[], insideAliased: boolean) => {
      const node = document.getIn(pathParts, true)
      const isAliased = insideAliased || (isNode(node) && !isAlias(node) && !!node.anchor && aliased.has(node.anchor))

      if (value === null || typeof value !== "object" || Array.isArray(value)) {
        if (isAliased) {
          affected.push(pathParts.join("."))
        }

        return
      }

      for (const [key, nested] of Object.entries(value)) {
        walk(nested, [...pathParts, key], isAliased)
      }
    }

    walk(mutation, [], false)

    return affected
  }

  static async mutateConfigFile(
    configPath: string,
    mutation: Partial<HerbConfigOptions>
  ): Promise<string[]> {
    let yamlContent: string
    let aliasedTargets: string[] = []

    try {
      const existingContent = await fs.readFile(configPath, 'utf-8')

      if (Object.keys(mutation).length > 0) {
        aliasedTargets = this.aliasedMutationTargets(existingContent, mutation)

        const document = parseDocument(existingContent)

        const effective = parse(existingContent, { merge: true })
        const parsed = stripAnchorDefinitions(effective) ?? {}
        const validation = HerbConfigSchema.safeParse({ ...parsed, version: parsed.version || DEFAULT_VERSION })

        if (!validation.success) {
          const readableError = fromZodError(validation.error)
          throw new Error(`Invalid config file at ${configPath}: ${readableError.message}`)
        }

        this.ensureRootMapping(document)
        this.applyMutationToDocument(document, document.contents, mutation, effective)

        yamlContent = document.toString()
      } else {
        yamlContent = existingContent
      }
    } catch (error: any) {
      if (error.code !== 'ENOENT') {
        throw error
      }

      if (Object.keys(mutation).length === 0) {
        yamlContent = configTemplate.replace(
          /^version:\s*[\d.]+$/m,
          `version: ${DEFAULT_VERSION}`
        )
      } else {
        const defaults = this.getDefaultConfig(DEFAULT_VERSION)
        const updated = deepMerge(defaults, mutation) as HerbConfig

        yamlContent = stringify(updated, {
          indent: 2,
          lineWidth: 0,
          blockQuote: 'literal'
        })

        yamlContent = this.addYamlSpacing(yamlContent)
      }
    }

    await fs.writeFile(configPath, yamlContent, 'utf-8')

    return aliasedTargets
  }

  /**
   * Set the version of an existing config file, adding it at the top when there is
   * none. The rest of the file is kept as it is.
   *
   * @param configPath - Path to the config file
   * @param version - The version to write
   */
  static async updateConfigVersion(configPath: string, version: string): Promise<void> {
    const content = await fs.readFile(configPath, "utf-8")
    const document = parseDocument(content)
    const current = document.get("version", true)

    if (isNode(current) && current.range && current.range[1] > current.range[0]) {
      const [start, end] = current.range

      await fs.writeFile(configPath, content.slice(0, start) + version + content.slice(end), "utf-8")

      return
    }

    this.ensureRootMapping(document)

    if (isMap(document.contents)) {
      document.delete("version")
      document.contents.items.unshift(document.createPair("version", version))
    }

    await fs.writeFile(configPath, document.toString({ lineWidth: 0 }), "utf-8")
  }

  /**
   * Create a config file from the default template. Unlike `load` with
   * `createIfMissing`, this throws when the file can't be created or already exists.
   *
   * @param pathOrFile - Directory path or explicit config file path
   * @param version - The version to write to the file (defaults to package version)
   * @param mutation - Changes to apply to the default template
   * @returns The path of the created file
   */
  static async createConfigFile(
    pathOrFile: string,
    version: string = DEFAULT_VERSION,
    mutation: Partial<HerbConfigOptions> = {}
  ): Promise<string> {
    let configPath = path.resolve(pathOrFile)

    if (!pathOrFile.endsWith(this.configPath)) {
      const { projectRoot } = await this.findConfigFile(pathOrFile)

      configPath = this.configPathFromProjectPath(projectRoot)
    }

    await this.warnAboutMisnamedConfigFiles(path.dirname(configPath), [pathOrFile])
    await this.writeNewFile(configPath, this.createConfigYamlString(mutation, version))

    return configPath
  }

  /**
   * Opt in to linter rules by setting `enabled: true` for each of them in the
   * given config file. A missing config file is created from the default template.
   *
   * Rules that already set `enabled: true` are left alone. A rule that is only
   * enabled by default is still written, since the explicit value also opts it in
   * regardless of the configured `version` and `framework`.
   *
   * @param configPath - Path to the .herb.yml file
   * @param ruleNames - Names of the rules to enable
   * @param version - The version to write when the file has to be created (defaults to package version)
   * @returns The rules that were enabled, the ones that already were, and the written paths that are aliased elsewhere
   */
  static async enableRules(
    configPath: string,
    ruleNames: string[],
    version: string = DEFAULT_VERSION
  ): Promise<EnableRulesResult> {
    const { changed, unchanged, ...result } = await this.setRulesEnabled(configPath, ruleNames, version, true)

    return { enabled: changed, alreadyEnabled: unchanged, ...result }
  }

  /**
   * Turn off linter rules by setting `enabled: false` for each of them in the
   * given config file. A missing config file is created from the default template.
   *
   * Rules that already set `enabled: false` are left alone. A rule that is only
   * disabled by default is still written.
   *
   * @param configPath - Path to the .herb.yml file
   * @param ruleNames - Names of the rules to disable
   * @param version - The version to write when the file has to be created (defaults to package version)
   * @returns The rules that were disabled, the ones that already were, and the written paths that are aliased elsewhere
   */
  static async disableRules(
    configPath: string,
    ruleNames: string[],
    version: string = DEFAULT_VERSION
  ): Promise<DisableRulesResult> {
    const { changed, unchanged, ...result } = await this.setRulesEnabled(configPath, ruleNames, version, false)

    return { disabled: changed, alreadyDisabled: unchanged, ...result }
  }

  private static async setRulesEnabled(configPath: string, ruleNames: string[], version: string, enabled: boolean) {
    let existingRules: Record<string, RuleConfig> = {}
    const isMissing = !this.exists(configPath)

    if (!isMissing) {
      existingRules = parse(this.readRawYaml(configPath), { merge: true })?.linter?.rules ?? {}
    }

    const requested = [...new Set(ruleNames)]
    const unchanged = requested.filter(ruleName => existingRules[ruleName]?.enabled === enabled)
    const changed = requested.filter(ruleName => !unchanged.includes(ruleName))
    let aliasedTargets: string[] = []

    if (changed.length > 0) {
      const mutation: Partial<HerbConfigOptions> = {
        linter: {
          rules: Object.fromEntries(changed.map(ruleName => [ruleName, { enabled }]))
        }
      }

      if (isMissing) {
        await this.writeNewFile(configPath, this.createConfigYamlString(mutation, version))
      } else {
        aliasedTargets = await this.mutateConfigFile(configPath, mutation)
      }
    }

    return { changed, unchanged, aliasedTargets, created: isMissing && changed.length > 0 }
  }

  /**
   * Apply mutation to YAML content and return the mutated string (synchronous)
   * Useful for code actions and other scenarios where you need the mutated content
   * without writing to disk.
   *
   * @param yamlContent - The original YAML content (with comments)
   * @param mutation - The mutation to apply
   * @returns The mutated YAML content (with comments preserved)
   */
  static applyMutationToYamlString(
    yamlContent: string,
    mutation: Partial<HerbConfigOptions>
  ): string {
    const document = parseDocument(yamlContent)

    this.ensureRootMapping(document)
    this.applyMutationToDocument(document, document.contents, mutation, parse(yamlContent, { merge: true }))

    return document.toString()
  }

  /**
   * Create a new config file content with a mutation applied
   * Uses the default template with comments and applies the mutation
   *
   * @param mutation - The mutation to apply to the default config
   * @param version - The version to use (defaults to package version)
   * @returns The config file content as a YAML string
   */
  static createConfigYamlString(
    mutation: Partial<HerbConfigOptions>,
    version: string = DEFAULT_VERSION
  ): string {
    let yamlContent = configTemplate.replace(
      /^version:\s*[\d.]+$/m,
      `version: ${version}`
    )

    if (Object.keys(mutation).length > 0) {
      yamlContent = this.applyMutationToYamlString(yamlContent, mutation)
    }

    return yamlContent
  }

  /**
   * Replace the content of an empty or null document with a mapping, keeping its comments
   */
  private static ensureRootMapping(document: Document): void {
    const contents = document.contents

    if (contents !== null && !(isScalar(contents) && contents.value === null)) return

    const mapping = new YAMLMap()

    if (contents) {
      mapping.commentBefore = contents.commentBefore
      mapping.comment = contents.comment
    }

    document.contents = mapping
  }

  /**
   * Apply mutation to a YAML document while preserving comments
   * Works recursively to handle nested objects. A mapping that is an alias is
   * turned into one that merges the aliased mapping, so its values are kept.
   * A mapping that is only inherited through a merge key is written out first,
   * since a new key would hide everything it inherits.
   *
   * @param effective - The values of the node with merge keys resolved
   */
  private static applyMutationToDocument(document: Document, node: any, mutation: any, effective: any): void {
    for (const key in mutation) {
      const value = mutation[key]

      if (value && typeof value === 'object' && !Array.isArray(value)) {
        let nestedNode = node.get(key, true)

        if (isAlias(nestedNode) && isMap(nestedNode.resolve(document))) {
          const mergedNode = new YAMLMap()
          mergedNode.items.push(new Pair(new Scalar("<<"), nestedNode))

          node.set(key, mergedNode)
          nestedNode = mergedNode
        }

        const nestedValues = effective?.[key]

        if (!isMap(nestedNode)) {
          const isInherited = nestedNode === undefined && isObject(nestedValues)

          nestedNode = document.createNode(isInherited ? nestedValues : {}, { aliasDuplicateObjects: false })
          node.set(key, nestedNode)
        }

        this.applyMutationToDocument(document, nestedNode, value, nestedValues)
      } else {
        node.set(key, value)
      }
    }
  }

  /**
   * Add spacing between top-level keys and nested rule keys in YAML
   */
  private static addYamlSpacing(yaml: string): string {
    const lines = yaml.split('\n')
    const result: string[] = []

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      const prevLine = lines[i - 1]

      if (i > 0 && /^[a-z][\w-]*:/.test(line) && prevLine !== undefined) {
        if (!prevLine.trim().startsWith('version:') && prevLine.trim() !== '') {
          result.push('')
        }
      }

      if (/^    [a-z][\w-]*:/.test(line) && prevLine && prevLine.startsWith('      ')) {
        result.push('')
      }

      result.push(line)
    }

    return result.join('\n')
  }

  /**
   * Create a Config instance from a partial config object
   *
   * Useful for testing and programmatic config creation.
   * Deep merges the partial config with defaults.
   *
   * @param partial - Partial config object
   * @param options - Options including projectPath and version
   * @returns Config instance with fully resolved config
   */
  static fromObject(
    partial: Partial<HerbConfigOptions>,
    options: FromObjectOptions = {}
  ): Config {
    const { projectPath = process.cwd(), version = DEFAULT_VERSION, configVersion } = options
    const defaults = this.getDefaultConfig(version)
    const merged: HerbConfig = deepMerge(defaults, partial as any)

    try {
      HerbConfigSchema.parse(merged)
    } catch (error) {
      if (error instanceof ZodError) {
        const validationError = fromZodError(error, {
          prefix: "Configuration validation error",
        })

        throw new Error(validationError.toString())
      }

      throw error
    }

    return new Config(projectPath, merged, configVersion)
  }

  /**
   * Find config file by walking up directory tree
   *
   * @param startPath - Path to start searching from (file or directory)
   * @returns Object with configPath (if found) and projectRoot
   */
  private static async findConfigFile(
    startPath: string
  ): Promise<{ configPath: string | null, projectRoot: string }> {
    let currentPath = path.resolve(startPath)

    try {
      const stats = await fs.stat(currentPath)

      if (stats.isFile()) {
        currentPath = path.dirname(currentPath)
      }
    } catch {
      currentPath = path.resolve(process.cwd())
    }

    let firstIndicatorMatch: string | undefined

    while (true) {
      const configPath = path.join(currentPath, this.configPath)

      try {
        await fs.access(configPath)

        return { configPath, projectRoot: currentPath }
      } catch {
        // Config not in this directory, continue
      }

      if (!firstIndicatorMatch) {
        const isProjectRoot = await this.isProjectRoot(currentPath)

        if (isProjectRoot) {
          firstIndicatorMatch = currentPath
        }
      }

      const parentPath = path.dirname(currentPath)

      if (parentPath === currentPath) {
        return { configPath: null, projectRoot: firstIndicatorMatch || process.cwd() }
      }

      currentPath = parentPath
    }
  }

  /**
   * Check if a directory is a project root
   */
  private static async isProjectRoot(dirPath: string): Promise<boolean> {
    for (const indicator of this.PROJECT_INDICATORS) {
      if (indicator.startsWith("*")) {
        try {
          const entries = await fs.readdir(dirPath)

          if (entries.some(entry => entry.endsWith(indicator.slice(1)))) return true
        } catch {
          // Directory not readable, continue checking
        }

        continue
      }

      try {
        await fs.access(path.join(dirPath, indicator))

        return true
      } catch {
        // Indicator not found, continue checking
      }
    }
    return false
  }

  /**
   * Synchronous twin of `isProjectRoot`. An indicator starting with `*` is a
   * suffix pattern and is matched against the directory listing, where passing
   * it to `access` would look for a file named `*.gemspec` literally.
   */
  private static isProjectRootSync(dirPath: string): boolean {

    for (const indicator of this.PROJECT_INDICATORS) {
      if (indicator.startsWith("*")) {
        try {
          const entries: string[] = readdirSync(dirPath)

          if (entries.some(entry => entry.endsWith(indicator.slice(1)))) return true
        } catch {
          // Directory not readable, continue checking
        }

        continue
      }

      try {
        accessSync(path.join(dirPath, indicator))

        return true
      } catch {
        // Indicator not found, continue checking
      }
    }

    return false
  }

  /**
   * Load config from explicit path (from --config-file argument)
   */
  private static async loadFromExplicitPath(
    configPath: string,
    silent: boolean,
    notify: boolean,
    version: string,
    exitOnError: boolean
  ): Promise<Config> {
    const resolvedPath = path.resolve(configPath)

    try {
      const stats = await fs.stat(resolvedPath)

      if (!stats.isFile()) {
        if (exitOnError) {
          console.error(`\n✗ Config path is not a file: ${resolvedPath}\n`)

          process.exit(1)
        } else {
          throw new Error(`Config path is not a file: ${resolvedPath}`)
        }
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        if (exitOnError) {
          console.error(`\n✗ Config file not found: ${resolvedPath}\n`)

          process.exit(1)
        } else {
          throw new Error(`Config file not found: ${resolvedPath}`)
        }
      }

      throw error
    }

    const projectRoot = path.dirname(resolvedPath)
    const config = await this.readAndValidateConfig(resolvedPath, projectRoot, version, exitOnError)

    if (!silent) {
      await this.warnAboutMisnamedConfigFiles(projectRoot)
    }

    if (notify) {
      console.error(`✓ Using Herb config file at ${resolvedPath}`)
    }

    return config
  }

  /**
   * Load config from discovered path
   */
  private static async loadFromPath(
    configPath: string,
    projectRoot: string,
    notify: boolean,
    version: string,
    exitOnError: boolean
  ): Promise<Config> {
    const config = await this.readAndValidateConfig(configPath, projectRoot, version, exitOnError)

    if (notify) {
      console.error(`✓ Using Herb config file at ${configPath}`)
    }

    return config
  }

  /**
   * Create default config at project root
   */
  private static async createDefaultConfig(
    projectRoot: string,
    silent: boolean,
    notify: boolean,
    version: string,
    configPath: string = this.configPathFromProjectPath(projectRoot)
  ): Promise<Config> {
    try {
      await this.writeNewFile(configPath, this.createConfigYamlString({}, version))

      if (notify) {
        console.error(`✓ Created default configuration at ${configPath}`)
      }
    } catch (_error) {
      if (!silent) {
        console.error(`⚠ Could not create config file at ${configPath}, using defaults in-memory`)
      }
    }

    const defaults = this.getDefaultConfig(version)

    return new Config(projectRoot, defaults, undefined, configPath)
  }

  /**
   * Write a file that must not exist yet, creating its directory when needed.
   * A file that could only be written in part is removed again.
   */
  private static async writeNewFile(filePath: string, content: string): Promise<void> {
    await fs.mkdir(path.dirname(filePath), { recursive: true })

    const file = await fs.open(filePath, "wx")

    try {
      await file.writeFile(content, "utf-8")
    } catch (error) {
      await fs.rm(filePath, { force: true })
      throw error
    } finally {
      await file.close()
    }
  }

  /**
   * Validate config text without loading or exiting process
   * Used by language servers to show diagnostics
   * Returns empty array if valid, array of errors/warnings if invalid
   */
  static async validateConfigText(
    text: string,
    options?: {
      version?: string
      projectPath?: string
    }
  ): Promise<ConfigValidationError[]> {
    const errors: ConfigValidationError[] = []
    const version = options?.version
    const projectPath = options?.projectPath

    if (projectPath) {
      for (const misnamedPath of await this.findMisnamedConfigPaths(projectPath)) {
        errors.push({
          message: `Found ${path.basename(misnamedPath)} file. Please rename to ${this.configPath}`,
          path: [],
          code: 'wrong_file_extension',
          severity: 'warning',
          line: 0,
          column: 0
        })
      }
    }

    let parsed: any

    try {
      parsed = stripAnchorDefinitions(parse(text, { merge: true }))
    } catch (error: any) {
      let line: number | undefined
      let column: number | undefined

      const errorMatch = error.message?.match(/at line (\d+), column (\d+)/)

      if (errorMatch) {
        line = parseInt(errorMatch[1]) - 1
        column = parseInt(errorMatch[2]) - 1
      }

      errors.push({
        message: error.message || 'Invalid YAML syntax',
        path: [],
        code: 'yaml_syntax_error',
        severity: 'error',
        line,
        column
      })

      return errors
    }

    if (parsed === null || parsed === undefined) {
      parsed = {}
    }

    if (version && parsed.version && parsed.version !== version) {
      errors.push({
        message: `Configuration version (${parsed.version}) doesn't match current version (${version}). Consider updating your configuration.`,
        path: ['version'],
        code: 'version_mismatch',
        severity: 'warning'
      })
    }

    if (!parsed.version) {
      parsed.version = version || '0.0.0'
    }

    try {
      HerbConfigSchema.parse(parsed)
    } catch (error) {
      if (error instanceof ZodError) {
        errors.push(...error.issues.map(issue => ({
          message: issue.message,
          path: issue.path,
          code: issue.code,
          severity: 'error' as const
        })))
      }
    }

    return errors
  }

  /**
   * Read, parse, and validate config file
   */
  private static async readAndValidateConfig(
    configPath: string,
    projectRoot: string,
    version: string,
    exitOnError: boolean = false
  ): Promise<Config> {
    const content = await fs.readFile(configPath, "utf8")

    let parsed: any

    try {
      parsed = stripAnchorDefinitions(parse(content, { merge: true }))
    } catch (error) {
      if (exitOnError) {
        console.error(`\n✗ Invalid YAML syntax in ${configPath}`)

        if (error instanceof Error) {
          console.error(`  ${error.message}\n`)
        }
        process.exit(1)
      } else {
        throw new Error(`Invalid YAML syntax in ${configPath}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }

    if (parsed === null || parsed === undefined) {
      parsed = {}
    }

    const hasExplicitVersion = !!parsed.version
    const declaredVersion = hasExplicitVersion ? String(parsed.version) : undefined

    if (!parsed.version) {
      parsed.version = version
    }

    try {
      HerbConfigSchema.parse(parsed)
    } catch (error) {
      if (error instanceof ZodError) {
        const validationError = fromZodError(error, {
          prefix: `Configuration errors in ${configPath}`,
        })

        const message = declaredVersion && semverGreaterThan(declaredVersion, version)
          ? `${validationError.toString()}\n\n  This configuration declares version ${declaredVersion}, but Herb ${version} is running. Options added after ${version} aren't recognized. Upgrade Herb to ${declaredVersion} or newer.`
          : validationError.toString()

        if (exitOnError) {
          console.error(`\n✗ ${message}\n`)

          process.exit(1)
        } else {
          throw new Error(message)
        }
      }

      throw error
    }

    const defaults = this.getDefaultConfig(version)
    const resolved = deepMerge(defaults, parsed as Partial<HerbConfig>)

    resolved.version = version

    return new Config(projectRoot, resolved, declaredVersion, configPath)
  }

  /**
   * Get default configuration object
   */
  private static getDefaultConfig(version: string = DEFAULT_VERSION): HerbConfig {
    return {
      version,
      ...PARSED_DEFAULTS
    }
  }
}
