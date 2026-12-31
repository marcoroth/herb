import { Visitor, isERBEscapedNode, isERBOutputNode, isPrismNodeType, stringIndexFromByteOffset } from "@herb-tools/core"
import { ignoresBlockValue } from "./prism-rule-utils.js"

import type { DocumentNode, ERBNode, PrismNode, PrismNodes, Token } from "@herb-tools/core"

const BLANK_LINE_AFTER_TAG = /^[ \t]*\r?\n/
const TRAILING_INDENTATION = /[ \t]*$/

/**
 * What happens to the value of an expression:
 *
 * - `discarded`: nothing reads it, as for `"a"` in `"a"; b`.
 * - `returned`: a block returns it to a call that is a statement of its own, as in `card do "a" end`. The
 *   method can read it, but the template doesn't use what the call returns.
 * - `used`: the template reads it, as in `title = if admin? then "a" end`.
 * - `operand`: it is part of another expression, as `"a"` in `"a".upcase`. Unlike `used`, that says nothing
 *   about the statement it is in, so it isn't recorded.
 */
type Usage = "discarded" | "returned" | "used" | "operand"

/**
 * The statements in a template that something reads the value of, even though their ERB tag is silent. That is
 * the last statement of a block, and of every branch of a conditional that is assigned or passed on.
 *
 * Text rendered after a statement compiles to a write to the output buffer, which replaces the value.
 */
export class UsedValues {
  static collect(document: DocumentNode): UsedValues {
    const collector = new UsedValuesCollector(RenderedText.collect(document))

    if (document.prismNode) collector.collect(document.prismNode)

    return new UsedValues(collector.used, collector.returned)
  }

  private constructor(private readonly used: Set<string>, private readonly returned: Set<string>) {}

  /**
   * Whether the template uses the value of a statement.
   */
  isUsed(node: PrismNode): boolean {
    return this.used.has(locationKey(node))
  }

  /**
   * Whether the template uses the value of a statement, or a block returns it to a method that can.
   */
  isUsedOrReturned(node: PrismNode): boolean {
    return this.isUsed(node) || this.returned.has(locationKey(node))
  }
}

class UsedValuesCollector {
  readonly used = new Set<string>()
  readonly returned = new Set<string>()

  constructor(private readonly renderedText: RenderedText) {}

  collect(program: PrismNode): void {
    this.visit(program, "discarded", endOffset(program))
  }

  /**
   * `end` is the offset of the keyword or delimiter that ends the statements the node is in.
   */
  private visit(node: PrismNode | null | undefined, usage: Usage, end: number): void {
    if (!node) return

    if (isPrismNodeType(node, "ProgramNode")) {
      this.visit(node.statements, usage, end)
    } else if (isPrismNodeType(node, "StatementsNode")) {
      this.visitStatements(node, usage, end)
    } else if (isPrismNodeType(node, "ParenthesesNode")) {
      this.visit(node.body, usage, startOffset(node.closingLoc) ?? end)
    } else if (isPrismNodeType(node, "IfNode")) {
      const branchEnd = startOffset(node.endKeywordLoc) ?? end

      this.visit(node.predicate, "operand", end)
      this.visit(node.statements, usage, startOffset(node.subsequent?.location) ?? branchEnd)
      this.visit(node.subsequent, usage, branchEnd)
    } else if (isPrismNodeType(node, "UnlessNode")) {
      const branchEnd = startOffset(node.endKeywordLoc) ?? end

      this.visit(node.predicate, "operand", end)
      this.visit(node.statements, usage, startOffset(node.elseClause?.location) ?? branchEnd)
      this.visit(node.elseClause, usage, branchEnd)
    } else if (isPrismNodeType(node, "CaseNode") || isPrismNodeType(node, "CaseMatchNode")) {
      this.visitCase(node, usage, end)
    } else if (isPrismNodeType(node, "WhenNode") || isPrismNodeType(node, "InNode") || isPrismNodeType(node, "ElseNode")) {
      this.visit(node.statements, usage, end)
    } else if (isPrismNodeType(node, "BeginNode")) {
      this.visitBegin(node, usage, end)
    } else if (isPrismNodeType(node, "RescueNode")) {
      this.visit(node.statements, usage, startOffset(node.subsequent?.location) ?? end)
      this.visit(node.subsequent, usage, end)
    } else if (isPrismNodeType(node, "WhileNode") || isPrismNodeType(node, "UntilNode")) {
      this.visit(node.predicate, "operand", end)
      this.visit(node.statements, "discarded", end)
    } else if (isPrismNodeType(node, "ForNode")) {
      this.visit(node.collection, "operand", end)
      this.visit(node.statements, "discarded", end)
    } else if (isPrismNodeType(node, "AndNode")) {
      this.visit(node.left, "operand", end)
      this.visit(node.right, usage, end)
    } else if (isPrismNodeType(node, "OrNode")) {
      this.visit(node.left, usage, end)
      this.visit(node.right, usage, end)
    } else if (isPrismNodeType(node, "RescueModifierNode")) {
      this.visit(node.expression, usage, end)
      this.visit(node.rescueExpression, usage, end)
    } else {
      this.record(node, usage)
      this.visitOperands(node, usage)
    }
  }

  private visitStatements(node: PrismNodes.StatementsNode, usage: Usage, end: number): void {
    const last = node.body.at(-1)

    for (const statement of node.body) {
      const isValue = statement === last && !this.renderedText.isBetween(endOffset(statement), end)

      this.visit(statement, isValue ? asStatementUsage(usage) : "discarded", end)
    }
  }

