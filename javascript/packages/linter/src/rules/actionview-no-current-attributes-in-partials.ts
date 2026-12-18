import { PrismVisitor, SourceOffsets, isPrismNodeType, substringFromByteOffset } from "@herb-tools/core"
import { ParserRule } from "../types.js"

import { isPartialFile } from "../utils/file-utils.js"

import type { ParseResult, ParserOptions, PrismNode } from "@herb-tools/core"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"

type CurrentUsage = "read" | "write" | "reference"

interface CurrentReference {
  usage: CurrentUsage
  attribute: string | null
  startOffset: number
  length: number
}

class CurrentReferenceCollector extends PrismVisitor {
  public readonly references: CurrentReference[] = []

  private readonly handledConstants = new Set<PrismNode>()

  visitCallNode(node: PrismNode): void {
    const usage = /^\w+=$/.test(node.name ?? "") ? "write" : "read"

    this.collectAttributeAccess(node, usage, node.name)
    this.visitChildNodes(node)
  }

  visitCallOrWriteNode(node: PrismNode): void {
    this.collectAttributeAccess(node, "write")
    this.visitChildNodes(node)
  }

  visitCallAndWriteNode(node: PrismNode): void {
    this.collectAttributeAccess(node, "write")
    this.visitChildNodes(node)
  }

  visitCallOperatorWriteNode(node: PrismNode): void {
    this.collectAttributeAccess(node, "write")
    this.visitChildNodes(node)
  }

  visitConstantReadNode(node: PrismNode): void {
    this.collectReference(node)
  }

  visitConstantPathNode(node: PrismNode): void {
    if (isCurrentConstant(node.parent)) {
      this.handledConstants.add(node.parent)
    }

    this.collectReference(node)
    this.visitChildNodes(node)
  }

  private collectAttributeAccess(node: PrismNode, usage: CurrentUsage, attribute: string | null = null): void {
    const receiver = node.receiver

    if (!isCurrentConstant(receiver) || !node.messageLoc) return

    this.handledConstants.add(receiver)

    const startOffset = receiver.location.startOffset
    const endOffset = node.messageLoc.startOffset + node.messageLoc.length

    this.references.push({ usage, attribute, startOffset, length: endOffset - startOffset })
  }

  private collectReference(node: PrismNode): void {
    if (!isCurrentConstant(node) || this.handledConstants.has(node)) return

    this.references.push({
      usage: "reference",
      attribute: null,
      startOffset: node.location.startOffset,
      length: node.location.length,
    })
  }
}

function localVariableName(attribute: string | null): string | null {
  if (!attribute || !/^[a-z_][a-zA-Z0-9_]*$/.test(attribute)) return null

  return attribute
}

function isCurrentConstant(node: PrismNode | null | undefined): node is PrismNode {
  if (!node || node.name !== "Current") return false

  return isPrismNodeType(node, "ConstantReadNode") || isPrismNodeType(node, "ConstantPathNode")
}

export class ActionViewNoCurrentAttributesInPartialsRule extends ParserRule {
  static ruleName = "actionview-no-current-attributes-in-partials"
  static introducedIn = this.version("unreleased")
  static defaultEnabledIn = this.version("unreleased")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error",
      frameworks: ["actionview"],
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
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

    const collector = new CurrentReferenceCollector()

    collector.visit(prismNode)

    const offsets = new SourceOffsets(source)

    return collector.references.map(reference => {
      const location = offsets.locationFromByteOffset(reference.startOffset, reference.length)
      const expression = substringFromByteOffset(source, reference.startOffset, reference.length)

      return this.createOffense(this.messageFor(reference, expression), location)
    })
  }

  private messageFor(reference: CurrentReference, expression: string): string {
    const local = localVariableName(reference.attribute)
    const advice = local ? `Pass \`${local}\` in as a local instead` : "Pass the value in as a local instead"

    switch (reference.usage) {
      case "read":
        return `Avoid reading \`${expression}\` in partials. ${advice}, since \`Current\` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.`
      case "write":
        return `Avoid assigning \`${expression}\` in partials. Set request-wide state in the controller, since a partial that changes \`Current\` affects every template rendered after it.`
      case "reference":
        return `Avoid referencing \`${expression}\` in partials. Pass the values the partial needs in as locals, since \`Current\` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.`
    }
  }
}
