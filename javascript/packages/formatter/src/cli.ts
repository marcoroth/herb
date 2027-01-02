import dedent from "dedent"

import { readFileSync, writeFileSync, statSync, fstatSync, existsSync } from "fs"
import { convertPathToPattern } from "tinyglobby"
import { isAbsolute, posix, resolve, relative, sep } from "path"
import { parseArgs } from "util"
import { name, version, dependencies } from "../package.json"

import { colorize } from "@herb-tools/highlighter"
import { addHerbExtensionRecommendation, getExtensionsJsonRelativePath, addTypeScriptContentMapper, CONTENT_MAPPER_PACKAGE, HERB_TSCONFIG_FILE } from "@herb-tools/config"

import { Herb } from "@herb-tools/node-wasm"
import { Config } from "@herb-tools/config"

import { Formatter } from "./formatter.js"
import { SummaryReporter, plainTemplateHint } from "./cli/summary-reporter.js"
import { ASTRewriter, StringRewriter, CustomRewriterLoader, builtinRewriters, isASTRewriterClass, isStringRewriterClass } from "@herb-tools/rewriter/loader"

import type { SkippedFile } from "./cli/summary-reporter.js"

const pluralize = (count: number, singular: string, plural: string = singular + 's'): string => {
  return count === 1 ? singular : plural
}

type ProcessOptions = {
  forcedPatterns: string[]
  isCheckMode: boolean
  isQuietMode: boolean
  selectedByPattern: boolean
  startTime: number
  startDate: Date
}

export class CLI {
  protected projectPath: string = process.cwd()

  protected relativeToProject(filePath: string, projectRoot: string): string {
    const relativePath = relative(projectRoot, filePath)
    const outsideProject = relativePath === '..' || relativePath.startsWith('..' + sep) || isAbsolute(relativePath)

    return outsideProject ? filePath : relativePath
  }

