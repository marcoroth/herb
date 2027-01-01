import { PrismVisitor, isPrismNodeType } from "@herb-tools/core"

import type { PrismLocation, PrismNode, PrismNodes } from "@herb-tools/core"

export function hashKeyName(element: PrismNode): string | null {
  if (!isPrismNodeType(element, "AssocNode")) return null

  const { key } = element
  if (!isPrismNodeType(key, "SymbolNode") && !isPrismNodeType(key, "StringNode")) return null

  return key.unescaped.value
}

/**
 * The name of a key that is followed by `:` or `=>`, without its quotes.
 */
export function writtenKeyLocation({ key, value }: PrismNodes.AssocNode): PrismLocation | null {
  if (isPrismNodeType(key, "SymbolNode")) return key.contentLoc
  if (isPrismNodeType(key, "StringNode") && !isPrismNodeType(value, "ErrorRecoveryNode")) return key.contentLoc

  return null
}

export interface WrittenKey {
  location: PrismLocation
  isQuoted: boolean
}

function isQuotedKey({ key }: PrismNodes.AssocNode): boolean {
  if (isPrismNodeType(key, "SymbolNode")) return !!key.openingLoc && !!key.closingLoc

  return isPrismNodeType(key, "StringNode")
}

class WrittenKeyLocator extends PrismVisitor {
  found: WrittenKey | null = null

  private readonly offset: number

  constructor(offset: number) {
    super()
    this.offset = offset
  }

  override visitAssocNode(node: PrismNodes.AssocNode): void {
    const location = writtenKeyLocation(node)

    if (location && location.startOffset <= this.offset && this.offset <= location.startOffset + location.length) {
      this.found = { location, isQuoted: isQuotedKey(node) }
    }

    this.visitChildNodes(node)
  }
}

class SiblingHashKeyCollector extends PrismVisitor {
  readonly keys = new Set<string>()

  private readonly name: string

  constructor(name: string) {
    super()
    this.name = name
  }

  override visitHashNode(node: PrismNodes.HashNode): void {
    this.collect(node)
  }

  override visitKeywordHashNode(node: PrismNodes.KeywordHashNode): void {
    this.collect(node)
  }

  private collect(node: PrismNodes.HashNode | PrismNodes.KeywordHashNode): void {
    const names = node.elements.map(hashKeyName).filter(name => name !== null)

    if (names.includes(this.name)) {
      names.filter(name => name !== this.name).forEach(name => this.keys.add(name))
    }

    this.visitChildNodes(node)
  }
}

/**
 * The other keys of the Ruby hash or keyword arguments that contain the given key.
 */
export function siblingHashKeys(program: PrismNode | null, name: string): Set<string> {
  const collector = new SiblingHashKeyCollector(name)
  if (program) collector.visit(program)

  return collector.keys
}

/**
 * The hash key with a separator at a byte offset.
 */
export function locateWrittenKey(program: PrismNode | null, offset: number): WrittenKey | null {
  const locator = new WrittenKeyLocator(offset)
  if (program) locator.visit(program)

  return locator.found
}
