import { PrismVisitor, PrismNodes, SourceOffsets } from "@herb-tools/core"
import { ParserRule } from "../types.js"

import { isPartialFile } from "../utils/file-utils.js"

import type { ParseResult, ParserOptions, PrismLocation } from "@herb-tools/core"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"

interface InstanceVariableNode {
  name: string
  location: PrismLocation
}

type InstanceVariableUsage = "read" | "write"

interface InstanceVariableReference {
  name: string
  usage: InstanceVariableUsage
  startOffset: number
  length: number
}

class InstanceVariableCollector extends PrismVisitor {
  public readonly instanceVariables: InstanceVariableReference[] = []

  visitInstanceVariableReadNode(node: PrismNodes.InstanceVariableReadNode): void {
    this.collect(node, "read")
  }

  visitInstanceVariableWriteNode(node: PrismNodes.InstanceVariableWriteNode): void {
    this.collect(node, "write", node.nameLoc)
  }

  visitInstanceVariableAndWriteNode(node: PrismNodes.InstanceVariableAndWriteNode): void {
    this.collect(node, "write", node.nameLoc)
  }

  visitInstanceVariableOrWriteNode(node: PrismNodes.InstanceVariableOrWriteNode): void {
    this.collect(node, "write", node.nameLoc)
  }

  visitInstanceVariableOperatorWriteNode(node: PrismNodes.InstanceVariableOperatorWriteNode): void {
    this.collect(node, "write", node.nameLoc)
  }

  visitInstanceVariableTargetNode(node: PrismNodes.InstanceVariableTargetNode): void {
    this.collect(node, "write")
  }

  private collect(node: InstanceVariableNode, usage: InstanceVariableUsage, location: PrismLocation = node.location): void {
    this.instanceVariables.push({
      name: node.name,
      usage,
      startOffset: location.startOffset,
      length: location.length
    })
  }
}

export class ERBNoInstanceVariablesInPartialsRule extends ParserRule {
  static ruleName = "erb-no-instance-variables-in-partials"
  static introducedIn = this.version("0.9.0")
  static defaultEnabledIn = this.version("0.9.0")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error",
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      track_whitespace: true,
      prism_program: true,
    }
  }

  isEnabled(_result: ParseResult, context?: Partial<LintContext>): boolean {
    return isPartialFile(context?.fileName) === true
  }

  check(result: ParseResult, _context?: Partial<LintContext>): UnboundLintOffense[] {
    const source = result.value.source
    const prismNode = result.value.prismNode

    if (!prismNode || !source) return []

    const collector = new InstanceVariableCollector()

    collector.visit(prismNode)

    const offsets = new SourceOffsets(source)

    return collector.instanceVariables.map(ivar => {
      const location = offsets.locationFromByteOffset(ivar.startOffset, ivar.length)
      const local = ivar.name.replace(/^@/, "")
      const message = ivar.usage === "read"
        ? `Avoid using instance variables in partials. Use the local variable \`${local}\` instead of \`${ivar.name}\` and pass it in via \`locals\`.`
        : `Avoid setting instance variables in partials. Assign the local variable \`${local}\` instead of \`${ivar.name}\`.`

      return this.createOffense(message, location)
    })
  }
}
