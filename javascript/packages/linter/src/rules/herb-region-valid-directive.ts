import { BaseRuleVisitor } from "../utils/rule-utils.js"
import { ParserRule } from "../types.js"
import { isERBComment, slotsDirectiveMode } from "../utils/state-directives-utils.js"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { ParseResult, ERBCommentNode, ERBContentNode, Node } from "@herb-tools/core"

const REGION_DIRECTIVE = /^\s*herb:region(?:\s+([\s\S]*?))?\s*$/

interface RegionDirective {
  node: ERBCommentNode
  key: string
  topLevel: boolean
}

function regionDirectiveKey(node: ERBContentNode | ERBCommentNode): string | null {
  if (!isERBComment(node)) return null

  const match = REGION_DIRECTIVE.exec(node.content?.value ?? "")

  return match ? (match[1] ?? "") : null
}

class RegionValidDirectiveVisitor extends BaseRuleVisitor {
  public directives: RegionDirective[] = []
  public declaresSlots = false
  public topLevel = new Set<Node>()

  visitERBCommentNode(node: ERBCommentNode): void {
    const key = regionDirectiveKey(node)

    if (key !== null) {
      this.directives.push({ node, key, topLevel: this.topLevel.has(node) })
    }

    if (slotsDirectiveMode(node) !== null) {
      this.declaresSlots = true
    }
  }

  report(): void {
    const valid = this.directives.filter((directive) => directive.topLevel && directive.key !== "")
    const first = valid[0]

    for (const directive of this.directives) {
      if (!directive.topLevel) {
        this.addOffense(
          "`herb:region` only takes effect at the top level of a template, outside every element and block. Move it to the top of the template.",
          directive.node.location,
        )
      } else if (directive.key === "") {
        this.addOffense(
          "`herb:region` needs a key, the expression that names this render of the partial, for example `<%# herb:region post %>`. Without one the regions keep their render-order numbers.",
          directive.node.location,
        )
      } else if (first && directive !== first) {
        this.addOffense(
          `This template already declares \`herb:region ${first.key}\` on line ${first.node.location.start.line}, and the engine reads only the first directive, so this one does nothing. Remove it.`,
          directive.node.location,
        )
      }
    }

    if (first && !this.declaresSlots) {
      this.addOffense(
        "`herb:region` keys the regions of a template with slots, but this template never opts into slots, so the directive does nothing. Add `<%# herb:slots %>`, or remove the directive.",
        first.node.location,
      )
    }
  }
}

export class HerbRegionValidDirectiveRule extends ParserRule {
  static ruleName = "herb-region-valid-directive"
  static introducedIn = this.version("unreleased")
  static defaultEnabledIn = this.version("unreleased")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error"
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new RegionValidDirectiveVisitor(this.ruleName, context)

    result.value.children.forEach((child) => visitor.topLevel.add(child))
    visitor.visit(result.value)
    visitor.report()

    return visitor.offenses
  }
}
