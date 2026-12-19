import { PARSER_OPTION_TRIGGERS } from "./parser-option-triggers.js"

import type { ParseOptions } from "./parser-options.js"
import type { ParserOptionTrigger } from "./parser-option-triggers.js"

function isTriggered(source: string, trigger: ParserOptionTrigger): boolean {
  return trigger.texts.some(text => source.includes(text)) || (trigger.pattern?.test(source) ?? false)
}

/**
 * Turns off the parser options that cannot change the tree for the given source.
 *
 * Each option only transforms or reports on Ruby or HTML that contains a specific
 * piece of text, listed under `triggers` for the option in `config.yml`. When the
 * source does not contain that text, parsing with the option on produces the same
 * tree as parsing with it off, so turning it off lets callers that parse one source
 * with several sets of options share parses between the sets.
 *
 * `action_view_helpers` also turns on the conditional transforms in the parser, so
 * turning it off keeps `transform_conditionals` on when the source has a conditional.
 *
 * @param source - The source that will be parsed
 * @param options - The parser options to parse it with
 * @returns The options, with every option that cannot change the tree turned off
 */
export function relevantParserOptions<T extends ParseOptions>(source: string, options: T): T {
  const relevant: T = { ...options }

  const actionViewHelpers = PARSER_OPTION_TRIGGERS.action_view_helpers

  if (relevant.action_view_helpers && actionViewHelpers && !isTriggered(source, actionViewHelpers)) {
    relevant.action_view_helpers = false
    relevant.transform_conditionals = true
  }

  if (relevant.action_view_helpers && relevant.transform_conditionals) relevant.transform_conditionals = false

  const flags = relevant as Record<string, unknown>

  for (const [name, trigger] of Object.entries(PARSER_OPTION_TRIGGERS)) {
    if (flags[name] === true && trigger && !isTriggered(source, trigger)) flags[name] = false
  }

  return relevant
}