  protected determineProjectPath(patterns: string[]): void {
    const pattern = patterns[0]

    if (pattern && pattern !== '-') {
      const resolvedPattern = resolve(pattern)

      if (existsSync(resolvedPattern)) {
        this.projectPath = Config.findProjectRootSync(resolvedPattern)
      } else {
        const baseDir = pattern.split(/[*?{[\]]/)[0].replace(/\/$/, '')

        if (baseDir && existsSync(baseDir)) {
          this.projectPath = Config.findProjectRootSync(resolve(baseDir))
        }
      }
    }
  }

  private usage = dedent`
    Usage: herb-format [files|directories|glob-patterns...] [options]

    Arguments:
      files|directories|glob-patterns  Files, directories, or glob patterns to format, or '-' for stdin
                                       Multiple arguments are supported (e.g., herb-format file1.erb file2.erb dir/)
                                       Omit to format all configured files in current directory

    Options:
      -c, --check                     check if files are formatted without modifying them
      -h, --help                      show help
      -v, --version                   show version
      --init                          create a .herb.yml configuration file in the current directory
      --config-file <path>            explicitly specify path to .herb.yml config file
      --force                         force formatting even if disabled in .herb.yml
      --indent-width <number>         number of spaces per indentation level (default: 2)
      --indent-style <space|tab>      character used for indentation (default: space)
      --max-line-length <number>      maximum line length before wrapping (default: 80)
      -q, --quiet                     only print problems, without notices and the summary

    Examples:
      herb-format                                 # Format all configured files in current directory
      herb-format index.html.erb                  # Format and write single file
      herb-format templates/index.html.erb        # Format and write single file
      herb-format templates/                      # Format all configured files within the given directory
      herb-format "templates/**/*.html.erb"       # Format all \`**/*.html.erb\` files in the templates/ directory
      herb-format "**/*.html.erb"                 # Format all \`*.html.erb\` files using glob pattern
      herb-format --force "**/*.xml.erb"          # Format files not covered by the configured patterns

      herb-format --check                         # Check if all configured files are formatted
      herb-format --check templates/              # Check if all configured files in templates/ are formatted

      herb-format --force                         # Format even if disabled in project config
      herb-format --indent-width 4                # Format with 4-space indentation
      herb-format --indent-style tab              # Format with tab indentation
      herb-format --max-line-length 100           # Format with 100-character line limit
      cat template.html.erb | herb-format         # Format from stdin to stdout
  `

  private parseArguments() {
    const { values, positionals } = parseArgs({
      args: process.argv.slice(2),
      options: {
        help: { type: "boolean", short: "h" },
        force: { type: "boolean" },
        version: { type: "boolean", short: "v" },
        check: { type: "boolean", short: "c" },
        quiet: { type: "boolean", short: "q" },
        init: { type: "boolean" },
        "config-file": { type: "string" },
        "indent-width": { type: "string" },
        "indent-style": { type: "string" },
        "max-line-length": { type: "string" }
      },
      allowPositionals: true
    })

    if (values.help) {
      console.log(this.usage)
      process.exit(0)
    }

    let indentWidth: number | undefined

    if (values["indent-width"]) {
      const parsed = parseInt(values["indent-width"], 10)
      if (isNaN(parsed) || parsed < 1) {
        console.error(
          `Invalid indent-width: ${values["indent-width"]}. Must be a positive integer.`,
        )
        process.exit(1)
      }
      indentWidth = parsed
    }

    let indentStyle: "space" | "tab" | undefined

    if (values["indent-style"]) {
      if (values["indent-style"] !== "space" && values["indent-style"] !== "tab") {
        console.error(
          `Invalid indent-style: ${values["indent-style"]}. Must be "space" or "tab".`,
        )
        process.exit(1)
      }
      indentStyle = values["indent-style"]
    }

    let maxLineLength: number | undefined

    if (values["max-line-length"]) {
      const parsed = parseInt(values["max-line-length"], 10)
      if (isNaN(parsed) || parsed < 1) {
        console.error(
          `Invalid max-line-length: ${values["max-line-length"]}. Must be a positive integer.`,
        )
        process.exit(1)
      }
      maxLineLength = parsed
    }

    return {
      positionals,
      isCheckMode: values.check ?? false,
      isVersionMode: values.version,
      isForceMode: values.force ?? false,
      isInitMode: values.init,
      isQuietMode: values.quiet ?? false,
      configFile: values["config-file"],
      indentWidth,
      indentStyle,
      maxLineLength
    }
  }

  async run() {
    const { positionals, isCheckMode, isVersionMode, isForceMode, isInitMode, isQuietMode, configFile, indentWidth, indentStyle, maxLineLength } = this.parseArguments()

    const startTime = Date.now()
    const startDate = new Date()

    try {
      await Herb.load()

      if (isVersionMode) {
        console.log("Versions:")
        console.log(`  ${name}@${version}`)
        console.log(`  @herb-tools/printer@${dependencies['@herb-tools/printer']}`)
        console.log(`  ${Herb.version}`.split(", ").join("\n  "))

        process.exit(0)
      }

      if (positionals.includes('-') && positionals.length > 1) {
        console.error("Error: Cannot mix stdin ('-') with file arguments")
        process.exit(1)
      }

      this.determineProjectPath(positionals)

      const file = positionals[0]
      const isUsingStdin = (!file && !isCheckMode && this.hasStdinInput()) || file === "-"

      if (isInitMode) {
        const configPath = configFile || this.projectPath

        if (Config.exists(configPath)) {
          const fullPath = configFile || Config.configPathFromProjectPath(this.projectPath)
          console.log(`\n✗ Configuration file already exists at ${fullPath}`)
          console.log(`  Use --config-file to specify a different location.\n`)
          process.exit(1)
        }

        const createdPath = await Config.createConfigFile(configPath, version, { formatter: { enabled: true } }).catch((error: Error) => {
          console.error(`\n✗ Configuration could not be created at ${configFile ? resolve(configFile) : Config.configPathFromProjectPath(this.projectPath)}`)
          console.error(`  ${error.message}\n`)
          process.exit(1)
        })

        const initProjectPath = configFile ? resolve(configFile) : this.projectPath
        const projectDir = statSync(initProjectPath).isDirectory() ? initProjectPath : resolve(initProjectPath, '..')
        const extensionAdded = addHerbExtensionRecommendation(projectDir)
        const contentMapper = addTypeScriptContentMapper(projectDir)

        console.log(`\n✓ Configuration initialized at ${createdPath}`)

        if (extensionAdded) {
          console.log(`✓ VSCode extension recommended in ${getExtensionsJsonRelativePath()}`)
        }

        if (contentMapper) {
          console.log(`✓ Type checking for templates set up in ${HERB_TSCONFIG_FILE}`)
          console.log(`  Install ${CONTENT_MAPPER_PACKAGE} and run: tsc -p ${HERB_TSCONFIG_FILE} --noEmit --runExternalCode`)

          if (!contentMapper.referenced) {
            console.log(`  To see the errors in your editor, add { "path": "./${HERB_TSCONFIG_FILE}" } to "references" in your tsconfig.json`)
          }
        }

        console.log(`  Formatter is enabled by default.`)
        console.log(`  Edit this file to customize linter and formatter settings.\n`)

        process.exit(0)
      }

      const config = await Config.loadForCLI(configFile || this.projectPath, version, false, { quiet: isQuietMode })
      const hasConfigFile = Config.exists(config.projectPath)
      const formatterConfig = config.formatter || {}

      if (hasConfigFile && formatterConfig.enabled === false && !isForceMode) {
        console.error("Formatter is disabled in .herb.yml configuration.")
        console.error("To enable formatting, set formatter.enabled: true in .herb.yml")
        console.error("Or use --force to format anyway.")

        if (isUsingStdin) {
          process.stdout.write(await this.readStdin())
        }

        return
      }

      if (isForceMode && hasConfigFile && formatterConfig.enabled === false) {
        console.error("⚠️  Forcing formatter run (disabled in .herb.yml)")
        console.error()
      }

      if (!isQuietMode) {
        console.error()
        console.error("⚠️  Experimental Preview: The formatter is in early development. Please report any unexpected behavior or bugs to https://github.com/marcoroth/herb/issues/new?template=formatting-issue.md")
        console.error()
      }

      if (indentWidth !== undefined) {
        formatterConfig.indentWidth = indentWidth
      }

      if (indentStyle !== undefined) {
        formatterConfig.indentStyle = indentStyle
      }

      if (maxLineLength !== undefined) {
        formatterConfig.maxLineLength = maxLineLength
      }

      const preRewriters: ASTRewriter[] = []
      const postRewriters: StringRewriter[] = []
      const rewriterBaseDirs = new Map<string, string>()
      const rewriterNames = { pre: formatterConfig.rewriter?.pre || [], post: formatterConfig.rewriter?.post || [] }

      if (formatterConfig.rewriter && (rewriterNames.pre.length > 0 || rewriterNames.post.length > 0)) {
        const baseDir = config.projectPath || process.cwd()
        const warnings: string[] = []
        const allRewriterClasses: any[] = []

        allRewriterClasses.push(...builtinRewriters)

        const projectRoot = Config.findProjectRootSync(this.projectPath)
        const rewriterDirectories = [...new Set([projectRoot, baseDir])]
        const loader = new CustomRewriterLoader({ baseDir: rewriterDirectories })
        const { rewriters: customRewriters, rewriterInfo, duplicateWarnings } = await loader.loadRewritersWithInfo()

        for (const { name, baseDir: rewriterBaseDir } of rewriterInfo) {
          rewriterBaseDirs.set(name, rewriterBaseDir)
        }

        if (customRewriters.length > 0 && !isQuietMode) {
          console.error(colorize(`\nLoaded ${customRewriters.length} custom ${pluralize(customRewriters.length, 'rewriter')}:`, "green"))

          for (const { name, path } of rewriterInfo) {
            const relativePath = this.relativeToProject(path, projectRoot)

            console.error(colorize(`  • ${name}`, "cyan") + colorize(` (${relativePath})`, "dim"))
          }

          console.error()
        }

        allRewriterClasses.push(...customRewriters)
        warnings.push(...duplicateWarnings)

        const rewriterMap = new Map<string, any>()
        for (const RewriterClass of allRewriterClasses) {
          const instance = new RewriterClass()

          if (rewriterMap.has(instance.name)) {
            warnings.push(`Rewriter "${instance.name}" is defined multiple times. Using the last definition.`)
          }

          rewriterMap.set(instance.name, RewriterClass)
        }

        for (const name of rewriterNames.pre) {
          const RewriterClass = rewriterMap.get(name)

          if (!RewriterClass) {
            warnings.push(`Pre-format rewriter "${name}" not found. Skipping.`)
            continue
          }

          if (!isASTRewriterClass(RewriterClass)) {
            warnings.push(`Rewriter "${name}" is not a pre-format rewriter. Skipping.`)

            continue
          }

          const instance = new RewriterClass()
          try {
            await instance.initialize({ baseDir: rewriterBaseDirs.get(name) ?? baseDir })
            preRewriters.push(instance)
          } catch (error) {
            warnings.push(`Failed to initialize pre-format rewriter "${name}": ${error}`)
          }
        }

        for (const name of rewriterNames.post) {
          const RewriterClass = rewriterMap.get(name)

          if (!RewriterClass) {
            warnings.push(`Post-format rewriter "${name}" not found. Skipping.`)

            continue
          }

          if (!isStringRewriterClass(RewriterClass)) {
            warnings.push(`Rewriter "${name}" is not a post-format rewriter. Skipping.`)

            continue
          }

          const instance = new RewriterClass()

          try {
            await instance.initialize({ baseDir: rewriterBaseDirs.get(name) ?? baseDir })

            postRewriters.push(instance)
          } catch (error) {
            warnings.push(`Failed to initialize post-format rewriter "${name}": ${error}`)
          }
        }

        if (!isQuietMode && (preRewriters.length > 0 || postRewriters.length > 0)) {
          const customRewriterPaths = new Map(rewriterInfo.map(r => [r.name, r.path]))

          if (preRewriters.length > 0) {
            console.error(colorize(`\nUsing ${preRewriters.length} pre-format ${pluralize(preRewriters.length, 'rewriter')}:`, "green"))

            for (const rewriter of preRewriters) {
              const customPath = customRewriterPaths.get(rewriter.name)

              if (customPath) {
                const relativePath = this.relativeToProject(customPath, projectRoot)
                console.error(colorize(`  • ${rewriter.name}`, "cyan") + colorize(` (${relativePath})`, "dim"))
              } else {
                console.error(colorize(`  • ${rewriter.name}`, "cyan") + colorize(` (built-in)`, "dim"))
              }
            }

            console.error()
          }

          if (postRewriters.length > 0) {
            console.error(colorize(`\nUsing ${postRewriters.length} post-format ${pluralize(postRewriters.length, 'rewriter')}:`, "green"))

            for (const rewriter of postRewriters) {
              const customPath = customRewriterPaths.get(rewriter.name)

              if (customPath) {
                const relativePath = this.relativeToProject(customPath, projectRoot)
                console.error(colorize(`  • ${rewriter.name}`, "cyan") + colorize(` (${relativePath})`, "dim"))
              } else {
                console.error(colorize(`  • ${rewriter.name}`, "cyan") + colorize(` (built-in)`, "dim"))
              }
            }

            console.error()
          }
        }

        if (warnings.length > 0) {
          warnings.forEach(warning => console.error(`⚠️  ${warning}`))
          console.error()
        }
      }

      const formatter = Formatter.from(Herb, config, { preRewriters, postRewriters, rewriterBaseDirs: Object.fromEntries(rewriterBaseDirs) })

      if (isUsingStdin) {
        if (isCheckMode) {
          console.error("Error: --check mode is not supported with stdin")

          process.exit(1)
        }

        const source = await this.readStdin()
        const result = formatter.format(source)
        const output = result.endsWith('\n') ? result : result + '\n'

        process.stdout.write(output)
      } else if (positionals.length > 0) {
        const allFiles: string[] = []

        let hasErrors = false
        let selectedByPattern = false

        for (const pattern of positionals) {
          try {
            const { files, isExplicitFile } = await this.resolvePatternToFiles(pattern, config, isForceMode)

            selectedByPattern ||= !isExplicitFile

            if (files.length === 0) {
              const isLikelySpecificFile = !pattern.includes('*') && !pattern.includes('?') &&
                                           !pattern.includes('[') && !pattern.includes('{')

              if (isLikelySpecificFile) {
                continue
              } else {
                if (positionals.length > 1) {
                  console.log(`No files found matching pattern: ${pattern}`)
                }

                continue
              }
            }

            allFiles.push(...files)
          } catch (error: any) {
            console.error(`Error: ${error.message}`)
            hasErrors = true
            break
          }
        }

        if (hasErrors) {
          process.exit(1)
        }

        if (allFiles.length === 0) {
          const message = `No files found matching patterns: ${positionals.join(', ')}`

          if (selectedByPattern) {
            console.error(`${colorize("✗", "brightRed")} ${message}`)
            process.exit(1)
          }

          console.log(message)
          process.exit(0)
        }

        const files = this.rejectUnsupportedFiles([...new Set(allFiles)], config, positionals, isForceMode, isQuietMode)

        if (files.length === 0) {
          this.exitWithEverythingSkipped(isCheckMode, selectedByPattern)
        }

        this.processFiles(files, formatter, config, {
          forcedPatterns: isForceMode ? positionals : [],
          isCheckMode,
          isQuietMode,
          selectedByPattern,
          startTime,
          startDate
        })
      } else {
        const files = await config.findFilesForTool('formatter', process.cwd())

        if (files.length === 0) {
          console.log(`No files found matching configured patterns`)

          process.exit(0)
        }

        this.processFiles(files, formatter, config, {
          forcedPatterns: [],
          isCheckMode,
          isQuietMode,
          selectedByPattern: true,
          startTime,
          startDate
        })
      }
    } catch (error) {
      console.error(error)

      process.exit(1)
    }
  }

  private processFiles(files: string[], formatter: Formatter, config: Config, options: ProcessOptions): void {
    const { forcedPatterns, isCheckMode, isQuietMode, selectedByPattern, startTime, startDate } = options
    const changedFiles: string[] = []
    const skippedFiles: SkippedFile[] = []

    let erroredCount = 0

    for (const filePath of files) {
      const displayPath = relative(process.cwd(), filePath)

      if (!this.isFormatIncluded(filePath, config, forcedPatterns)) {
        skippedFiles.push({ path: displayPath, reason: "unsupported-file-type", errorCount: 0 })

        continue
      }

      try {
        const source = readFileSync(filePath, "utf-8")
        const { output: formatted, skipped, errorCount } = formatter.formatWithResult(source, {}, filePath)

        if (skipped) {
          skippedFiles.push({ path: displayPath, reason: skipped, errorCount })

          continue
        }

        const output = formatted.endsWith("\n") ? formatted : formatted + "\n"

        if (output !== source) {
          changedFiles.push(displayPath)

          if (!isCheckMode) {
            writeFileSync(filePath, output, "utf-8")

            if (!isQuietMode) {
              console.log(`${colorize("✓", "brightGreen")} ${colorize("Formatted:", "green")} ${colorize(displayPath, "cyan")}`)
            }
          }
        }
      } catch (error) {
        erroredCount++

        console.error(`Error formatting ${displayPath}:`, error)
      }
    }

    const reporter = new SummaryReporter()
    const unsupportedFiles = skippedFiles.filter(file => file.reason === "unsupported-file-type")

    const data = {
      fileCount: files.length,
      changedFiles,
      skippedFiles,
      erroredCount,
      isCheckMode,
      isQuietMode,
      plainTemplatePattern: config.plainTemplatePatternFor(unsupportedFiles.map(file => resolve(file.path))),
      startTime,
      startDate,
      showTiming: true
    }

    if (isCheckMode && changedFiles.length > 0) {
      console.log(`\nThe following ${pluralize(changedFiles.length, "file is", "files are")} not formatted:`)
      changedFiles.forEach(file => console.log(`  ${colorize(file, "cyan")}`))
    }

    reporter.displaySkipped(data)

    if (!isQuietMode) {
      reporter.displaySummary(data)
    }

    if (unsupportedFiles.length === files.length) {
      console.error()
      this.exitWithEverythingSkipped(isCheckMode, selectedByPattern)
    }

    process.exit(isCheckMode && changedFiles.length > 0 ? 1 : 0)
  }

  /**
   * Fail when a glob, a directory or the configured patterns selected only files the formatter can't process.
   * Git hooks pass the paths of staged files, which may all be unrelated, so explicit paths alone don't fail.
   */
  private exitWithEverythingSkipped(isCheckMode: boolean, selectedByPattern: boolean): never {
    const message = `No files were ${isCheckMode ? "checked" : "formatted"} because every matching file was skipped.`

    console.error(selectedByPattern ? `${colorize("✗", "brightRed")} ${message}` : message)
    process.exit(selectedByPattern ? 1 : 0)
  }

  private isFormatIncluded(file: string, config: Config, patterns: string[]): boolean {
    const filePath = resolve(file)

    if (patterns.some(pattern => resolve(pattern) === filePath)) return true

    const workingDirectory = convertPathToPattern(process.cwd())
    const absolutePatterns = patterns.map(pattern => isAbsolute(pattern) ? pattern : posix.join(workingDirectory, pattern))

    return config.isTemplateFormatIncludedForTool(filePath, "formatter", absolutePatterns)
  }

  private rejectUnsupportedFiles(files: string[], config: Config, patterns: string[], isForceMode: boolean, isQuietMode: boolean): string[] {
    if (isForceMode) {
      return files
    }

    const supported = files.filter(file => config.isPathIncludedForTool(file, 'formatter'))
    const unsupported = files.filter(file => !config.isPathIncludedForTool(file, 'formatter'))

    if (unsupported.length === 0 || (isQuietMode && supported.length > 0)) {
      return supported
    }

    const verb = unsupported.length === 1 ? "doesn't" : "don't"
    const pronoun = unsupported.length === 1 ? "it" : "them"

    console.error(`⚠️  Skipped ${unsupported.length} ${pluralize(unsupported.length, 'file')} that ${verb} match the configured file patterns${isQuietMode ? "." : ":"}`)

    if (!isQuietMode) {
      for (const file of unsupported) {
        console.error(`  ${colorize(relative(process.cwd(), resolve(file)), "cyan")}`)
      }
    }

    const plainTemplatePattern = config.plainTemplatePatternFor(unsupported.map(file => resolve(file)))

    if (plainTemplatePattern) {
      console.error(`   ${plainTemplateHint(plainTemplatePattern)}`)
    }

    if (unsupported.every(file => this.isFormatIncluded(file, config, patterns))) {
      console.error(`   Use --force to format ${pronoun} anyway.`)
    } else if (!plainTemplatePattern || !unsupported.every(file => Config.isPlainTemplate(file))) {
      console.error(`   Use --force with the file path or a pattern that names the format, such as "**/*.text.erb", to format ${pronoun} anyway.`)
    }

    console.error()

    return supported
  }

  private hasStdinInput(): boolean {
    if (process.stdin.isTTY) {
      return false
    }

    try {
      const stats = fstatSync(0)

      return stats.isFIFO() || stats.isFile() || stats.isSocket()
    } catch {
      return false
    }
  }

  private async readStdin(): Promise<string> {
    const chunks: Buffer[] = []

    for await (const chunk of process.stdin) {
      chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk)
    }

    return Buffer.concat(chunks).toString("utf8")
  }

