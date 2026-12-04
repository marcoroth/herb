import { BaseRuleVisitor } from "../utils/rule-utils.js"
import { ParserRule } from "../types.js"
import { PrismVisitor } from "@herb-tools/core"

import { isPrismNodeType, isRubyParameterNode } from "@herb-tools/core"
import { isLocalAssignsRead, localAssignsLookupFor } from "../utils/strict-locals-utils.js"

import type { ERBStrictLocalsNode, ParseResult, ParserOptions, PrismNodes } from "@herb-tools/core"
import type { FullRuleConfig, LintContext, UnboundLintOffense } from "../types.js"

const KEYWORD_REST_KIND = "keyword_rest"
const DIG = "dig"

class LocalAssignsForwardingDetector extends PrismVisitor {
  forwardsLocalAssigns = false

  override visitCallNode(node: PrismNodes.CallNode): void {
    if (localAssignsLookupFor(node) || this.isLocalAssignsDig(node)) {
      for (const child of node.childNodes()) {
        if (child !== node.receiver) child?.accept(this)
      }

      return
    }

    if (isLocalAssignsRead(node)) {
      this.forwardsLocalAssigns = true

      return
    }

    this.visitChildNodes(node)
  }

  private isLocalAssignsDig(node: PrismNodes.CallNode): boolean {
    if (node.name !== DIG) return false
    if (!isLocalAssignsRead(node.receiver)) return false

    return isPrismNodeType(node.arguments_?.arguments_[0], "SymbolNode")
  }
}

class ActionViewNoWildcardStrictLocalsVisitor extends BaseRuleVisitor {
  visitERBStrictLocalsNode(node: ERBStrictLocalsNode): void {
    for (const local of node.locals) {
      if (!isRubyParameterNode(local)) continue
      if (local.kind !== KEYWORD_REST_KIND) continue
      if (local.name) continue

      this.addOffense(
        "This strict locals declaration accepts any other local through an anonymous `**` without binding it to a name, so the declaration no longer says which locals this partial takes. Name the locals this partial needs and remove the `**`, or give it a name like `**options` if the partial forwards extra locals on purpose.",
        local.location,
      )
    }
  }
}

export class ActionViewNoWildcardStrictLocalsRule extends ParserRule {
  static ruleName = "actionview-no-wildcard-strict-locals"
  static introducedIn = this.version("unreleased")
  static defaultEnabledIn = this.version("unreleased")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "warning",
      frameworks: ["actionview"],
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      strict_locals: true,
      prism_program: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const program = result.value.prismNode

    if (program) {
      const detector = new LocalAssignsForwardingDetector()

      detector.visit(program)

      if (detector.forwardsLocalAssigns) return []
    }

    const visitor = new ActionViewNoWildcardStrictLocalsVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
