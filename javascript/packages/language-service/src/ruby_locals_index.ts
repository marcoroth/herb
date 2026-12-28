import { Range, Position } from "vscode-languageserver-types"
import { TextDocument } from "vscode-languageserver-textdocument"

import { Visitor, PrismVisitor, RubyReferenceCollector } from "@herb-tools/core"
import { StrictLocalsCollector } from "./strict_locals_collector"

import { lspPosition, isPositionInRange, nodeToRange } from "./range_utils"
import { stringIndexFromByteOffset, isERBBlockNode, isERBIterationBlockNode, isERBContentNode } from "@herb-tools/core"
import { collectHerbAttributes, collectStateDirectives } from "./herb_attribute_links"

import type { HerbAttributeLinks, AttributeStateUsage } from "./herb_attribute_links"

import type { ParserService } from "./parser_service"
import type { DocumentNode, Node, PrismNode, PrismNodes, RubyReference, ERBCommentNode, ERBContentNode } from "@herb-tools/core"
import type { StateSignature } from "@herb-tools/client/directives"

const PARSER_OPTIONS = { prism_program: true, strict_locals: true, action_view_helpers: true } as const

export interface RubyLocal {
  name: string
  origin: "strict" | "block" | "state"
  declaration: Range
  usages: Range[]
  defaultValue?: Range
}

export class RubyLocalsIndex {
  readonly locals: RubyLocal[]
  readonly herbAttributes: HerbAttributeLinks

  private constructor(locals: RubyLocal[], herbAttributes: HerbAttributeLinks) {
    this.locals = locals
    this.herbAttributes = herbAttributes
  }

  static build(parserService: ParserService, textDocument: TextDocument): RubyLocalsIndex {
    const text = textDocument.getText()

    const empty = { stateUsages: [], slotNames: [] }

    const result = parserService.parseContent(text, PARSER_OPTIONS, textDocument.uri)
    if (result.failed) return new RubyLocalsIndex([], empty)

    const document = result.value as DocumentNode
    if (!document.prismNode) return new RubyLocalsIndex([], empty)

    const references = new RubyReferenceCollector()

    references.visit(document.prismNode)

    const shadowed = new ShadowedOffsetCollector()

    shadowed.visit(document.prismNode)

    const toRange = (reference: RubyReference) => referenceRange(reference, textDocument, text)
    const herbAttributes = collectHerbAttributes(document)

    return new RubyLocalsIndex([
      ...strictLocals(document, references, shadowed.offsets, toRange),
      ...blockLocals(document, references, shadowed.offsets, toRange),
      ...stateLocals(document, references, toRange, herbAttributes.stateUsages)
    ], herbAttributes)
  }

  at(position: Position): RubyLocal | null {
    let best: RubyLocal | null = null

    for (const local of this.locals) {
      const onDefault = local.defaultValue !== undefined && isPositionInRange(position, local.defaultValue)

      if (!isPositionInRange(position, local.declaration) && !onDefault && !local.usages.some(usage => isPositionInRange(position, usage))) continue
      if (!best || encloses(best.declaration, local.declaration)) best = local
    }

    return best
  }
}

function strictLocals(document: DocumentNode, references: RubyReferenceCollector, shadowed: ReadonlySet<number>, toRange: (reference: RubyReference) => Range): RubyLocal[] {
  const blocks = blockRanges(document)

  return strictLocalDeclarations(document).map(declaration => {
    const claimed = new Set(
      references.localBindings
        .filter(binding => binding.name === declaration.name)
        .flatMap(binding => readsInScope(binding, readsAfter(binding, references, shadowed), blocks, toRange))
    )

    const usages = [...references.bareCalls, ...references.localReads]
      .filter(usage => usage.name === declaration.name && !claimed.has(usage))
      .sort((first, second) => first.startOffset - second.startOffset)

    return {
      name: declaration.name,
      origin: "strict",
      declaration: nameRange(declaration.location.start, declaration.name),
      usages: usages.map(toRange)
    }
  })
}

function blockLocals(document: DocumentNode, references: RubyReferenceCollector, shadowed: ReadonlySet<number>, toRange: (reference: RubyReference) => Range): RubyLocal[] {
  const blocks = blockRanges(document)
  const strictNames = new Set(strictLocalDeclarations(document).map(declaration => declaration.name))

  return references.localBindings.map(binding => {
    const reads = strictNames.has(binding.name)
      ? readsAfter(binding, references, shadowed)
      : references.localReads.filter(read => read.name === binding.name)

    return {
      name: binding.name,
      origin: "block",
      declaration: toRange(binding),
      usages: readsInScope(binding, reads, blocks, toRange).map(toRange)
    }
  })
}

function strictLocalDeclarations(document: DocumentNode): StrictLocalsCollector["declarations"] {
  const collector = new StrictLocalsCollector()

  collector.visit(document)

  return collector.declarations
}

