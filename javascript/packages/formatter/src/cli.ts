import dedent from "dedent"

import { readFileSync, writeFileSync, statSync, fstatSync, existsSync } from "fs"
import { convertPathToPattern, glob } from "tinyglobby"
import { isAbsolute, posix, resolve, relative, sep } from "path"
import { parseArgs } from "util"
import { name, version, dependencies } from "../package.json"

import { colorize } from "@herb-tools/highlighter"
import { addHerbExtensionRecommendation, getExtensionsJsonRelativePath } from "@herb-tools/config"

import { Herb } from "@herb-tools/node-wasm"
import { Config } from "@herb-tools/config"

import { Formatter } from "./formatter.js"
import { SummaryReporter } from "./cli/summary-reporter.js"
import { ASTRewriter, StringRewriter, CustomRewriterLoader, builtinRewriters, isASTRewriterClass, isStringRewriterClass } from "@herb-tools/rewriter/loader"

import type { SkippedFile } from "./cli/summary-reporter.js"

const pluralize = (count: number, singular: string, plural: string = singular + 's'): string => {
  return count === 1 ? singular : plural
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
      -q, --quiet                     suppress log output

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
      isCheckMode: values.check,
      isVersionMode: values.version,
      isForceMode: values.force,
      isInitMode: values.init,
      isQuietMode: values.quiet,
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

        const config = await Config.loadForCLI(configPath, version, true)

        await Config.mutateConfigFile(config.path, {
          formatter: {
            enabled: true
          }
        })

        const initProjectPath = configFile ? resolve(configFile) : this.projectPath
        const projectDir = statSync(initProjectPath).isDirectory() ? initProjectPath : resolve(initProjectPath, '..')
        const extensionAdded = addHerbExtensionRecommendation(projectDir)

        console.log(`\n✓ Configuration initialized at ${config.path}`)

        if (extensionAdded) {
          console.log(`✓ VSCode extension recommended in ${getExtensionsJsonRelativePath()}`)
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

        if (customRewriters.length > 0) {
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

        if (preRewriters.length > 0 || postRewriters.length > 0) {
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

        for (const pattern of positionals) {
          try {
            const files = await this.resolvePatternToFiles(pattern, config, isForceMode)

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

        const files = this.rejectUnsupportedFiles([...new Set(allFiles)], config, positionals, isForceMode)

        if (files.length === 0) {
          console.log(`No files found matching patterns: ${positionals.join(', ')}`)
          process.exit(0)
        }

        this.processFiles(files, formatter, config, isForceMode ? positionals : [], isCheckMode, startTime, startDate)
      } else {
        const files = await this.findFilesInDirectory(process.cwd(), config)

        if (files.length === 0) {
          console.log(`No files found matching configured patterns`)

          process.exit(0)
        }

        this.processFiles(files, formatter, config, isForceMode ? positionals : [], isCheckMode, startTime, startDate)
      }
    } catch (error) {
      console.error(error)

      process.exit(1)
    }
  }

  private processFiles(files: string[], formatter: Formatter, config: Config, forcedPatterns: string[], isCheckMode: boolean = false, startTime: number = Date.now(), startDate: Date = new Date()): void {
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
            console.log(`${colorize("✓", "brightGreen")} ${colorize("Formatted:", "green")} ${colorize(displayPath, "cyan")}`)
          }
        }
      } catch (error) {
        erroredCount++

        console.error(`Error formatting ${displayPath}:`, error)
      }
    }

    const reporter = new SummaryReporter()

    const data = {
      fileCount: files.length,
      changedFiles,
      skippedFiles,
      erroredCount,
      isCheckMode,
      startTime,
      startDate,
      showTiming: true
    }

    if (isCheckMode && changedFiles.length > 0) {
      console.log(`\nThe following ${pluralize(changedFiles.length, "file is", "files are")} not formatted:`)
      changedFiles.forEach(file => console.log(`  ${colorize(file, "cyan")}`))
    }

    reporter.displaySkipped(data)
    reporter.displaySummary(data)

    process.exit(isCheckMode && changedFiles.length > 0 ? 1 : 0)
  }

  private isFormatIncluded(file: string, config: Config, patterns: string[]): boolean {
    const filePath = resolve(file)

    if (patterns.some(pattern => resolve(pattern) === filePath)) return true

    const workingDirectory = convertPathToPattern(process.cwd())
    const absolutePatterns = patterns.map(pattern => isAbsolute(pattern) ? pattern : posix.join(workingDirectory, pattern))

    return config.isTemplateFormatIncludedForTool(filePath, "formatter", absolutePatterns)
  }

  private rejectUnsupportedFiles(files: string[], config: Config, patterns: string[], isForceMode: boolean | undefined): string[] {
    if (isForceMode) {
      return files
    }

    const supported = files.filter(file => config.isPathIncludedForTool(file, 'formatter'))
    const unsupported = files.filter(file => !config.isPathIncludedForTool(file, 'formatter'))

    if (unsupported.length > 0) {
      console.error(`⚠️  Skipped ${unsupported.length} ${pluralize(unsupported.length, 'file')} that ${unsupported.length === 1 ? "doesn't" : "don't"} match the configured file patterns:`)

      for (const file of unsupported) {
        console.error(`  ${colorize(relative(process.cwd(), resolve(file)), "cyan")}`)
      }

      const pronoun = unsupported.length === 1 ? "it" : "them"

      if (unsupported.every(file => this.isFormatIncluded(file, config, patterns))) {
        console.error(`   Use --force to format ${pronoun} anyway.`)
      } else {
        console.error(`   Use --force with the file path or a pattern that names the format, such as "**/*.text.erb", to format ${pronoun} anyway.`)
      }

      console.error()
    }

    return supported
  }

  /**
   * Find the files to format in a directory.
   */
  private async findFilesInDirectory(directory: string, config: Config): Promise<string[]> {
    const projectPath = resolve(config.projectPath)

    if (directory === projectPath) {
      return this.rejectExcludedFiles(await config.findFilesForTool('formatter', directory), config).sort()
    }

    // The include patterns are relative to the project, so look for the file names they end with and check the whole path after
    const { include = [] } = config.filesConfigForFormatter
    const negated = include.filter(pattern => /^!(?!\()/.test(pattern))
    const included = include.filter(pattern => !negated.includes(pattern))
    const names = included.map(pattern => /\{[^}]*\//.test(pattern) ? '**/*' : `**/${posix.basename(pattern)}`)

    const base = convertPathToPattern(this.projectRelativePath(directory, config))
    const ignore = this.searchIgnorePatterns(directory, config).map(pattern => posix.join(base, pattern))

    const candidates = await glob([...new Set(names)].map(name => posix.join(base, name)), {
      cwd: projectPath,
      absolute: true,
      dot: true,
      ignore: [...ignore, ...negated.map(pattern => pattern.slice(1))]
    })

    const includeConfig = Config.fromObject({ formatter: { include: included } }, { projectPath: config.projectPath })
    const files = candidates.filter(file => includeConfig.isPathIncludedForTool(file, 'formatter'))

    return this.rejectExcludedFiles(files, config, directory).sort()
  }

  /**
   * The exclude patterns for a search that starts in a directory, relative to that directory. Outside of the
   * project root these are the defaults, so that the `node_modules` or `vendor` of a nested package is left out.
   */
  private searchExcludePatterns(directory: string, config: Config): string[] {
    const searchConfig = directory === resolve(config.projectPath) ? config : Config.fromObject({})

    return searchConfig.filesConfigForFormatter.exclude || []
  }

  /**
   * The patterns a search can leave out right away. An include pattern can opt files back in, so a
   * directory it points into is left to `rejectExcludedFiles`.
   */
  private searchIgnorePatterns(directory: string, config: Config): string[] {
    const { include = [] } = config.filesConfigForFormatter
    const base = this.projectRelativePath(directory, config)

    return this.searchExcludePatterns(directory, config).filter(pattern => {
      const prefix = this.literalPrefix(pattern)

      // A pattern that starts with a wildcard, such as `**/node_modules/**`, can't be overridden
      return prefix === '' || !include.some(includePattern => `${includePattern}/`.startsWith(`${posix.join(base, prefix)}/`))
    })
  }

  /**
   * The leading directories of a pattern that contain no wildcard, by the same rule the config uses.
   */
  private literalPrefix(pattern: string): string {
    const segments = pattern.replace(/\/+$/, '').split('/')
    const wildcard = segments.findIndex(segment => /[*?[\]{}]/.test(segment))

    return segments.slice(0, wildcard === -1 ? segments.length : wildcard).join('/')
  }

  private projectRelativePath(directory: string, config: Config): string {
    return relative(resolve(config.projectPath), directory).split(sep).join('/')
  }

  /**
   * Drop the files the config excludes. The exclude patterns are relative to the project, so a search
   * that starts in another directory doesn't apply them correctly on its own.
   */
  private rejectExcludedFiles(files: string[], config: Config, searchDirectory: string = resolve(config.projectPath)): string[] {
    const base = convertPathToPattern(this.projectRelativePath(searchDirectory, config))
    const searchExclude = this.searchExcludePatterns(searchDirectory, config).filter(pattern => this.literalPrefix(pattern) !== '')
    const exclude = [...config.filesConfigForFormatter.exclude || [], ...searchExclude.map(pattern => posix.join(base, pattern))]

    // A search leaves out everything in a directory that matches `mail`, `mail/` or `mail*`, a path check needs `mail/**`
    const directories = exclude.map(pattern => `${pattern.replace(/\/+$/, '')}/**`)

    // With --force the formatter can run while it is disabled, and then no path counts as enabled
    const enabledConfig = Config.fromObject(
      { ...config.config, formatter: { ...config.config.formatter, enabled: true, exclude: [...exclude, ...directories] } },
      { projectPath: config.projectPath }
    )

    return files.filter(file => enabledConfig.isFormatterEnabledForPath(resolve(file)))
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

  private async resolvePatternToFiles(pattern: string, config: Config, isForceMode: boolean | undefined): Promise<string[]> {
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
      return this.findFilesInDirectory(resolve(pattern), config)
    } else if (isFile) {
      if (this.rejectExcludedFiles([pattern], config).length === 0) {
        if (!isForceMode) {
          console.error(`⚠️  File ${pattern} is excluded by configuration patterns.`)
          console.error(`   Use --force to format it anyway.\n`)
          return []
        } else {
          console.error(`⚠️  Forcing formatter on excluded file: ${pattern}`)
          console.error()
          return [pattern]
        }
      }

      return [pattern]
    }

    const files = this.rejectExcludedFiles(await glob(pattern, { ignore: this.searchIgnorePatterns(process.cwd(), config) }), config, process.cwd())

    if (files.length === 0) {
      try {
        statSync(pattern)
      } catch {
        if (!pattern.includes('*') && !pattern.includes('?') && !pattern.includes('[') && !pattern.includes('{')) {
          throw new Error(`Cannot access '${pattern}': ENOENT: no such file or directory`)
        }
      }
    }

    return files.sort()
  }
}
