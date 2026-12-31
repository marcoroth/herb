import { PrismVisitor, isPrismNodeType, stringIndexFromByteOffset } from "@herb-tools/core"

import type { HerbBackend, PrismLocation, PrismNode } from "@herb-tools/core"

type Range = { start: number, end: number }

/**
 * Collects the parts of Ruby code that belong to the value of a string, symbol, regular
 * expression or heredoc, as string indexes into the source.
 */
class RubyLiteralCollector extends PrismVisitor {
  readonly fixedIndentation: Range[] = []
  readonly fixedLineEndings: Range[] = []

  constructor(private readonly source: string) {
    super()
  }

  visitStringNode(node: PrismNode): void {
    this.collectLiteral(node, node.contentLoc)
  }

  visitXStringNode(node: PrismNode): void {
    this.collectLiteral(node, node.contentLoc)
  }

  visitRegularExpressionNode(node: PrismNode): void {
    this.collectLiteral(node, node.contentLoc)
  }

  visitMatchLastLineNode(node: PrismNode): void {
    this.collectLiteral(node, node.contentLoc)
  }

  visitSymbolNode(node: PrismNode): void {
    this.collectLiteral(node, node.valueLoc)
  }

  visitInterpolatedStringNode(node: PrismNode): void {
    this.visitInterpolatedLiteral(node)
  }

  visitInterpolatedXStringNode(node: PrismNode): void {
    this.visitInterpolatedLiteral(node)
  }

  private visitInterpolatedLiteral(node: PrismNode): void {
    if (!this.isHeredoc(node)) {
      this.visitChildNodes(node)
      return
    }

    this.collectHeredoc(node, node.parts[0].location)

    for (const part of node.parts) {
      if (!isPrismNodeType(part, "StringNode")) part.accept(this)
    }
  }

  private collectLiteral(node: PrismNode, content: PrismLocation | null): void {
    if (!content) return

    if (this.isHeredoc(node)) {
      this.collectHeredoc(node, content)
      return
    }

    const start = this.indexOf(content.startOffset)
    const end = this.indexOf(content.startOffset + content.length)

    this.fixedIndentation.push({ start: start + 1, end })
    this.fixedLineEndings.push({ start, end })
  }

  /**
   * Ruby removes the common indentation of a squiggly heredoc, so its body can move as a
   * whole. A tab counts as up to 8 columns there, so that only holds when the body is not
   * indented with both tabs and spaces. Every other heredoc has to stay in place.
   */
  private collectHeredoc(node: PrismNode, body: PrismLocation): void {
    const start = this.indexOf(body.startOffset)
    const end = this.indexOf(node.closingLoc.startOffset)

    const indentation = this.source.slice(start, end).match(/^[ \t]+/gm)?.join("") ?? ""
    const canMove = this.openingOf(node).startsWith("<<~") && !(indentation.includes(" ") && indentation.includes("\t"))

    if (!canMove) {
      this.fixedIndentation.push({ start, end })
    }

    this.fixedLineEndings.push({ start, end })
  }

  private isHeredoc(node: PrismNode): boolean {
    return !!node.closingLoc && this.openingOf(node).startsWith("<<")
  }

  private openingOf(node: PrismNode): string {
    if (!node.openingLoc) return ""

    const { startOffset, length } = node.openingLoc

    return this.source.slice(this.indexOf(startOffset), this.indexOf(startOffset + length))
  }

  private indexOf(byteOffset: number): number {
    return stringIndexFromByteOffset(this.source, byteOffset)
  }
}

/**
 * Return the lines of multi-line ERB content without the surrounding blank lines, with
 * their common indentation replaced by the given one.
 *
 * Lines that belong to the value of a Ruby literal keep the whitespace that is part of it.
 */
export function reindentERBContentLines(content: string, indent: string, herb?: HerbBackend): string[] {
  const source = content.replace(/\r\n/g, "\n")
  const literals = new RubyLiteralCollector(source)

  if (source.trim().includes("\n")) {
    herb?.parseRuby(source).value?.accept(literals)
  }

  let offset = 0

  const lines = source.split("\n").map(line => {
    const start = offset
    const end = start + line.length

    offset = end + 1

    const hasFixedIndentation = literals.fixedIndentation.some(range => start >= range.start && start <= range.end)
    const hasFixedLineEnding = literals.fixedLineEndings.some(range => end >= range.start && end < range.end)

    return { hasFixedIndentation, text: hasFixedLineEnding ? line : line.trimEnd() }
  })

  while (lines.length > 0 && lines[0].text === "") lines.shift()
  while (lines.length > 0 && lines[lines.length - 1].text === "") lines.pop()

  const commonIndent = lines
    .filter(line => !line.hasFixedIndentation && line.text.trim() !== "")
    .reduce((minimum, line) => Math.min(minimum, line.text.match(/^[ \t]*/)![0].length), Infinity)

  return lines.map(({ hasFixedIndentation, text }) => {
    if (hasFixedIndentation) return text

    const dedented = text.slice(commonIndent)

    return dedented === "" ? "" : indent + dedented
  })
}