  private visitCase(node: PrismNodes.CaseNode | PrismNodes.CaseMatchNode, usage: Usage, end: number): void {
    const branchEnd = startOffset(node.endKeywordLoc) ?? end
    const branches: PrismNode[] = [...node.conditions, node.elseClause].filter(branch => branch !== null)

    this.visit(node.predicate, "operand", end)

    branches.forEach((branch, index) => {
      this.visit(branch, usage, startOffset(branches[index + 1]?.location) ?? branchEnd)
    })
  }

  private visitBegin(node: PrismNodes.BeginNode, usage: Usage, end: number): void {
    const ensureEnd = startOffset(node.endKeywordLoc) ?? end
    const elseEnd = startOffset(node.ensureClause?.location) ?? ensureEnd
    const rescueEnd = startOffset(node.elseClause?.location) ?? elseEnd

    this.visit(node.statements, node.elseClause ? "discarded" : usage, startOffset(node.rescueClause?.location) ?? rescueEnd)
    this.visit(node.rescueClause, usage, rescueEnd)
    this.visit(node.elseClause, usage, elseEnd)
    this.visit(node.ensureClause?.statements, "discarded", ensureEnd)
  }

  private visitOperands(node: PrismNode, usage: Usage): void {
    const bodyEnd = startOffset(node.endKeywordLoc ?? node.closingLoc)

    for (const child of node.childNodes()) {
      if (!child) continue

      if (isPrismNodeType(child, "BlockNode")) {
        this.visit(child.body, blockValueUsage(node, usage), child.closingLoc.startOffset)
      } else if (isClassOrModule(node) && child === node.body) {
        this.visit(child, usage, bodyEnd ?? endOffset(child))
      } else {
        this.visit(child, "operand", bodyEnd ?? endOffset(child))
      }
    }
  }

  private record(node: PrismNode, usage: Usage): void {
    if (usage === "used") this.used.add(locationKey(node))
    if (usage === "returned") this.returned.add(locationKey(node))
  }
}

/**
 * The text that a template writes to the output buffer, without the whitespace that is trimmed around silent
 * tags.
 */
class RenderedText {
  static collect(document: DocumentNode): RenderedText {
    const source = document.source
    if (!source) return new RenderedText([])

    const collector = new ERBTagCollector()
    collector.visit(document)

    const tags = collector.tags.sort((a, b) => a.opening.range.from - b.opening.range.from)
    const offsets: number[] = []

    tags.forEach((tag, index) => {
      const nextTag = tags[index + 1]

      if (nextTag && rendersTextBetween(source, tag, nextTag)) offsets.push(tag.closing.range.to)
    })

    return new RenderedText(offsets)
  }

  private constructor(private readonly offsets: number[]) {}

  isBetween(from: number, to: number): boolean {
    let low = 0
    let high = this.offsets.length

    while (low < high) {
      const middle = (low + high) >> 1

      if (this.offsets[middle] < from) {
        low = middle + 1
      } else {
        high = middle
      }
    }

    return low < this.offsets.length && this.offsets[low] < to
  }
}

interface ERBTag {
  opening: Token
  closing: Token
  isSilent: boolean
}

class ERBTagCollector extends Visitor {
  readonly tags: ERBTag[] = []

  visitERBNode(node: ERBNode): void {
    if (!node.tag_opening || !node.tag_closing) return
    if (isERBEscapedNode(node)) return

    this.tags.push({
      opening: node.tag_opening,
      closing: node.tag_closing,
      isSilent: !isERBOutputNode(node),
    })
  }
}

/**
 * Whether the text between two neighboring ERB tags ends up in the output buffer. The whitespace around a
 * silent tag is only trimmed when the tag is alone on its line.
 */
function rendersTextBetween(source: string, tag: ERBTag, nextTag: ERBTag): boolean {
  let between = source.slice(
    stringIndexFromByteOffset(source, tag.closing.range.to),
    stringIndexFromByteOffset(source, nextTag.opening.range.from),
  )

  if (isTrimmed(source, tag)) between = between.replace(BLANK_LINE_AFTER_TAG, "")
  if (isTrimmed(source, nextTag)) between = between.replace(TRAILING_INDENTATION, "")

  return between !== ""
}

function isTrimmed(source: string, tag: ERBTag): boolean {
  if (!tag.isSilent) return false

  let index = stringIndexFromByteOffset(source, tag.opening.range.from) - 1
  while (source[index] === " " || source[index] === "\t") index--

  if (index >= 0 && source[index] !== "\n") return false

  return BLANK_LINE_AFTER_TAG.test(source.slice(stringIndexFromByteOffset(source, tag.closing.range.to)))
}

function asStatementUsage(usage: Usage): Usage {
  return usage === "operand" ? "used" : usage
}

function isClassOrModule(node: PrismNode): boolean {
  return isPrismNodeType(node, "ClassNode") || isPrismNodeType(node, "ModuleNode") || isPrismNodeType(node, "SingletonClassNode")
}

function blockValueUsage(call: PrismNode, usage: Usage): Usage {
  if (ignoresBlockValue(call)) return "discarded"

  return usage === "used" || usage === "operand" ? "used" : "returned"
}

function startOffset(location: PrismNode["location"] | null | undefined): number | null {
  return location?.startOffset ?? null
}

function endOffset(node: PrismNode): number {
  return node.location.startOffset + node.location.length
}

function locationKey(node: PrismNode): string {
  return `${node.location.startOffset}:${node.location.length}`
}
