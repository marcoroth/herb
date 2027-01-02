/**
 * Rules that were removed from the linter, along with the rule that replaces each of them
 */
export const RETIRED_RULES: ReadonlyMap<string, string> = new Map([
  ["html-no-block-inside-inline", "html-valid-content-model"],
])

/**
 * Returns the name of the rule that replaces a retired rule
 */
export function replacementForRetiredRule(ruleName: string): string | undefined {
  return RETIRED_RULES.get(ruleName)
}
