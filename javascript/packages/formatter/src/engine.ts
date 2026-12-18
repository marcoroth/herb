import type { DocumentNode, HerbBackend, HTMLElementNode, Node } from "@herb-tools/core"
import type { FormatOptions } from "./options.js"

/**
 * Everything an engine needs to turn a parsed template into formatted source.
 */
export interface FormatterEngineContext {
  /** The tree to print, after any pre-format rewriters have run. */
  node: DocumentNode | Node
  /** The original template source, for engines that read it directly. */
  source: string
  /** Fully resolved formatting options. */
  options: Required<FormatOptions>
  /** The parser backend, for engines that reparse while printing. */
  herb?: HerbBackend
  /** Element bodies captured before pre-format rewriters ran, for
   *  `<%# herb:formatter ignore:content %>`. */
  preservedBodies?: Map<HTMLElementNode, string>
}

/**
 * What an engine hands back to `Formatter`.
 */
export interface FormatterEngineResult {
  /** The formatted source. */
  output: string
  /** True when the engine returned the source unchanged instead of printing it,
   *  which `Formatter` reports as a non-skip with no changes. */
  returnedSource?: boolean
}

/**
 * A formatting engine turns a Herb AST into formatted source.
 *
 * The engine boundary is the one place the implementation is chosen, so a new
 * engine can replace the current one without touching `Formatter`, the CLI, the
 * rewriter pipeline or the Language Server.
 */
export interface FormatterEngine {
  /** Stable identifier, matching the `formatter.printer` config value. */
  readonly name: string
  /** True while the engine is not ready to be anyone's default. */
  readonly experimental: boolean
  print(context: FormatterEngineContext): FormatterEngineResult
}
