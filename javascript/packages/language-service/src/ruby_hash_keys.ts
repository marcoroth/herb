import { PrismVisitor, isPrismNodeType } from "@herb-tools/core"

import type { PrismNode, PrismNodes } from "@herb-tools/core"

export function hashKeyName(element: PrismNode): string | null {
  if (!isPrismNodeType(element, "AssocNode")) return null

  const { key } = element
  if (!isPrismNodeType(key, "SymbolNode") && !isPrismNodeType(key, "StringNode")) return null

  return key.unescaped.value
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
