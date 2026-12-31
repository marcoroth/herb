import { beforeAll, afterEach, expect } from "vitest"

import { Herb } from "@herb-tools/node-wasm"
import { Linter } from "../../src/linter.js"
import { ParseCache } from "../../src/parse-cache.js"
import { Config } from "@herb-tools/config"
import { Highlighter, stripAnsiColors } from "@herb-tools/highlighter"
import { resolveSeverity } from "@herb-tools/config/schema"

import { ParserRule } from "../../src/types.js"
import type { LintOffense, LintSeverity, RuleClass } from "../../src/types.js"

interface ExpectedLocation {
  line?: number
  column?: number
  endLine?: number
  endColumn?: number
}

type LocationInput = ExpectedLocation | [number, number] | [number]

interface ExpectedOffense {
  message: string
  severity?: LintSeverity
  location?: ExpectedLocation
}

interface TestOptions {
  context?: any
  allowInvalidSyntax?: boolean
}

type ExpectOffense = (message: string, location?: LocationInput) => void

interface LinterTestHelpers {
  /** Expects an offense at whichever severity the rule is configured with. */
  expectOffense: ExpectOffense

  /** For rules that report at more than one severity, where the severity is part of the behavior. */
  expectError: ExpectOffense
  expectWarning: ExpectOffense
  expectInfo: ExpectOffense
  expectHint: ExpectOffense

  assertOffenses: (html: string, options?: any | TestOptions) => void
  assertNoOffenses: (html: string, options?: any | TestOptions) => void
}

const DEFAULT_FILE_NAME = "template.html.erb"

/**
 * Creates a test helper for linter rules that reduces boilerplate in tests.
 *
 * `expect*` functions register what should be reported, `assert*` functions lint the source and check it.
 *
 * Use `expectOffense` unless the rule reports at more than one severity, so that changing the severity
 * of a rule doesn't mean updating its tests. Always spell out the full message.
 *
 * `assertOffenses` also renders the offenses using `@herb-tools/highlighter` and compares them to the
 * snapshot file next to the test. Run `yarn test -u` to update the snapshots.
 *
 * @param rules - A single rule class or array of rule classes to test. When multiple rules are provided,
 *                the first rule is considered the primary rule being tested.
 * @returns Object with helper functions for testing
 *
 * @example
 * ```ts
 * // Single rule
 * const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(MyRule)
 *
 * // Multiple rules (e.g., for testing disable comments)
 * const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest([
 *   HerbDisableCommentUnnecessaryRule,
 *   HTMLTagNameLowercaseRule
 * ])
 *
 * test("valid case", () => {
 *   assertNoOffenses(`<%= title %>`)
 * })
 *
 * test("invalid case", () => {
 *   expectOffense("Offense message", { line: 1, column: 1 })
 *   // or use array syntax
 *   expectOffense("Offense message", [1, 1])
 *
 *   assertOffenses(`<% %>`)
 * })
 * ```
 */
