import dedent from "dedent"

import { existsSync } from "node:fs"
import { resolve } from "node:path"
import { parseArgs } from "util"
import { Herb } from "@herb-tools/node-wasm"

import { THEME_NAMES, DEFAULT_THEME } from "@herb-tools/highlighter"
import { DIAGNOSTIC_SEVERITIES, isDiagnosticSeverity } from "@herb-tools/core"
import { FORMAT_OPTIONS, isStructuredFormat } from "./output-format.js"
import { FileProcessor } from "./file-processor.js"

import type { ThemeInput } from "@herb-tools/highlighter"
import type { DiagnosticSeverity } from "@herb-tools/core"
import type { FormatOption, OutputTarget } from "./output-format.js"

import { name, version, dependencies } from "../../package.json"

const STDOUT_PRECEDENCE = { format: 0, simple: 1, json: 2 } as const

interface RequestedOutput extends OutputTarget {
  flag: string
  precedence: number
}

export interface ParsedArguments {
  patterns: string[]
  configFile?: string
  formatOption: FormatOption
  outputs: OutputTarget[]
  showTiming: boolean
  theme: ThemeInput
  wrapLines: boolean
  truncateLines: boolean
  showFixDiff: boolean
  useGitHubActions: boolean
  fix: boolean
  fixUnsafe: boolean
  ignoreDisableComments: boolean
  updateCounters: boolean
  force: boolean
  init: boolean
  upgrade: boolean
  enable?: string[]
  disable?: string[]
  disableFailing: boolean
  loadCustomRules: boolean
  crossFile: boolean
  failLevel?: DiagnosticSeverity
  logLevel?: DiagnosticSeverity
  jobs: number
  only?: string[]
  allRules: boolean
}

export class ArgumentParser {
  private readonly usage = dedent`
    Usage: herb-lint [files|directories|glob-patterns...] [options]

    Arguments:
      files            Files, directories, or glob patterns to lint (defaults to configured extensions in .herb.yml)
                       Multiple arguments are supported (e.g., herb-lint file1.erb file2.erb dir/ "**/*.erb")

    Options:
      -h, --help                    show help
      -v, --version                 show version
      --init                        create a .herb.yml configuration file in the current directory
      --upgrade                     update .herb.yml version and disable all newly introduced rules
      --enable <rules>              enable the given rules in .herb.yml, creating the file if it doesn't exist
                                    accepts a comma-separated list and can be passed multiple times
                                    (e.g., herb-lint --enable html-no-title-attribute,html-no-style-elements)
      --disable <rules>             disable the given rules in .herb.yml, creating the file if it doesn't exist
                                    accepts a comma-separated list and can be passed multiple times
                                    (e.g., herb-lint --disable html-no-title-attribute,html-no-style-elements)
      --disable-failing             lint the codebase and disable all rules that have offenses in .herb.yml
      -c, --config-file <path>      explicitly specify path to .herb.yml config file
      --force                       force linting even if disabled in .herb.yml
      --only <rules>                only run the given rules, even if they are disabled in .herb.yml
                                    accepts a comma-separated list and can be passed multiple times
                                    (e.g., herb-lint --only html-img-require-alt,html-tag-name-lowercase)
      --all-rules                   run every rule, even if it is disabled in .herb.yml
                                    including rules that are disabled, not enabled by default,
                                    or introduced after the version in .herb.yml
      --fix                         automatically fix auto-correctable offenses
      --fix-unsafely                also apply unsafe auto-fixes (implies --fix)
      --ignore-disable-comments     report offenses even when suppressed with <%# herb:disable %> comments
                                    (also disables file-scoped counter suppression from <%# herb:disable rule N|all %>)
      --update-disable-counts       lint, then rewrite the count in each <%# herb:disable rule N %>
                                    entry (scoped to the given paths, or the whole tracked file set
                                    when no paths are passed) so its declared count matches reality
                                    (analogue of erb_lint -a; do not fold into --fix)
      --fail-level <severity>       exit with error code when diagnostics of this severity or higher are present (error|warning|info|hint) [default: error]
      --log-level <severity>        only report diagnostics of this severity or higher (error|warning|info|hint) [default: hint]
                                    lower-severity offenses are still counted in the summary, but aren't
                                    printed or annotated in CI
                                    --only and --all-rules lower this level unless it's passed explicitly
      --format <format>             output format (simple|detailed|json|junit) [default: detailed]
                                    can be passed multiple times to produce several outputs in one run
      --simple                      use simple output format (shortcut for --format simple)
      --json                        use JSON output format (shortcut for --format json)
      -o, --output-file <path>      write the preceding structured --format (json|junit) to a file instead of stdout
                                    (e.g., herb-lint --format detailed --format junit -o herb-lint.xml)
      --github                      enable GitHub Actions annotations (combines with --format)
      --no-github                   disable GitHub Actions annotations (even in GitHub Actions environment)
      --no-custom-rules             disable loading custom rules from project (custom rules are loaded by default from .herb/rules/**/*.{mjs,js})
      --no-cross-file               lint each file independently, skipping the partial index and render graph
                                    skips unused-suppression and stale-count checks for cross-file rules
                                    cannot be combined with --update-disable-counts, --upgrade or --disable-failing
      -j, --jobs <n>                number of parallel workers for linting files [default: auto, CPU cores up to 8]
                                    use "auto" to detect based on available CPU cores
      --theme                       syntax highlighting theme (${THEME_NAMES.join("|")}) or path to custom theme file [default: ${DEFAULT_THEME}]
      --no-color                    disable colored output
      --no-timing                   hide timing information
      --no-wrap-lines               disable line wrapping
      --truncate-lines              enable line truncation (mutually exclusive with line wrapping)
      --show-fix-diff               preview every correctable offense as a diff, past the point they are shown anyway
  `

