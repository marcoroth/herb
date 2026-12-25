import { ParserRule } from "../types.js"
import { PrismVisitor, SourceOffsets } from "@herb-tools/core"

import { isStringEvalCall } from "../utils/prism-rule-utils.js"

import type { ParseResult, ParserOptions, PrismNode } from "@herb-tools/core"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"

class StringEvalCallCollector extends PrismVisitor {
  public readonly calls: PrismNode[] = []

  visitCallNode(node: PrismNode): void {
    if (isStringEvalCall(node)) {
      this.calls.push(node)
    }

    this.visitChildNodes(node)
  }
}

export class ERBNoEvalRule extends ParserRule {
  static ruleName = "erb-no-eval"
  static introducedIn = this.version("unreleased")
  static defaultEnabledIn = this.version("unreleased")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error",
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      prism_program: true,
    }
  }

  check(result: ParseResult, _context?: Partial<LintContext>): UnboundLintOffense[] {
    const source = result.value.source
    const prismNode = result.value.prismNode

    if (!prismNode || !source) return []

    const offsets = new SourceOffsets(source)
    const collector = new StringEvalCallCollector()
    collector.visit(prismNode)

    return collector.calls.map(call => {
      const { startOffset, length } = call.location

      return this.createOffense(
        `Avoid using \`${call.name}\` in ERB templates. It runs a string as Ruby code, so user input that ends up in the string can run any code on the server. Write the code directly in the template or in a helper.`,
        offsets.locationFromByteOffset(startOffset, length),
      )
    })
  }
}
