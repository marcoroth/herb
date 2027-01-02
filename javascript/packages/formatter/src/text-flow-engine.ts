import { isNode } from "@herb-tools/core"
import { Node, Token, HTMLTextNode, HTMLElementNode, ERBCommentNode, ERBContentNode, WhitespaceNode } from "@herb-tools/core"


import {
  ASCII_WHITESPACE,
  buildLineWithWord,
  countAdjacentInlineElements,
  isAsciiWhitespaceNode,
  isClosingPunctuation,
  isInlineElement,
  isLineBreakingElement,
  isNonWhitespaceNode,
  isOwnLineERBTag,
  isERBTagNode,
  needsSpaceBetween,
  trimAsciiWhitespace,
  trimTrailingAsciiWhitespace,
} from "./format-helpers.js"

import {
  collectTextFlowRun as collectTextFlowRunHelper,
  isAdjacentRunGluedToText,
  isControlFlowGluedToOutput,
  isInTextFlowContext as isInTextFlowContextHelper,
  isTextFlowNode as isTextFlowNodeHelper,
  tryMergePunctuationText as tryMergePunctuationTextHelper,
} from "./text-flow-helpers.js"

import { TextFlowAnalyzer } from "./text-flow-analyzer.js"
import type { TextFlowAnalyzerDelegate } from "./text-flow-analyzer.js"

/**
 * Interface that the FormatPrinter implements to provide
 * rendering capabilities to the TextFlowEngine.
 */
export interface TextFlowDelegate extends TextFlowAnalyzerDelegate {
  readonly indent: string
  readonly maxLineLength: number

  push(line: string): void
  pushWithIndent(line: string): void
  renderInlineElementAsString(element: HTMLElementNode): string | null
  visit(node: Node): void
  preservedBlankLinesBetween(body: Node[], index: number): number
  markOutputEnd(target: Node | Token): void
  collectMarks<T>(callback: () => T): { result: T, targets: (Node | Token)[] }
  deferMarks(targets: (Node | Token)[]): void
}

/**
 * TextFlowEngine handles the formatting of mixed text + inline elements + ERB content.
 *
 * It orchestrates analysis (via TextFlowAnalyzer) and rendering phases:
 * groups adjacent inline elements, and wraps words to fit within line length constraints.
 */
export class TextFlowEngine {
  private analyzer: TextFlowAnalyzer

  constructor(private delegate: TextFlowDelegate) {
    this.analyzer = new TextFlowAnalyzer(delegate)
  }

  visitTextFlowChildren(children: Node[]): void {
    // The adjacent-inline shortcut does not include control-flow nodes.
    if (children.some((_, index) => isControlFlowGluedToOutput(children, index))) {
      this.buildAndWrapTextFlow(children)
      return
    }

    const adjacentInlineCount = countAdjacentInlineElements(children)

    if (adjacentInlineCount >= 2 && !isAdjacentRunGluedToText(children, 0, adjacentInlineCount)) {
      const { processedIndices } = this.renderAdjacentInlineElements(children, adjacentInlineCount)
      this.visitRemainingChildrenAsTextFlow(children, processedIndices)

      return
    }

    this.buildAndWrapTextFlow(children)
  }

  isInTextFlowContext(children: Node[]): boolean {
    return isInTextFlowContextHelper(children)
  }

  collectTextFlowRun(body: Node[], startIndex: number): { nodes: Node[], endIndex: number } | null {
    return collectTextFlowRunHelper(body, startIndex)
  }

  isTextFlowNode(node: Node): boolean {
    return isTextFlowNodeHelper(node)
  }

