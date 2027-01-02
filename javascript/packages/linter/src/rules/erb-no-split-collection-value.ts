import { ParserRule } from "../types.js"
import { locationFromByteOffset } from "@herb-tools/core"
import { TemplateLayout, ValueExpressions } from "../utils/split-value-utils.js"
import { suggestInlineBlock } from "../utils/split-value-suggestions.js"

import type { ParseResult, ParserOptions } from "@herb-tools/core"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"

const COLLECTION_METHODS = new Set(["map", "collect", "flat_map", "collect_concat", "filter_map", "select", "filter", "reject"])

export class ERBNoSplitCollectionValueRule extends ParserRule {
  static ruleName = "erb-no-split-collection-value"
  static introducedIn = this.version("unreleased")
  static defaultEnabledIn = this.version("unreleased")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "warning",
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      prism_program: true,
    }
  }

  check(result: ParseResult, _context?: Partial<LintContext>): UnboundLintOffense[] {
    const source = result.value.source
    const program = result.value.prismNode

    if (!program || !source) return []

    const calls = ValueExpressions.collect(program).blockCalls.filter(call => call.receiver && COLLECTION_METHODS.has(call.name))
    if (calls.length === 0) return []

    const layout = TemplateLayout.collect(result.value, source)

    return calls.flatMap(call => {
      const { block, messageLoc } = call
      if (!block || !messageLoc || !layout.isSplit(block)) return []

      return this.createOffense(
        layout.rendersMarkup(block) ? markupMessage(call.name) : valueMessage(call.name, suggestInlineBlock(call, layout, source)),
        locationFromByteOffset(source, messageLoc.startOffset, messageLoc.length),
      )
    })
  }
}

function markupMessage(method: string): string {
  return `Avoid rendering markup inside a \`${method}\` block when its result is used. The markup is output in place instead of being collected into the result. Use \`each\` to render it, or collect the values in a single ERB tag.`
}

function valueMessage(method: string, suggestion: string | null): string {
  const advice = suggestion ? `Use \`${suggestion}\` instead` : "Write the block in a single ERB tag"

  return `Avoid splitting a \`${method}\` block over several ERB tags when its result is used. Text between the tags can replace the collected values. ${advice}, or move it to a helper method.`
}
