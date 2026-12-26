import { pathToFileURL } from "url"
import { glob } from "tinyglobby"
import { isRewriterClass } from "./type-guards.js"

import type { RewriterClass } from "./type-guards.js"

export interface CustomRewriterLoaderOptions {
  /**
   * Base directory, or directories, to search for custom rewriters
   * Defaults to current working directory
   */
  baseDir?: string | string[]

  /**
   * Glob patterns to search for custom rewriter files
   * Defaults to looking in .herb/rewriters/
   */
  patterns?: string[]

  /**
   * Whether to suppress errors when loading custom rewriters
   * Defaults to false
   */
  silent?: boolean
}

const DEFAULT_PATTERNS = [
  ".herb/rewriters/**/*.mjs",
]

/**
 * Loads custom rewriters from the user's project
 *
 * Auto-discovers rewriter files in `.herb/rewriters/` by default
 * and dynamically imports them for use in the formatter.
 *
 * @example
 * ```typescript
 * const loader = new CustomRewriterLoader({ baseDir: process.cwd() })
 * const customRewriters = await loader.loadRewriters()
 * ```
 */
export class CustomRewriterLoader {
  private baseDirs: string[]
  private patterns: string[]
  private silent: boolean

  constructor(options: CustomRewriterLoaderOptions = {}) {
    const baseDirs = [options.baseDir ?? []].flat()
    this.baseDirs = baseDirs.length > 0 ? baseDirs : [process.cwd()]
    this.patterns = options.patterns || DEFAULT_PATTERNS
    this.silent = options.silent || false
  }

  /**
   * Discovers custom rewriter files in the project
   */
  async discoverRewriterFiles(): Promise<string[]> {
    const files = await this.discoverRewriterFilesWithBaseDir()

    return files.map(({ path }) => path)
  }

  private async discoverRewriterFilesWithBaseDir(): Promise<Array<{ path: string, baseDir: string }>> {
    const allFiles = new Map<string, string>()

    for (const baseDir of this.baseDirs) {
      for (const pattern of this.patterns) {
        try {
          const files = await glob(pattern, {
            cwd: baseDir,
            absolute: true
          })

          for (const file of files.sort()) {
            if (!allFiles.has(file)) allFiles.set(file, baseDir)
          }
        } catch (error) {
          if (!this.silent) {
            console.warn(`Warning: Failed to search pattern "${pattern}": ${error}`)
          }
        }
      }
    }

    return [...allFiles].map(([path, baseDir]) => ({ path, baseDir }))
  }

  /**
   * Loads a single rewriter file
   */
  async loadRewriterFile(filePath: string): Promise<RewriterClass[]> {
    try {
      const fileUrl = pathToFileURL(filePath).href
      const cacheBustedUrl = `${fileUrl}?t=${Date.now()}`
      const module = await import(cacheBustedUrl)

      if (module.default && isRewriterClass(module.default)) {
        return [module.default]
      }

      if (!this.silent) {
        console.warn(`Warning: No valid default export found in "${filePath}". Custom rewriters must use default export.`)
      }

      return []
    } catch (error) {
      if (!this.silent) {
        console.error(`Error loading rewriter file "${filePath}": ${error}`)
      }
      return []
    }
  }

  /**
   * Loads all custom rewriters from the project
   */
  async loadRewriters(): Promise<RewriterClass[]> {
    const { rewriters } = await this.loadRewritersWithInfo()

    return rewriters
  }

  /**
   * Loads all custom rewriters and returns detailed information about each rewriter
   */
  async loadRewritersWithInfo(): Promise<{rewriters: RewriterClass[], rewriterInfo: Array<{ name: string, path: string, baseDir: string }>, duplicateWarnings: string[]}> {
    const rewriterFiles = await this.discoverRewriterFilesWithBaseDir()

    if (rewriterFiles.length === 0) {
      return { rewriters: [], rewriterInfo: [], duplicateWarnings: [] }
    }

    const duplicateWarnings: string[] = []
    const loaded = new Map<string, { rewriter: RewriterClass, path: string, baseDir: string }>()

    for (const { path: filePath, baseDir } of rewriterFiles) {
      const rewriters = await this.loadRewriterFile(filePath)

      for (const RewriterClass of rewriters) {
        const rewriterName = new RewriterClass().name
        const previous = loaded.get(rewriterName)

        if (previous) {
          duplicateWarnings.push(
            `Custom rewriter "${rewriterName}" is defined in multiple files: "${previous.path}" and "${filePath}". The later one will be used.`
          )

          loaded.delete(rewriterName)
        }

        loaded.set(rewriterName, { rewriter: RewriterClass, path: filePath, baseDir })
      }
    }

    const entries = [...loaded.entries()]

    return {
      rewriters: entries.map(([, entry]) => entry.rewriter),
      rewriterInfo: entries.map(([name, entry]) => ({ name, path: entry.path, baseDir: entry.baseDir })),
      duplicateWarnings
    }
  }

  /**
   * Static helper to check if custom rewriters exist in a project
   */
  static async hasCustomRewriters(baseDir: string = process.cwd()): Promise<boolean> {
    const loader = new CustomRewriterLoader({ baseDir, silent: true })
    const files = await loader.discoverRewriterFiles()

    return files.length > 0
  }

  /**
   * Static helper to load custom rewriters and merge with built-in rewriters
   */
  static async loadAndMergeRewriters(builtinRewriters: RewriterClass[], options: CustomRewriterLoaderOptions = {}): Promise<RewriterClass[]> {
    const loader = new CustomRewriterLoader(options)
    const customRewriters = await loader.loadRewriters()

    return [...builtinRewriters, ...customRewriters]
  }
}