  private async resolvePatternToFiles(pattern: string, config: Config, isForceMode: boolean): Promise<{ files: string[], isExplicitFile: boolean }> {
    let isDirectory = false
    let isFile = false

    try {
      const stats = statSync(pattern)
      isDirectory = stats.isDirectory()
      isFile = stats.isFile()
    } catch {
      // Not a file/directory, treat as glob pattern
    }

    if (isDirectory) {
      return { files: await config.findFilesForTool('formatter', resolve(pattern)), isExplicitFile: false }
    } else if (isFile) {
      if (config.isPathExcludedForTool(pattern, 'formatter', process.cwd())) {
        if (!isForceMode) {
          console.error(`⚠️  File ${pattern} is excluded by configuration patterns.`)
          console.error(`   Use --force to format it anyway.\n`)
          return { files: [], isExplicitFile: true }
        } else {
          console.error(`⚠️  Forcing formatter on excluded file: ${pattern}`)
          console.error()
          return { files: [pattern], isExplicitFile: true }
        }
      }

      return { files: [pattern], isExplicitFile: true }
    }

    const files = await config.globFilesForTool('formatter', pattern)

    if (files.length === 0) {
      try {
        statSync(pattern)
      } catch {
        if (!pattern.includes('*') && !pattern.includes('?') && !pattern.includes('[') && !pattern.includes('{')) {
          throw new Error(`Cannot access '${pattern}': ENOENT: no such file or directory`)
        }
      }
    }

    return { files: files.sort(), isExplicitFile: false }
  }
}
