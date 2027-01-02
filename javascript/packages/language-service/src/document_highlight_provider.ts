import { DocumentHighlight, DocumentHighlightKind, Range, Position } from "vscode-languageserver-types"
import { TextDocument } from "vscode-languageserver-textdocument"

import { Visitor } from "@herb-tools/core"
import { ParserService } from "./parser_service"
import { RubyLocalsIndex } from "./ruby_locals_index"

import { isERBIfNode, isERBElseNode, isHTMLOpenTagNode } from "@herb-tools/core"
import { erbTagToRange, tokenToRange, nodeToRange, openTagRanges, isPositionInRange, rangeSize } from "./range_utils"
import { slotNameGroupAt } from "./herb_attribute_links"

import type {
  Node,
  ERBNode,
  ERBCommentNode,
  ERBContentNode,
  HTMLElementNode,
  HTMLConditionalElementNode,
  HTMLAttributeNode,
  HTMLCommentNode,
  ERBIfNode,
  ERBUnlessNode,
  ERBCaseNode,
  ERBCaseMatchNode,
  ERBBeginNode,
  ERBRescueNode,
} from "@herb-tools/core"

export class DocumentHighlightCollector extends Visitor {
  public groups: Range[][] = []
  private processedIfNodes: Set<ERBIfNode> = new Set()
  private readonly document: TextDocument

  constructor(document: TextDocument) {
    super()

    this.document = document
  }

  visitERBNode(node: ERBNode): void {
    if ('end_node' in node && node.end_node) {
      this.addGroup([erbTagToRange(this.document, node), erbTagToRange(this.document, node.end_node)])
    }
  }

  visitERBContentNode(node: ERBContentNode): void {
    this.addGroup([tokenToRange(this.document, node.tag_opening), tokenToRange(this.document, node.tag_closing)])
    this.visitChildNodes(node)
  }

  visitERBCommentNode(node: ERBCommentNode): void {
    this.addGroup([tokenToRange(this.document, node.tag_opening), tokenToRange(this.document, node.tag_closing)])
    this.visitChildNodes(node)
  }

  visitHTMLCommentNode(node: HTMLCommentNode): void {
    this.addGroup([tokenToRange(this.document, node.comment_start), tokenToRange(this.document, node.comment_end)])
    this.visitChildNodes(node)
  }

  visitHTMLElementNode(node: HTMLElementNode): void {
    const ranges: (Range | null)[] = []

    if (node.open_tag && isHTMLOpenTagNode(node.open_tag)) {
      ranges.push(...openTagRanges(this.document, node.open_tag))
    } else if (node.open_tag) {
      ranges.push(nodeToRange(this.document, node.open_tag))
    }

    if (node.close_tag) {
      ranges.push(nodeToRange(this.document, node.close_tag))
    }

    this.addGroup(ranges)
    this.visitChildNodes(node)
  }

  visitHTMLAttributeNode(node: HTMLAttributeNode): void {
    const ranges: (Range | null)[] = []

    if (node.name) {
      ranges.push(nodeToRange(this.document, node.name))
    }

    if (node.equals) {
      ranges.push(tokenToRange(this.document, node.equals))
    }

    if (node.value) {
      ranges.push(nodeToRange(this.document, node.value))
    }

    this.addGroup(ranges)
    this.visitChildNodes(node)
  }

  visitHTMLConditionalElementNode(node: HTMLConditionalElementNode): void {
    const ranges: (Range | null)[] = []

    if (node.open_conditional) {
      ranges.push(erbTagToRange(this.document, node.open_conditional))
    }

    if (node.open_tag) {
      ranges.push(...openTagRanges(this.document, node.open_tag))
    }

    if (node.close_tag) {
      ranges.push(nodeToRange(this.document, node.close_tag))
    }

    if (node.close_conditional) {
      ranges.push(erbTagToRange(this.document, node.close_conditional))
    }

    this.addGroup(ranges)
    this.visitChildNodes(node)
  }

  visitERBIfNode(node: ERBIfNode): void {
    if (this.processedIfNodes.has(node)) {
      this.visitChildNodes(node)
      return
    }

    this.markIfChainAsProcessed(node)

    const ranges: (Range | null)[] = []
    ranges.push(erbTagToRange(this.document, node))

    let current: Node | null = node.subsequent

    while (current) {
      if (isERBIfNode(current)) {
        ranges.push(erbTagToRange(this.document, current))
        current = current.subsequent
      } else if (isERBElseNode(current)) {
        ranges.push(erbTagToRange(this.document, current))
        break
      } else {
        break
      }
    }

    if (node.end_node) {
      ranges.push(erbTagToRange(this.document, node.end_node))
    }

    this.addGroup(ranges)
    this.visitChildNodes(node)
  }

