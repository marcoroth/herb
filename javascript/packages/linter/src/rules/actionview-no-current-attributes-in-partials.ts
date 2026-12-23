import { PrismVisitor, SourceOffsets, isPrismNodeType, substringFromByteOffset } from "@herb-tools/core"
import { ParserRule } from "../types.js"

import { isPartialFile } from "../utils/file-utils.js"
import { localVariableName, strictLocalsDefaultsOf } from "../utils/strict-locals-utils.js"

import type { ParseResult, ParserOptions, PrismNode } from "@herb-tools/core"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"

type CurrentUsage = "read" | "write" | "reference"

interface CurrentReference {
  usage: CurrentUsage
  attribute: string | null
  startOffset: number
  length: number
}

const COMPARISON_OPERATORS = new Set(["==", "!=", "<=", ">=", "==="])

class CurrentReferenceCollector extends PrismVisitor {
  public readonly references: CurrentReference[] = []

  private readonly handledConstants = new Set<PrismNode>()

  visitCallNode(node: PrismNode): void {
    const usage = isSetterName(node.name) ? "write" : "read"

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

  visitCallTargetNode(node: PrismNode): void {
    this.collectAttributeAccess(node, "write")
    this.visitChildNodes(node)
  }

  visitIndexOrWriteNode(node: PrismNode): void {
    this.collectIndexAccess(node)
    this.visitChildNodes(node)
  }

  visitIndexAndWriteNode(node: PrismNode): void {
    this.collectIndexAccess(node)
    this.visitChildNodes(node)
  }

  visitIndexOperatorWriteNode(node: PrismNode): void {
    this.collectIndexAccess(node)
    this.visitChildNodes(node)
  }

  visitIndexTargetNode(node: PrismNode): void {
    this.collectIndexAccess(node)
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

  private collectIndexAccess(node: PrismNode): void {
    const receiver = node.receiver

    if (!isCurrentConstant(receiver) || !node.closingLoc) return

    this.handledConstants.add(receiver)

    const startOffset = receiver.location.startOffset
    const endOffset = node.closingLoc.startOffset + node.closingLoc.length

    this.references.push({ usage: "write", attribute: null, startOffset, length: endOffset - startOffset })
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

function isSetterName(name: string | null | undefined): boolean {
  if (!name || !name.endsWith("=")) return false

  return !COMPARISON_OPERATORS.has(name)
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
      strict_locals: true,
      prism_program: true,
    }
  }

  isEnabled(_result: ParseResult, context?: Partial<LintContext>): boolean {
    return isPartialFile(context?.fileName) === true
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const source = result.value.source
    const prismNode = result.value.prismNode

    if (!prismNode || !source) return []

    const offsets = new SourceOffsets(source)
    const collector = new CurrentReferenceCollector()

    collector.visit(prismNode)

    const offenses = collector.references.map(reference => {
      const expression = substringFromByteOffset(source, reference.startOffset, reference.length)

      return this.createOffense(this.messageFor(reference, expression), offsets.locationFromByteOffset(reference.startOffset, reference.length))
    })

    if (!context?.herb) return offenses

    for (const { local, program, startOffset } of strictLocalsDefaultsOf(result.value, context.herb, offsets)) {
      const defaultCollector = new CurrentReferenceCollector()

      defaultCollector.visit(program)

      for (const reference of defaultCollector.references) {
        const referenceOffset = startOffset + reference.startOffset
        const expression = substringFromByteOffset(source, referenceOffset, reference.length)

        offenses.push(this.createOffense(this.defaultMessageFor(reference, local, expression), offsets.locationFromByteOffset(referenceOffset, reference.length)))
      }
    }

    return offenses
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

  private defaultMessageFor(reference: CurrentReference, local: string, expression: string): string {
    if (reference.usage !== "read") return this.messageFor(reference, expression)

    return `Avoid defaulting \`${local}\` to \`${expression}\` in partials. Make \`${local}\` a required local and pass it from the caller, since \`Current\` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.`
  }
}