  parse(argv: string[]): ParsedArguments {
    const { values, positionals, tokens } = parseArgs({
      args: argv.slice(2),
      tokens: true,
      options: {
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "v" },
        init: { type: "boolean" },
        upgrade: { type: "boolean" },
        enable: { type: "string", multiple: true },
        disable: { type: "string", multiple: true },
        "disable-failing": { type: "boolean" },
        "config-file": { type: "string", short: "c" },
        force: { type: "boolean" },
        only: { type: "string", multiple: true },
        "all-rules": { type: "boolean" },
        fix: { type: "boolean" },
        "fix-unsafely": { type: "boolean" },
        "ignore-disable-comments": { type: "boolean" },
        "update-disable-counts": { type: "boolean" },
        "fail-level": { type: "string" },
        "log-level": { type: "string" },
        format: { type: "string", multiple: true },
        simple: { type: "boolean" },
        json: { type: "boolean" },
        "output-file": { type: "string", short: "o", multiple: true },
        github: { type: "boolean" },
        "no-github": { type: "boolean" },
        theme: { type: "string" },
        "no-color": { type: "boolean" },
        "no-timing": { type: "boolean" },
        "no-wrap-lines": { type: "boolean" },
        "truncate-lines": { type: "boolean" },
        "show-fix-diff": { type: "boolean" },
        "no-custom-rules": { type: "boolean" },
        "no-cross-file": { type: "boolean" },
        jobs: { type: "string", short: "j" }
      },
      allowPositionals: true
    })

    if (values.help) {
      console.log(this.usage)
      process.exit(0)
    }

    if (values.version) {
      console.log("Versions:")
      console.log(`  ${name}@${version}`)
      console.log(`  @herb-tools/printer@${dependencies["@herb-tools/printer"]}`)
      console.log(`  ${Herb.version}`.split(", ").join("\n  "))
      process.exit(0)
    }

    const isGitHubActions = process.env.GITHUB_ACTIONS === "true"

    const outputs = this.parseOutputs(tokens)
    const stdoutOutput = outputs.find(output => output.path === undefined)
    const formatOption = (stdoutOutput ?? outputs[0]).format

    const structuredStdoutFormat = stdoutOutput && isStructuredFormat(stdoutOutput.format) ? stdoutOutput.format : undefined

    if (values.github && !values["no-github"] && structuredStdoutFormat) {
      console.error(`Error: --github cannot be used with --format ${structuredStdoutFormat} on stdout. Use --output-file to write the report to a file.`)
      process.exit(1)
    }

    const useGitHubActions = (values.github || isGitHubActions) && !values["no-github"] && !structuredStdoutFormat

    if (values["no-color"]) {
      process.env.NO_COLOR = "1"
    }

    const showTiming = !values["no-timing"]

    let wrapLines = !values["no-wrap-lines"]
    let truncateLines = false

    if (values["truncate-lines"]) {
      truncateLines = true
      wrapLines = false
    }

    if (!values["no-wrap-lines"] && values["truncate-lines"]) {
      console.error("Error: Line wrapping and --truncate-lines cannot be used together. Use --no-wrap-lines with --truncate-lines.")
      process.exit(1)
    }

    const theme = values.theme || DEFAULT_THEME
    const patterns = this.getFilePatterns(positionals)
    const fixUnsafe = values["fix-unsafely"] || false
    const fix = values.fix || fixUnsafe  // --fix-unsafely implies --fix
    const force = !!values.force
    const ignoreDisableComments = values["ignore-disable-comments"] || false
    const updateCounters = values["update-disable-counts"] || false
    const configFile = values["config-file"]
    const init = values.init || false
    const upgrade = values.upgrade || false
    const disableFailing = values["disable-failing"] || false
    const loadCustomRules = !values["no-custom-rules"]
    const crossFile = !values["no-cross-file"]

    if (!crossFile) {
      const conflicting = [
        updateCounters && "--update-disable-counts",
        upgrade && "--upgrade",
        disableFailing && "--disable-failing",
      ].find(Boolean)

      if (conflicting) {
        console.error(`Error: --no-cross-file and ${conflicting} can't be combined.`)
        process.exit(1)
      }
    }

    const allRules = values["all-rules"] || false

    const only = this.parseRuleNames(values.only, "--only")
    const enable = this.parseRuleNames(values.enable, "--enable")
    const disable = this.parseRuleNames(values.disable, "--disable")