function readsAfter(binding: RubyReference, references: RubyReferenceCollector, shadowed: ReadonlySet<number>): RubyReference[] {
  return references.localReads.filter(read =>
    read.name === binding.name &&
    read.startOffset > binding.startOffset &&
    shadowed.has(read.startOffset) === shadowed.has(binding.startOffset)
  )
}

function readsInScope(binding: RubyReference, reads: RubyReference[], blocks: Range[], toRange: (reference: RubyReference) => Range): RubyReference[] {
  const scope = innermostEnclosing(blocks, toRange(binding))

  return scope ? reads.filter(read => encloses(scope, toRange(read))) : reads
}

function stateLocals(document: DocumentNode, references: RubyReferenceCollector, toRange: (reference: RubyReference) => Range, attributeUsages: AttributeStateUsage[]): RubyLocal[] {
  return collectStateDirectives(document).flatMap(({ node, signature }) =>
    signature.declarations.map(declaration => ({
      name: declaration.name,
      origin: "state",
      declaration: contentRange(node, declaration.nameOffset, declaration.name.length),
      usages: [
        ...references.bareCalls
          .filter(call => call.name === declaration.name || call.name === `${declaration.name}?`)
          .map(toRange),
        ...attributeUsages.filter(usage => usage.name === declaration.name).map(usage => usage.range)
      ],
      defaultValue: declaration.defaultSource === "" ? undefined : contentRange(node, declaration.defaultOffset, declaration.defaultSource.length)
    }))
  )
}

class ShadowedOffsetCollector extends PrismVisitor {
  readonly offsets = new Set<number>()

  private enclosingParameters: ReadonlySet<string> = new Set()

  override visitChildNodes(node: PrismNode): void {
    if (node.name && this.enclosingParameters.has(node.name)) {
      this.offsets.add((node.nameLoc ?? node.location).startOffset)
    }

    super.visitChildNodes(node)
  }

  override visitBlockNode(node: PrismNodes.BlockNode): void {
    this.visitScope(node)
  }

  override visitLambdaNode(node: PrismNodes.LambdaNode): void {
    this.visitScope(node)
  }

  override visitDefNode(node: PrismNodes.DefNode): void {
    this.visitScope(node)
  }

  private visitScope(node: PrismNodes.BlockNode | PrismNodes.LambdaNode | PrismNodes.DefNode): void {
    const previous = this.enclosingParameters

    this.enclosingParameters = new Set([...previous, ...parameterNames(node.parameters)])
    this.visitChildNodes(node)
    this.enclosingParameters = previous
  }
}

function parameterNames(node: PrismNode | null): string[] {
  if (!node) return []

  const type = node.constructor.name
  const names: string[] = node.childNodes().flatMap((child: PrismNode | null) => parameterNames(child))

  if (node.name && (type.endsWith("ParameterNode") || type === "BlockLocalVariableNode")) names.push(node.name)

  return names
}

function contentRange(node: ERBCommentNode | ERBContentNode, offset: number, length: number): Range {
  const content = node.content

  if (!content) return nodeToRange(node)

  const before = content.value.slice(0, offset)
  const lines = before.split("\n")
  const line = content.location.start.line + lines.length - 1
  const column = lines.length === 1 ? content.location.start.column + before.length : lines[lines.length - 1].length
  const from = lspPosition({ line, column })

  return Range.create(from, Position.create(from.line, from.character + length))
}

function blockRanges(document: DocumentNode): Range[] {
  const collector = new BlockRangeCollector()

  collector.visit(document)

  return collector.ranges
}

class BlockRangeCollector extends Visitor {
  readonly ranges: Range[] = []

  visitChildNodes(node: Node): void {
    if (isERBBlockNode(node) || isERBIterationBlockNode(node)) this.ranges.push(nodeToRange(node))

    super.visitChildNodes(node)
  }
}

function innermostEnclosing(ranges: Range[], inner: Range): Range | null {
  let best: Range | null = null

  for (const range of ranges) {
    if (!encloses(range, inner)) continue
    if (!best || encloses(best, range)) best = range
  }

  return best
}

function encloses(outer: Range, inner: Range): boolean {
  return isPositionInRange(inner.start, outer) && isPositionInRange(inner.end, outer)
}

function nameRange(start: { line: number, column: number }, name: string): Range {
  const from = lspPosition(start)

  return Range.create(from, Position.create(from.line, from.character + name.length))
}

function referenceRange(reference: RubyReference, textDocument: TextDocument, text: string): Range {
  const start = stringIndexFromByteOffset(text, reference.startOffset)
  const end = stringIndexFromByteOffset(text, reference.startOffset + reference.length)

  return Range.create(textDocument.positionAt(start), textDocument.positionAt(end))
}
