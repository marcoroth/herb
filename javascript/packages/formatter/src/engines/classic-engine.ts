import { FormatPrinter } from "../format-printer.js"

import type { FormatterEngine, FormatterEngineContext } from "../engine.js"

/**
 * The string-emission printer that has shipped since the formatter was
 * introduced. This is the default and the reference for every other engine.
 */
export class ClassicEngine implements FormatterEngine {
  readonly name = "classic"
  readonly experimental = false

  print({ node, source, options, herb }: FormatterEngineContext): string {
    return new FormatPrinter(source, options, herb).print(node)
  }
}
