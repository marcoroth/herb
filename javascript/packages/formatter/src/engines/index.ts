import { ClassicEngine } from "./classic-engine.js"
import { DocIREngine } from "./doc-ir-engine.js"

import type { FormatterEngine } from "../engine.js"
import type { PrinterChoice } from "../options.js"

export { ClassicEngine } from "./classic-engine.js"
export { DocIREngine } from "./doc-ir-engine.js"

/**
 * The engine every caller gets unless one is named.
 *
 * Changing this constant is the whole of promoting a new engine: `Formatter`,
 * the CLI, the rewriter pipeline and the Language Server all read it from here.
 */
export const DEFAULT_ENGINE: PrinterChoice = "classic"

const ENGINE_FACTORIES: Record<PrinterChoice, () => FormatterEngine> = {
  "classic": () => new ClassicEngine(),
  "doc-ir": () => new DocIREngine(),
}

/**
 * Build the engine for a `formatter.printer` value, falling back to
 * {@link DEFAULT_ENGINE} for an unknown name.
 * @param choice the engine name
 */
export function resolveEngine(choice: PrinterChoice = DEFAULT_ENGINE): FormatterEngine {
  const factory = ENGINE_FACTORIES[choice] ?? ENGINE_FACTORIES[DEFAULT_ENGINE]

  return factory()
}

/**
 * Every engine name the formatter knows, in registration order.
 */
export function availableEngines(): PrinterChoice[] {
  return Object.keys(ENGINE_FACTORIES) as PrinterChoice[]
}
