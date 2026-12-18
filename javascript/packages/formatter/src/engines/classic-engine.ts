import { FormatPrinter } from "../format-printer.js"

import type { FormatterEngine, FormatterEngineContext, FormatterEngineResult } from "../engine.js"

/**
 * The string-emission printer that has shipped since the formatter was
 * introduced. This is the default and the reference for every other engine.
 */
export class ClassicEngine implements FormatterEngine {
  readonly name = "classic"
  readonly experimental = false

  print({ node, source, options, herb, preservedBodies }: FormatterEngineContext): FormatterEngineResult {
    const printer = new FormatPrinter(source, options, herb, preservedBodies)
    const output = printer.print(node)

    return { output, returnedSource: printer.returnedSource }
  }
}
