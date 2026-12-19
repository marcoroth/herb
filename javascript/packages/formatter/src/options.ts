import type { ASTRewriter, StringRewriter } from "@herb-tools/rewriter"
import type { IndentStyle } from "@herb-tools/printer"

/**
 * Formatting options for the Herb formatter.
 *
 * indentWidth: number of spaces per indentation level.
 * indentStyle: character used for indentation, "space" or "tab".
 * maxLineLength: maximum line length before wrapping text or attributes.
 * preRewriters: AST rewriters to run before formatting.
 * postRewriters: String rewriters to run after formatting.
 * baseDir: base directory passed to rewriters while rewriting.
 * rewriterBaseDirs: base directory per rewriter name, overriding baseDir.
 */
export interface FormatOptions {
  /** number of spaces per indentation level; defaults to 2 */
  indentWidth?: number
  /** character used for indentation; defaults to "space" */
  indentStyle?: IndentStyle
  /** maximum line length before wrapping; defaults to 80 */
  maxLineLength?: number
  /** Pre-format rewriters (transform AST before formatting); defaults to [] */
  preRewriters?: ASTRewriter[]
  /** Post-format rewriters (transform string after formatting); defaults to [] */
  postRewriters?: StringRewriter[]
  /** Base directory passed to rewriters while rewriting; defaults to the working directory at rewrite time */
  baseDir?: string
  /** Base directory per rewriter name, for rewriters loaded from a folder other than baseDir; defaults to {} */
  rewriterBaseDirs?: Record<string, string>
}

/**
 * Default values for formatting options.
 */
export const defaultFormatOptions: Required<FormatOptions> = {
  indentWidth: 2,
  indentStyle: "space",
  maxLineLength: 80,
  preRewriters: [],
  postRewriters: [],
  baseDir: "",
  rewriterBaseDirs: {},
}

/**
 * The directory rewriters get as their baseDir when no baseDir option is given.
 */
export function currentDirectory(): string {
  return globalThis.process?.cwd?.() ?? defaultFormatOptions.baseDir
}

/**
 * Merge provided options with defaults for any missing values.
 * @param options partial formatting options
 * @returns a complete set of formatting options
 */
export function resolveFormatOptions(
  options: FormatOptions = {},
): Required<FormatOptions> {
  return {
    indentWidth: options.indentWidth ?? defaultFormatOptions.indentWidth,
    indentStyle: options.indentStyle ?? defaultFormatOptions.indentStyle,
    maxLineLength: options.maxLineLength ?? defaultFormatOptions.maxLineLength,
    preRewriters: options.preRewriters ?? defaultFormatOptions.preRewriters,
    postRewriters: options.postRewriters ?? defaultFormatOptions.postRewriters,
    baseDir: options.baseDir ?? defaultFormatOptions.baseDir,
    rewriterBaseDirs: options.rewriterBaseDirs ?? defaultFormatOptions.rewriterBaseDirs,
  }
}
