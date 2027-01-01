import { BaseRuleVisitor } from "../utils/rule-utils.js"
import { ParserRule } from "../types.js"
import { isHerbDisableContent } from "../herb-disable-comment-utils.js"
import { createLiteral } from "@herb-tools/core"

import { isERBCommentNode, isERBStrictLocalsNode, isHTMLTextNode, isPositionEqual } from "@herb-tools/core"

import type { ParseResult, DocumentNode, ERBStrictLocalsNode, Node } from "@herb-tools/core"
import type { UnboundLintOffense, LintOffense, LintContext, FullRuleConfig } from "../types.js"

function findDeclarationEnd(children: Node[], declarationIndex: number): number {
  let end = declarationIndex

  for (let i = declarationIndex + 1; i < children.length; i++) {
    const child = children[i]

    if (isERBCommentNode(child) && isHerbDisableContent(child.content?.value ?? "")) {
      end = i
    } else if (!isHTMLTextNode(child) || !/^[ \t]*$/.test(child.content)) {
      break
    }
  }

  return end
}

class ActionViewStrictLocalsFirstLineVisitor extends BaseRuleVisitor {
  visitDocumentNode(node: DocumentNode) {
    const { children } = node

    for (let i = 0; i < children.length; i++) {
      const child = children[i]
      if (!isERBStrictLocalsNode(child)) continue

      const end = findDeclarationEnd(children, i)
      const next = children[end + 1]
      if (!next) break

      if (isHTMLTextNode(next)) {
        const hasContent = next.content.trim() !== "" || children[end + 2]

        if (!next.content.startsWith("\n\n") && hasContent) {
          this.addOffense(
            "Add a blank line after the strict locals declaration.",
            child.location
          )
        }
      } else {
        this.addOffense(
          "Add a blank line after the strict locals declaration.",
          child.location
        )
      }

      break
    }

    this.visitChildNodes(node)
  }

  visitERBStrictLocalsNode(node: ERBStrictLocalsNode): void {
    if (node.location.start.line !== 1) {
      this.addOffense(
        "Strict locals declaration must be on the first line of the template.",
        node.location
      )
    }
  }
}

export class ActionViewStrictLocalsFirstLineRule extends ParserRule {
  static autocorrectable = true
  static ruleName = "actionview-strict-locals-first-line"
  static introducedIn = this.version("0.9.3")

  get parserOptions() {
    return { strict_locals: true }
  }

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: false,
      severity: "error",
      frameworks: ["actionview"],
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new ActionViewStrictLocalsFirstLineVisitor(this.ruleName, context)
    visitor.visit(result.value)

    return visitor.offenses
  }

  autofix(offense: LintOffense, result: ParseResult): ParseResult | null {
    const children = result.value.children

    const index = children.findIndex(child => isPositionEqual(child.location.start, offense.location.start))

    if (index === -1) return null

    const end = findDeclarationEnd(children, index)

    if (offense.location.start.line === 1) {
      const next = children[end + 1]

      if (isHTMLTextNode(next)) {
        children.splice(end + 1, 1, createLiteral(`\n\n${next.content.trimStart()}`))
      } else {
        children.splice(end + 1, 0, createLiteral("\n\n"))
      }
    } else {
      const declaration = children.splice(index, end - index + 1)

      if (index > 0) {
        const previous = children[index - 1]

        if (isHTMLTextNode(previous) && /^\s*$/.test(previous.content)) {
          children.splice(index - 1, 1)
        }
      }

      const firstChild = children[0]

      if (!firstChild || !isHTMLTextNode(firstChild) || !firstChild.content.startsWith("\n\n")) {
        children.unshift(createLiteral("\n\n"))
      }

      children.unshift(...declaration)
    }

    return result
  }
}