  private renderAdjacentInlineElements(children: Node[], count: number, startIndex = 0, alreadyProcessed?: Set<number>): { processedIndices: Set<number>; lastIndex: number } {
    let inlineContent = ""
    let inlineNodes: Node[] = []
    let processedCount = 0
    let lastProcessedIndex = -1
    const processedIndices = new Set<number>()

    const pushInlineContent = () => {
      this.delegate.pushWithIndent(inlineContent)
      inlineNodes.forEach(node => this.delegate.markOutputEnd(node))
      inlineContent = ""
      inlineNodes = []
    }

    for (let index = startIndex; index < children.length && processedCount < count; index++) {
      const child = children[index]

      if (isAsciiWhitespaceNode(child) || isNode(child, WhitespaceNode)) {
        continue
      }

      if (alreadyProcessed?.has(index)) {
        continue
      }

      if (isInlineElement(child)) {
        const rendered = this.delegate.renderInlineElementAsString(child)

        if (rendered === null) {
          if (inlineContent) pushInlineContent()

          this.delegate.visit(child)
          processedIndices.add(index)

          return { processedIndices, lastIndex: index }
        }

        if (!rendered) break

        inlineContent += rendered
        inlineNodes.push(child)
        processedCount++
        lastProcessedIndex = index
        processedIndices.add(index)

        if (inlineContent && isLineBreakingElement(child)) {
          pushInlineContent()

          break
        }
      } else if (isOwnLineERBTag(child)) {
        processedCount++
      } else if (isERBTagNode(child)) {
        inlineContent += this.delegate.renderERBAsString(child)
        inlineNodes.push(child)
        processedCount++
        lastProcessedIndex = index
        processedIndices.add(index)
      }
    }

    const next = children[lastProcessedIndex + 1]

    if (inlineContent && isNode(next, HTMLTextNode) && /^[.!?:;%]/.test(next.content)) {
      const wrapWidth = this.delegate.maxLineLength - this.delegate.indent.length
      const result = tryMergePunctuationTextHelper(inlineContent, trimAsciiWhitespace(next.content), wrapWidth, this.delegate.indent)

      lastProcessedIndex++
      inlineContent = result.mergedContent
      inlineNodes.push(next)
      processedIndices.add(lastProcessedIndex)
      pushInlineContent()

      result.wrappedLines.forEach(line => this.delegate.push(line))

      if (result.wrappedLines.length > 0) this.delegate.markOutputEnd(next)
    }

    if (inlineContent) {
      pushInlineContent()
    }

    return {
      processedIndices,
      lastIndex: lastProcessedIndex >= 0 ? lastProcessedIndex : startIndex + count - 1
    }
  }

  private visitRemainingChildrenAsTextFlow(children: Node[], processedIndices: Set<number>): void {
    let index = 0
    let textFlowBuffer: Node[] = []
    let remainingAdjacentCount = 0

    const flushTextFlow = () => {
      if (textFlowBuffer.length > 0) {
        this.buildAndWrapTextFlow(textFlowBuffer, children)
        textFlowBuffer = []
      }
    }

    while (index < children.length) {
      const child = children[index]

      if (processedIndices.has(index)) {
        index++
        continue
      }

      if (isAsciiWhitespaceNode(child) || isNode(child, WhitespaceNode)) {
        if (textFlowBuffer.length > 0) textFlowBuffer.push(child)

        index++
        continue
      }

      const adjacentCount = remainingAdjacentCount || countAdjacentInlineElements(children, index, processedIndices)
      remainingAdjacentCount = 0

      if (adjacentCount >= 2 && !isAdjacentRunGluedToText(children, index, adjacentCount)) {
        flushTextFlow()

        const { processedIndices: newProcessedIndices, lastIndex } =
          this.renderAdjacentInlineElements(children, adjacentCount, index, processedIndices)

        if (newProcessedIndices.size > 0) {
          newProcessedIndices.forEach(i => processedIndices.add(i))
          let passedCount = 0

          for (; index <= lastIndex; index++) {
            const passed = children[index]

            if (isERBTagNode(passed) || isNode(passed, HTMLElementNode)) passedCount++

            if (!processedIndices.has(index)) textFlowBuffer.push(passed)
          }

          remainingAdjacentCount = Math.max(0, adjacentCount - passedCount)
          continue
        }
      }

      textFlowBuffer.push(child)
      index++
    }

    flushTextFlow()
  }