export function createLinterTest(rules: RuleClass | RuleClass[], configOverride?: Record<string, any>): LinterTestHelpers {
  const expectedOffenses: ExpectedOffense[] = []
  let hasAsserted = false

  const ruleClasses = Array.isArray(rules) ? rules : [rules]
  const primaryRuleClass = ruleClasses[0]
  const ruleName = primaryRuleClass.ruleName
  const ruleInstance = new primaryRuleClass()
  const isParserNoErrorsRule = ruleName === "parser-no-errors" || ('consumesParserErrors' in primaryRuleClass && primaryRuleClass.consumesParserErrors)
  const ruleParserOptions = ruleInstance instanceof ParserRule ? ruleInstance.parserOptions : {}
  const parseCache = new ParseCache(Herb)
  const highlighter = new Highlighter("onedark", Herb)
  const declaredFrameworks = ruleInstance.defaultConfig?.frameworks
  const wantsActionViewHelpers = ruleParserOptions.action_view_helpers === true
  const defaultFramework = declaredFrameworks?.[0] ?? (wantsActionViewHelpers ? "actionview" : undefined)

  const resolveContext = (options?: any | TestOptions) => {
    const context = options?.context ?? options

    if (defaultFramework === undefined) return context

    return { framework: defaultFramework, ...context }
  }

  const lint = (html: string, options?: any | TestOptions) => {
    const context = resolveContext(options)

    if (!isParserNoErrorsRule) {
      assertExpectedSyntax(html, options?.allowInvalidSyntax ?? false)
    }

    const rulesConfig: Record<string, any> = {}

    ruleClasses.forEach(ruleClass => {
      const instance = new ruleClass()
      const isPrimary = ruleClass.ruleName === ruleName
      rulesConfig[ruleClass.ruleName] = isPrimary && configOverride
        ? { ...instance.defaultConfig, ...configOverride }
        : instance.defaultConfig
    })

    const config = Config.fromObject({
      linter: {
        rules: rulesConfig
      }
    })

    const linter = new Linter(Herb, ruleClasses, config)
    const offenses = linter.lint(html, context).offenses.filter(offense => offense.rule === ruleName)
    const configuredSeverity = resolveSeverity(rulesConfig[ruleName]?.severity ?? "error", linter.mode)

    return { offenses, configuredSeverity, fileName: context?.fileName ?? DEFAULT_FILE_NAME }
  }

  const assertExpectedSyntax = (html: string, allowInvalidSyntax: boolean) => {
    const parserErrors = parseCache.get(html, ruleParserOptions).recursiveErrors()

    if (allowInvalidSyntax && parserErrors.length === 0) {
      throw new Error(
        `Test has 'allowInvalidSyntax: true' but the HTML is actually valid.\n` +
        `Remove the 'allowInvalidSyntax' option since the HTML parses without errors.\n` +
        `Source:\n${html}`
      )
    }

    if (!allowInvalidSyntax && parserErrors.length > 0) {
      const formattedErrors = parserErrors.map(error => `  - ${error.message} (${error.type}) at ${error.location.start.line}:${error.location.start.column}`).join('\n')

      throw new Error(
        `Test HTML has parser errors. Fix the HTML before testing the linter rule.\n` +
        `Source:\n${html}\n\n` +
        `Parser errors:\n${formattedErrors}`
      )
    }
  }

  beforeAll(async () => {
    await Herb.load()
    await highlighter.initialize()
  })

  afterEach(() => {
    const pendingCount = hasAsserted ? 0 : expectedOffenses.length

    expectedOffenses.length = 0
    hasAsserted = false
    parseCache.clear()

    if (pendingCount > 0) {
      throw new Error(
        `Test has ${pendingCount} pending expectation(s) that were never asserted. ` +
        `Did you forget to call assertOffenses() or assertNoOffenses()?`
      )
    }
  })

  const expectAt = (severity?: LintSeverity): ExpectOffense => (message, location) => {
    expectedOffenses.push({ message, severity, location: normalizeLocation(location) })
  }

  const assertNoOffenses = (html: string, options?: any | TestOptions) => {
    if (expectedOffenses.length > 0) {
      throw new Error("Cannot call assertNoOffenses() after registering expectations. Use assertOffenses() instead.")
    }

    hasAsserted = true

    expect(lint(html, options).offenses).toHaveLength(0)
  }

  const assertOffenses = (html: string, options?: any | TestOptions) => {
    if (expectedOffenses.length === 0) {
      throw new Error("Cannot call assertOffenses() with no expectations. Use assertNoOffenses() instead.")
    }

    hasAsserted = true

    const { offenses, configuredSeverity, fileName } = lint(html, options)
    const expected = expectedOffenses.splice(0)

    matchOffenses(expected, offenses, ruleName, configuredSeverity)

    expect(renderOffenses(highlighter, fileName, html, offenses, configuredSeverity)).toMatchSnapshot()
  }

  return {
    expectOffense: expectAt(),
    expectError: expectAt("error"),
    expectWarning: expectAt("warning"),
    expectInfo: expectAt("info"),
    expectHint: expectAt("hint"),
    assertOffenses,
    assertNoOffenses,
  }
}

function normalizeLocation(location?: LocationInput): ExpectedLocation | undefined {
  if (!Array.isArray(location)) return location

  const [line, column] = location

  return { line, column }
}

/**
 * Renders offenses the way the CLI shows them. The severity is only part of the output when it isn't the
 * one the rule is configured with, so that changing the severity of a rule doesn't change its snapshots.
 */
function renderOffenses(highlighter: Highlighter, fileName: string, html: string, offenses: LintOffense[], configuredSeverity: LintSeverity): string {
  const rendered = offenses.map(offense => {
    const severity = offense.severity === configuredSeverity ? "" : `[${offense.severity}] `
    const source = highlighter.highlightDiagnostic(fileName, offense, html, {
      showDiagnostic: false,
      wrapLines: false,
    })

    return `${severity}${offense.message} (${offense.rule})\n\n${stripAnsiColors(source).trimEnd()}\n`
  })

  return `\n${rendered.join("\n")}`
}

/**
 * Matches expected offenses to actual offenses in an order-independent way
 */
function matchOffenses(expected: ExpectedOffense[], actual: LintOffense[], ruleName: string, configuredSeverity: LintSeverity) {
  const unexpected = [...actual]

  const missing = expected.filter(expectation => {
    const index = unexpected.findIndex(offense => matches(expectation, offense, configuredSeverity))

    if (index === -1) return true

    unexpected.splice(index, 1)

    return false
  })

  if (missing.length === 0 && unexpected.length === 0) return

  const lines = [`Expected ${expected.length} offense(s) from rule "${ruleName}" and found ${actual.length}.`]

  if (missing.length > 0) {
    lines.push("Expected offense(s) not found:")
    missing.forEach(({ message, severity, location }) => {
      const position = [location?.line, location?.column].filter(part => part !== undefined).join(":")

      lines.push(`  - [${severity ?? configuredSeverity}] "${message}"${position ? ` at ${position}` : ""}`)
    })
  }

  if (unexpected.length > 0) {
    lines.push("Unexpected offense(s) found:")
    unexpected.forEach(({ message, severity, location }) => {
      lines.push(`  - [${severity}] "${message}" at ${location.start.line}:${location.start.column}`)
    })
  }

  throw new Error(lines.join("\n"))
}

function matches({ message, severity, location }: ExpectedOffense, offense: LintOffense, configuredSeverity: LintSeverity): boolean {
  const { start, end } = offense.location

  return message === offense.message
    && (severity ?? configuredSeverity) === offense.severity
    && (location?.line ?? start.line) === start.line
    && (location?.column ?? start.column) === start.column
    && (location?.endLine ?? end.line) === end.line
    && (location?.endColumn ?? end.column) === end.column
}
