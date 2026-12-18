import { printWithDocIR } from "../doc-ir/lower.js"
import { readPreservedBodies } from "../format-ignore.js"

import type { DocumentNode } from "@herb-tools/core"
import type { FormatterEngine, FormatterEngineContext, FormatterEngineResult } from "../engine.js"

/**
 * Experimental engine built on a layout intermediate representation: the AST is
 * lowered to a `Doc` describing where breaks may happen, and a generic layout
 * pass chooses the concrete layout by measuring against `maxLineLength`.
 *
 * Its output still differs from {@link ClassicEngine} on a known set of inputs,
 * so it is opt-in through `formatter.printer` or `--printer doc-ir`.
 * See DOC-IR-DESIGN.md and DOC-IR-DIVERGENCES.md.
 */
export class DocIREngine implements FormatterEngine {
  readonly name = "doc-ir"
  readonly experimental = true

  print({ node, source, options, preservedBodies }: FormatterEngineContext): FormatterEngineResult {
    const output = printWithDocIR(node as DocumentNode, {
      indentWidth: options.indentWidth,
      maxLineLength: options.maxLineLength,
      source,
      preservedBodies: preservedBodies ?? readPreservedBodies(node, source),
    })

    return { output }
  }
}
