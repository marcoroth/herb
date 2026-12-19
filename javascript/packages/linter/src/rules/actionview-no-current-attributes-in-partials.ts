import { Position, PrismVisitor, SourceOffsets, Visitor, isPrismNodeType, isRubyParameterNode, substringFromByteOffset } from "@herb-tools/core"
import { ParserRule } from "../types.js"

import { isPartialFile } from "../utils/file-utils.js"

import type { ERBStrictLocalsNode, HerbBackend, ParseResult, ParserOptions, PrismNode, RubyParameterNode } from "@herb-tools/core"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"

type CurrentUsage = "read" | "write" | "reference"

interface CurrentReference {
  usage: CurrentUsage
  attribute: string | null
  startOffset: number
  length: number
}

interface DefaultedReference extends CurrentReference {
  local: string
}

const COMPARISON_OPERATORS = new Set(["==", "!=", "<=", ">=", "==="])

const RUBY_KEYWORDS = new Set([
  "__ENCODING__", "__FILE__", "__LINE__", "alias", "and", "begin", "break", "case", "class", "def",
  "do", "else", "elsif", "end", "ensure", "false", "for", "if", "in", "module", "next", "nil", "not",
  "or", "redo", "rescue", "retry", "return", "self", "super", "then", "true", "undef", "unless",
  "until", "when", "while", "yield",
])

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

class StrictLocalsDefaultCollector extends Visitor {
  public readonly references: DefaultedReference[] = []

  constructor(private readonly herb: HerbBackend, private readonly source: string, private readonly offsets: SourceOffsets) {
    super()
  }

  visitERBStrictLocalsNode(node: ERBStrictLocalsNode): void {
    for (const local of node.locals) {
      if (isRubyParameterNode(local)) this.collectDefault(local)
    }
  }

  private collectDefault(local: RubyParameterNode): void {
    const defaultValue = local.default_value
    const name = local.name?.value

    if (!defaultValue || !name || !defaultValue.location) return

    const program = this.parseRuby(defaultValue.content)
    const startIndex = this.stringIndexFromCharacterPosition(defaultValue.location.start)

    if (!program || startIndex === null) return

    const defaultStartOffset = this.offsets.byteOffsetFromStringIndex(startIndex)
    const collector = new CurrentReferenceCollector()

    collector.visit(program)

    for (const reference of collector.references) {
      this.references.push({ ...reference, local: name, startOffset: defaultStartOffset + reference.startOffset })
    }
  }

  private stringIndexFromCharacterPosition(position: Position): number | null {
    const lineStart = this.offsets.stringIndexFromPosition(Position.from(position.line, 0))

    if (lineStart === null) return null

    let index = lineStart

    for (let character = 0; character < position.column; character++) {
      const codePoint = this.source.codePointAt(index)

      if (codePoint === undefined) return null

      index += codePoint > 0xFFFF ? 2 : 1
    }

    return index
  }

  private parseRuby(source: string): PrismNode | null {
    try {
      return this.herb.parseRuby(source).value
    } catch {
      return null
    }
  }
}

function isSetterName(name: string | null | undefined): boolean {
  if (!name || !name.endsWith("=")) return false

  return !COMPARISON_OPERATORS.has(name)
}

function localVariableName(attribute: string | null): string | null {
  if (!attribute || !/^[a-z_][a-zA-Z0-9_]*$/.test(attribute)) return null
  if (RUBY_KEYWORDS.has(attribute)) return null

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

    const defaults = new StrictLocalsDefaultCollector(context.herb, source, offsets)

    defaults.visit(result.value)

    for (const reference of defaults.references) {
      const expression = substringFromByteOffset(source, reference.startOffset, reference.length)

      offenses.push(this.createOffense(this.defaultMessageFor(reference, expression), offsets.locationFromByteOffset(reference.startOffset, reference.length)))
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

  private defaultMessageFor(reference: DefaultedReference, expression: string): string {
    if (reference.usage !== "read") return this.messageFor(reference, expression)

    return `Avoid defaulting \`${reference.local}\` to \`${expression}\` in partials. Make \`${reference.local}\` a required local and pass it from the caller, since \`Current\` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.`
  }
}