  visitERBUnlessNode(node: ERBUnlessNode): void {
    const ranges: (Range | null)[] = []
    ranges.push(erbTagToRange(this.document, node))

    if (node.else_clause) {
      ranges.push(erbTagToRange(this.document, node.else_clause))
    }

    if (node.end_node) {
      ranges.push(erbTagToRange(this.document, node.end_node))
    }

    this.addGroup(ranges)
    this.visitChildNodes(node)
  }

  visitERBCaseNode(node: ERBCaseNode): void {
    this.visitERBAnyCaseNode(node)
  }

  visitERBCaseMatchNode(node: ERBCaseMatchNode): void {
    this.visitERBAnyCaseNode(node)
  }

  visitERBAnyCaseNode(node: ERBCaseNode | ERBCaseMatchNode): void {
    const ranges: (Range | null)[] = []
    ranges.push(erbTagToRange(this.document, node))

    for (const condition of node.conditions) {
      ranges.push(erbTagToRange(this.document, condition as ERBNode))
    }

    if (node.else_clause) {
      ranges.push(erbTagToRange(this.document, node.else_clause))
    }

    if (node.end_node) {
      ranges.push(erbTagToRange(this.document, node.end_node))
    }

    this.addGroup(ranges)
    this.visitChildNodes(node)
  }

  visitERBBeginNode(node: ERBBeginNode): void {
    const ranges: (Range | null)[] = []
    ranges.push(erbTagToRange(this.document, node))

    let rescue: ERBRescueNode | null = node.rescue_clause

    while (rescue) {
      ranges.push(erbTagToRange(this.document, rescue))
      rescue = rescue.subsequent
    }

    if (node.else_clause) {
      ranges.push(erbTagToRange(this.document, node.else_clause))
    }

    if (node.ensure_clause) {
      ranges.push(erbTagToRange(this.document, node.ensure_clause))
    }

    if (node.end_node) {
      ranges.push(erbTagToRange(this.document, node.end_node))
    }

    this.addGroup(ranges)
    this.visitChildNodes(node)
  }

  private markIfChainAsProcessed(node: ERBIfNode): void {
    this.processedIfNodes.add(node)

    let current: Node | null = node.subsequent

    while (current) {
      if (isERBIfNode(current)) {
        this.processedIfNodes.add(current)
        current = current.subsequent
      } else {
        break
      }
    }
  }

  private addGroup(ranges: (Range | null)[]): void {
    const filtered = ranges.filter((r): r is Range => r !== null)
    if (filtered.length >= 2) {
      this.groups.push(filtered)
    }
  }
}

export class DocumentHighlightProvider {
  private parserService: ParserService

  constructor(parserService: ParserService) {
    this.parserService = parserService
  }

  getDocumentHighlights(textDocument: TextDocument, position: Position): DocumentHighlight[] {
    const index = RubyLocalsIndex.build(this.parserService, textDocument)
    const local = index.at(position)

    if (local) {
      return [
        DocumentHighlight.create(local.declaration, DocumentHighlightKind.Write),
        ...local.usages.map(usage => DocumentHighlight.create(usage, DocumentHighlightKind.Read)),
        ...(local.defaultValue ? [DocumentHighlight.create(local.defaultValue, DocumentHighlightKind.Text)] : [])
      ]
    }

    const slotGroup = slotNameGroupAt(index.herbAttributes, position, isPositionInRange)

    if (slotGroup) {
      return [
        ...slotGroup.declarations.map(declaration => DocumentHighlight.create(declaration, DocumentHighlightKind.Write)),
        ...slotGroup.usages.map(usage => DocumentHighlight.create(usage, DocumentHighlightKind.Read))
      ]
    }

    const parseResult = this.parserService.parseDocument(textDocument)
    const collector = new DocumentHighlightCollector(textDocument)
    collector.visit(parseResult.document)

    let bestGroup: Range[] | null = null
    let bestSize = Infinity

    for (const group of collector.groups) {
      const matchingRange = group.find(range => isPositionInRange(position, range))

      if (matchingRange) {
        const size = rangeSize(matchingRange)

        if (size < bestSize) {
          bestSize = size
          bestGroup = group
        }
      }
    }

    if (bestGroup) {
      return bestGroup.map(range => DocumentHighlight.create(range, DocumentHighlightKind.Text))
    }

    return []
  }

}