  private buildAndWrapTextFlow(children: Node[], siblings: Node[] = children): void {
    const { result: unitsWithNodes, targets } = this.delegate.collectMarks(() => this.analyzer.buildContentUnits(children))
    const unclaimed = new Set(targets)
    const words: string[] = []
    const endingNodes = new Map<number, (Node | Token)[]>()

    for (const { unit, node, mergedNodes } of unitsWithNodes) {
      if (unit.breaksFlow) {
        this.flushWords(words, endingNodes)

        if (node) {
          if (isNode(node, HTMLElementNode) && isLineBreakingElement(node)) {
            const rendered = this.delegate.renderInlineElementAsString(node)

            if (rendered === null) {
              this.delegate.visit(node)
            } else {
              this.delegate.pushWithIndent(rendered)
              this.delegate.markOutputEnd(node)
            }
          } else {
            this.delegate.visit(node)
            this.pushBlankLinesAfterOwnLineTag(node, siblings)
          }
        }
      } else if (unit.isAtomic) {
        if (unit.content !== ' ' || words.length > 0) {
          words.push(unit.content)
        }
      } else {
        const text = unit.content.replace(ASCII_WHITESPACE, ' ')
        const hasLeadingSpace = text.startsWith(' ')
        const hasTrailingSpace = text.endsWith(' ')
        const trimmedText = trimAsciiWhitespace(text)

        if (trimmedText) {
          if (hasLeadingSpace && words.length > 0) {
            const lastIndex = words.length - 1

            if (!words[lastIndex].endsWith(' ')) {
              words[lastIndex] += ' '
            }
          }

          const parts = trimmedText.split(' ')

          for (let part = 1; part < parts.length; part++) {
            if (isClosingPunctuation(parts[part]) && !parts[part - 1].endsWith(' ')) {
              parts[part - 1] += ' '
            }
          }

          words.push(...parts)

          if (hasTrailingSpace && words.length > 0) {
            const lastIndex = words.length - 1

            if (!isClosingPunctuation(words[lastIndex])) {
              words[lastIndex] += ' '
            }
          }
        } else if (text === ' ' && words.length > 0) {
          const lastIndex = words.length - 1

          if (!words[lastIndex].endsWith(' ')) {
            words[lastIndex] += ' '
          }
        }
      }

      const unitNodes = [node, ...(mergedNodes ?? [])].filter(unitNode => unitNode !== null)

      if (!unit.breaksFlow && unitNodes.length > 0 && words.length > 0) {
        const lastIndex = words.length - 1
        const rendered = [...unclaimed].filter(target => unitNodes.some(unitNode => unitNode.location.covers(target.location)))

        rendered.forEach(target => unclaimed.delete(target))
        endingNodes.set(lastIndex, [...(endingNodes.get(lastIndex) ?? []), ...unitNodes, ...rendered])
      }
    }

    this.delegate.deferMarks([...unclaimed])

    // Trim trailing space from last word before final flush
    if (words.length > 0) {
      words[words.length - 1] = trimTrailingAsciiWhitespace(words[words.length - 1])
    }

    this.flushWords(words, endingNodes)
  }

  /**
   * Keep the blank lines the author wrote between an own-line tag and the content that follows it.
   */
  private pushBlankLinesAfterOwnLineTag(node: Node, siblings: Node[]): void {
    if (!isOwnLineERBTag(node)) return

    const nextIndex = siblings.indexOf(node) + 1

    if (!siblings.slice(nextIndex).some(isNonWhitespaceNode)) return

    const blankLines = this.delegate.preservedBlankLinesBetween(siblings, nextIndex)

    for (let blankLine = 0; blankLine < blankLines; blankLine++) {
      this.delegate.push("")
    }
  }

  private flushWords(words: string[], endingNodes: Map<number, (Node | Token)[]>): void {
    if (words.length > 0) {
      this.wrapAndPushWords(words, endingNodes)
      words.length = 0
      endingNodes.clear()
    }
  }

  private wrapAndPushWords(words: string[], endingNodes: Map<number, (Node | Token)[]>): void {
    const wrapWidth = this.delegate.maxLineLength - this.delegate.indent.length
    const lines: string[] = []
    const nodesEndingOnLine: (Node | Token)[][] = []
    let currentLine = ""
    let effectiveLength = 0

    for (const [wordIndex, word] of words.entries()) {
      const nextLine = buildLineWithWord(currentLine, word)
      const spaceBefore = currentLine && needsSpaceBetween(currentLine, word) ? 1 : 0
      const nextEffectiveLength = effectiveLength + spaceBefore + word.length

      if (currentLine && !isClosingPunctuation(word) && nextEffectiveLength > wrapWidth) {
        const trimmedLine = trimAsciiWhitespace(currentLine)

        if (trimmedLine) {
          lines.push(this.delegate.indent + trimmedLine)
        } else {
          lines.push("")
        }

        currentLine = word
        effectiveLength = word.length
      } else {
        currentLine = nextLine
        effectiveLength = nextEffectiveLength
      }

      nodesEndingOnLine[lines.length] = [...(nodesEndingOnLine[lines.length] ?? []), ...(endingNodes.get(wordIndex) ?? [])]
    }

    if (currentLine) {
      const trimmedLine = trimAsciiWhitespace(currentLine)

      if (trimmedLine) {
        lines.push(this.delegate.indent + trimmedLine)
      }
    }

    lines.forEach((line, index) => {
      this.delegate.push(line)
      nodesEndingOnLine[index]?.forEach(node => this.delegate.markOutputEnd(node))
    })
  }
}