    if (only && allRules) {
      console.error(`Error: --only and --all-rules can't be combined.`)
      process.exit(1)
    }

    if (enable && disable) {
      console.error("Error: --enable and --disable can't be combined.")
      process.exit(1)
    }

    const ruleNames = enable ?? disable

    if (ruleNames) {
      const action = enable ? "enable" : "disable"
      const conflicting = [
        init && "--init",
        upgrade && "--upgrade",
        disableFailing && "--disable-failing",
        updateCounters && "--update-disable-counts",
        fixUnsafe && "--fix-unsafely",
        fix && "--fix",
        only && "--only",
        allRules && "--all-rules",
      ].find(Boolean)

      if (conflicting) {
        console.error(`Error: --${action} and ${conflicting} can't be combined.`)
        process.exit(1)
      }

      const missingPath = patterns.find(pattern => !existsSync(pattern))

      if (missingPath) {
        console.error(`Error: "${missingPath}" doesn't exist. To ${action} multiple rules, separate them with commas (e.g., --${action} ${[...ruleNames, missingPath].join(",")}).`)
        process.exit(1)
      }
    }

    const failLevel = this.parseSeverity(values["fail-level"], "--fail-level")
    const logLevel = this.parseSeverity(values["log-level"], "--log-level")

    let jobs = FileProcessor.defaultJobs()

    if (values.jobs && values.jobs !== "auto") {
      const parsed = parseInt(values.jobs, 10)

      if (isNaN(parsed) || parsed < 1) {
        console.error(`Error: Invalid --jobs value "${values.jobs}". Must be a positive integer or "auto".`)
        process.exit(1)
      }

      jobs = parsed
    }

    return { patterns, configFile, formatOption, outputs, showTiming, theme, wrapLines, truncateLines, showFixDiff: values["show-fix-diff"] === true, useGitHubActions, fix, fixUnsafe, ignoreDisableComments, updateCounters, force, init, upgrade, enable, disable, disableFailing, loadCustomRules, crossFile, failLevel, logLevel, jobs, only, allRules }
  }

  private parseOutputs(tokens: NonNullable<ReturnType<typeof parseArgs>["tokens"]>): OutputTarget[] {
    const outputs: RequestedOutput[] = []

    for (const token of tokens) {
      if (token.kind !== "option") continue

      if (token.name === "format") {
        const format = FORMAT_OPTIONS.find(option => option === token.value) ?? "detailed"

        outputs.push({ format, flag: `--format ${token.value}`, precedence: STDOUT_PRECEDENCE.format })
      } else if (token.name === "simple" || token.name === "json") {
        outputs.push({ format: token.name, flag: `--${token.name}`, precedence: STDOUT_PRECEDENCE[token.name] })
      } else if (token.name === "output-file") {
        const output = outputs[outputs.length - 1]
        const path = token.value ?? ""

        if (!output) {
          console.error(`Error: --output-file must come after the --format it applies to (e.g., --format json --output-file ${path || "herb-lint.json"}).`)
          process.exit(1)
        }

        if (path === "" || path === "-") {
          console.error(`Error: --output-file needs a file path, but got "${path}". Leave out --output-file to write to stdout.`)
          process.exit(1)
        }

        if (!isStructuredFormat(output.format)) {
          console.error(`Error: --output-file only supports the json and junit formats, but it follows ${output.flag}.`)
          process.exit(1)
        }

        if (output.path !== undefined) {
          console.error(`Error: ${output.flag} can only be written to one --output-file. Pass ${output.flag} again for another file.`)
          process.exit(1)
        }

        if (outputs.some(other => other.path !== undefined && resolve(other.path) === resolve(path))) {
          console.error(`Error: --output-file ${path} is used for more than one format.`)
          process.exit(1)
        }

        output.path = path
      }
    }

    const stdoutOutput = outputs.filter(output => output.path === undefined).reduce<RequestedOutput | undefined>((selected, output) => selected && selected.precedence > output.precedence ? selected : output, undefined)
    const fileOutputs = outputs.filter(output => output.path !== undefined)
    const selected = stdoutOutput ? [stdoutOutput, ...fileOutputs] : fileOutputs

    if (selected.length === 0) {
      return [{ format: "detailed" }]
    }

    return selected.map(({ format, path }) => ({ format, path }))
  }

  private parseRuleNames(values: string[] | undefined, flag: string): string[] | undefined {
    if (!values) return undefined

    const ruleNames = [...new Set(values.flatMap(value => value.split(",")).map(ruleName => ruleName.trim()).filter(Boolean))]

    if (ruleNames.length === 0) {
      console.error(`Error: ${flag} requires at least one rule name.`)
      process.exit(1)
    }

    return ruleNames
  }

  private parseSeverity(value: string | undefined, flag: string): DiagnosticSeverity | undefined {
    if (!value) return undefined

    if (!isDiagnosticSeverity(value)) {
      console.error(`Error: Invalid ${flag} value "${value}". Must be one of: ${DIAGNOSTIC_SEVERITIES.join(", ")}`)
      process.exit(1)
    }

    return value
  }

  private getFilePatterns(positionals: string[]): string[] {
    return positionals
  }
}
