import { Range, Position } from "vscode-languageserver-types"
import { TextDocument } from "vscode-languageserver-textdocument"

import { Visitor, RubyReferenceCollector } from "@herb-tools/core"
import { StrictLocalsCollector } from "./strict_locals_collector"

import { documentRangeWithin, isPositionInRange, nodeToRange } from "./range_utils"
import { stringIndexFromByteOffset, isERBBlockNode, isERBIterationBlockNode, isERBContentNode } from "@herb-tools/core"
import { collectHerbAttributes, collectStateDirectives } from "./herb_attribute_links"

import type { HerbAttributeLinks, AttributeStateUsage } from "./herb_attribute_links"

import type { ParserService } from "./parser_service"
import type { DocumentNode, Node, RubyReference, ERBCommentNode, ERBContentNode } from "@herb-tools/core"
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

    const toRange = (reference: RubyReference) => referenceRange(reference, textDocument, text)
    const herbAttributes = collectHerbAttributes(textDocument, document)

    return new RubyLocalsIndex([
      ...strictLocals(textDocument, document, references, toRange),
      ...blockLocals(textDocument, document, references, toRange),
      ...stateLocals(textDocument, document, references, toRange, herbAttributes.stateUsages)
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

function strictLocals(textDocument: TextDocument, document: DocumentNode, references: RubyReferenceCollector, toRange: (reference: RubyReference) => Range): RubyLocal[] {
  const collector = new StrictLocalsCollector()

  collector.visit(document)

  return collector.declarations.map(declaration => ({
    name: declaration.name,
    origin: "strict",
    declaration: documentRangeWithin(textDocument, declaration.location.start, 0, declaration.name.length),
    usages: references.bareCalls.filter(call => call.name === declaration.name).map(toRange)
  }))
}

function blockLocals(textDocument: TextDocument, document: DocumentNode, references: RubyReferenceCollector, toRange: (reference: RubyReference) => Range): RubyLocal[] {
  const blocks = blockRanges(textDocument, document)

  return references.localBindings.map(binding => {
    const range = toRange(binding)
    const scope = innermostEnclosing(blocks, range)
    const usages = references.localReads.filter(read => read.name === binding.name).map(toRange).filter(usage => !scope || encloses(scope, usage))

    return { name: binding.name, origin: "block", declaration: range, usages }
  })
}

function stateLocals(textDocument: TextDocument, document: DocumentNode, references: RubyReferenceCollector, toRange: (reference: RubyReference) => Range, attributeUsages: AttributeStateUsage[]): RubyLocal[] {
  return collectStateDirectives(document).flatMap(({ node, signature }) =>
    signature.declarations.map(declaration => ({
      name: declaration.name,
      origin: "state",
      declaration: contentRange(textDocument, node, declaration.nameOffset, declaration.name.length),
      usages: [
        ...references.bareCalls
          .filter(call => call.name === declaration.name || call.name === `${declaration.name}?`)
          .map(toRange),
        ...attributeUsages.filter(usage => usage.name === declaration.name).map(usage => usage.range)
      ],
      defaultValue: declaration.defaultSource === "" ? undefined : contentRange(textDocument, node, declaration.defaultOffset, declaration.defaultSource.length)
    }))
  )
}

function contentRange(textDocument: TextDocument, node: ERBCommentNode | ERBContentNode, offset: number, length: number): Range {
  const content = node.content

  if (!content) return nodeToRange(textDocument, node)

  return documentRangeWithin(textDocument, content.location.start, offset, length)
}

function blockRanges(textDocument: TextDocument, document: DocumentNode): Range[] {
  const collector = new BlockRangeCollector(textDocument)

  collector.visit(document)

  return collector.ranges
}

class BlockRangeCollector extends Visitor {
  readonly ranges: Range[] = []
  private readonly document: TextDocument

  constructor(document: TextDocument) {
    super()

    this.document = document
  }

  visitChildNodes(node: Node): void {
    if (isERBBlockNode(node) || isERBIterationBlockNode(node)) this.ranges.push(nodeToRange(this.document, node))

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

function referenceRange(reference: RubyReference, textDocument: TextDocument, text: string): Range {
  const start = stringIndexFromByteOffset(text, reference.startOffset)
  const end = stringIndexFromByteOffset(text, reference.startOffset + reference.length)

  return Range.create(textDocument.positionAt(start), textDocument.positionAt(end))
}
