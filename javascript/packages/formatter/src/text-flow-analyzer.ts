import { isNode, getTagName, isERBCommentNode,
  isInlineRubyCommentNode } from "@herb-tools/core"
import { Node, HTMLTextNode, HTMLElementNode, ERBCommentNode, ERBContentNode, WhitespaceNode } from "@herb-tools/core"

import type { ContentUnitWithNode } from "./format-helpers.js"

import {
  hasWhitespaceBetween,
  isAsciiWhitespaceNode,
  isInlineElement,
  isLineBreakingElement,
  isOwnLineERBTag,
  isERBTagNode,
} from "./format-helpers.js"

import {
  isGluedControlFlowNode,
  isGluedToNextSibling,
  isGluedToPreviousSibling,
  hasWhitespaceBeforeNode as hasWhitespaceBeforeNodeHelper,
  lastUnitEndsWithWhitespace as lastUnitEndsWithWhitespaceHelper,
  tryFuseAdjacentAtomic as tryFuseAdjacentAtomicHelper,
  tryMergeAtomicAfterText as tryMergeAtomicAfterTextHelper,
  tryMergeTextAfterAtomic as tryMergeTextAfterAtomicHelper,
} from "./text-flow-helpers.js"

/**
 * Interface that the delegate must implement to provide
 * rendering capabilities to the TextFlowAnalyzer.
 */
export interface TextFlowAnalyzerDelegate {
  tryRenderInlineElement(element: HTMLElementNode): string | null
  tryRenderGluedInlineElement(element: HTMLElementNode): string | null
  renderERBAsString(node: ERBContentNode | ERBCommentNode): string
  tryRenderControlFlowInline(node: Node): string | null
}

/**
 * TextFlowAnalyzer converts AST nodes into the ContentUnitWithNode[]
 * intermediate representation used by the TextFlowEngine for rendering.
 */
export class TextFlowAnalyzer {
  private delegate: TextFlowAnalyzerDelegate

  constructor(delegate: TextFlowAnalyzerDelegate) {
    this.delegate = delegate
  }

  buildContentUnits(children: Node[]): ContentUnitWithNode[] {
    const result: ContentUnitWithNode[] = []
    let lastProcessedIndex = -1

    for (let i = 0; i < children.length; i++) {
      const child = children[i]

      if (isNode(child, WhitespaceNode)) continue

      if (isAsciiWhitespaceNode(child) && !(isNode(child, HTMLTextNode) && child.content === ' ')) {
        if (lastProcessedIndex >= 0) {
          const hasNonWhitespaceAfter = children.slice(i + 1).some(node =>
            !isNode(node, WhitespaceNode) && !isAsciiWhitespaceNode(node)
          )

          if (hasNonWhitespaceAfter) {
            const previousNode = children[lastProcessedIndex]

            if (!isLineBreakingElement(previousNode)) {
              result.push({
                unit: { content: ' ', type: 'text', isAtomic: true, breaksFlow: false },
                node: child
              })
            }
          }
        }

        continue
      }

      if (isNode(child, HTMLTextNode)) {
        this.processTextNode(result, children, child, i, lastProcessedIndex)

        lastProcessedIndex = i
      } else if (isNode(child, HTMLElementNode)) {
        const tagName = getTagName(child)

        if (isInlineElement(tagName)) {
          const merged = this.processInlineElement(result, children, child, i, lastProcessedIndex)

          if (merged) {
            lastProcessedIndex = i

            continue
          }
        } else {
          result.push({
            unit: { content: '', type: 'block', isAtomic: false, breaksFlow: true },
            node: child
          })
        }

        lastProcessedIndex = i
      } else if (isOwnLineERBTag(child)) {
        result.push({
          unit: { content: '', type: 'block', isAtomic: false, breaksFlow: true },
          node: child
        })

        lastProcessedIndex = i
      } else if (isERBTagNode(child)) {
        const merged = this.processERBContentNode(result, children, child, i, lastProcessedIndex)

        if (merged) {
          lastProcessedIndex = i

          continue
        }

        lastProcessedIndex = i
      } else if (isGluedControlFlowNode(children, i)) {
        const merged = this.processGluedControlFlowNode(result, children, child, i, lastProcessedIndex)

        if (merged) {
          lastProcessedIndex = i

          continue
        }

        lastProcessedIndex = i
      } else {
        result.push({
          unit: { content: '', type: 'block', isAtomic: false, breaksFlow: true },
          node: child
        })

        lastProcessedIndex = i
      }
    }

    return result
  }

  private processTextNode(result: ContentUnitWithNode[], children: Node[], child: HTMLTextNode, index: number, lastProcessedIndex: number): void {
    const isAtomic = child.content === ' '

    if (!isAtomic && lastProcessedIndex >= 0 && result.length > 0) {
      const hasWhitespace = hasWhitespaceBeforeNodeHelper(children, lastProcessedIndex, index, child)
      const lastUnit = result[result.length - 1]
      const lastIsAtomic = lastUnit.unit.isAtomic && (lastUnit.unit.type === 'erb' || lastUnit.unit.type === 'inline')

      if (lastIsAtomic && !hasWhitespace && tryMergeTextAfterAtomicHelper(result, child)) {
        return
      }
    }

    result.push({
      unit: { content: child.content, type: 'text', isAtomic, breaksFlow: false },
      node: child
    })
  }

  private processInlineElement(result: ContentUnitWithNode[], children: Node[], child: HTMLElementNode, index: number, lastProcessedIndex: number): boolean {
    const inlineContent = this.delegate.tryRenderInlineElement(child)

    if (inlineContent === null) {
      return this.processEmptyInlineElement(result, children, child, index, lastProcessedIndex)
    }

    const hasWhitespace = lastProcessedIndex < 0 ||
      hasWhitespaceBetween(children, lastProcessedIndex, index) ||
      lastUnitEndsWithWhitespaceHelper(result)

    if (isLineBreakingElement(child)) {
      if (hasWhitespace) {
        result.push({
          unit: { content: '', type: 'block', isAtomic: false, breaksFlow: true },
          node: child
        })

        return false
      }

      const fused =
        tryMergeAtomicAfterTextHelper(result, children, lastProcessedIndex, inlineContent, 'inline', child) ||
        tryFuseAdjacentAtomicHelper(result, inlineContent, child)

      if (!fused) {
        result.push({
          unit: { content: inlineContent, type: 'inline', isAtomic: true, breaksFlow: false },
          node: child
        })
      }

      result.push({
        unit: { content: '', type: 'text', isAtomic: false, breaksFlow: true },
        node: null
      })

      return true
    }

    if (!hasWhitespace) {
      if (tryMergeAtomicAfterTextHelper(result, children, lastProcessedIndex, inlineContent, 'inline', child)) {
        return true
      }

      if (tryFuseAdjacentAtomicHelper(result, inlineContent, child)) {
        return true
      }
    }

    result.push({
      unit: { content: inlineContent, type: 'inline', isAtomic: true, breaksFlow: false },
      node: child
    })

    return false
  }

  /**
   * An inline element without inline content is laid out on its own line, which is only safe on a side where the source has whitespace.
   * On a side where it touches its neighbour it becomes part of the neighbour's word, and the line break stays on the other side.
   */
  private processEmptyInlineElement(result: ContentUnitWithNode[], children: Node[], child: HTMLElementNode, index: number, lastProcessedIndex: number): boolean {
    const isGluedBefore = isGluedToPreviousSibling(children, index)
    const isGluedAfter = isGluedToNextSibling(children, index)
    const content = isGluedBefore || isGluedAfter ? this.delegate.tryRenderGluedInlineElement(child) : null

    if (content === null) {
      result.push({
        unit: { content: '', type: 'block', isAtomic: false, breaksFlow: true },
        node: child
      })

      return false
    }

    if (!isGluedBefore) this.pushFlowBreak(result)

    const isMerged = isGluedBefore && (
      tryMergeAtomicAfterTextHelper(result, children, lastProcessedIndex, content, 'inline', child) ||
      tryFuseAdjacentAtomicHelper(result, content, child)
    )

    if (!isMerged) {
      result.push({
        unit: { content, type: 'inline', isAtomic: true, breaksFlow: false },
        node: child
      })
    }

    if (!isGluedAfter) this.pushFlowBreak(result)

    return isMerged
  }

  private pushFlowBreak(result: ContentUnitWithNode[]): void {
    result.push({
      unit: { content: '', type: 'text', isAtomic: false, breaksFlow: true },
      node: null
    })
  }

  /**
   * A control-flow node glued to its neighbours cannot be broken onto its own
   * lines without injecting whitespace, so it becomes one atomic token that
   * the wrapper is unable to split.
   *
   * If it can't be flattened onto a single line we fall back to the normal
   * block layout, the break is still wrong, but it is the pre-existing
   * behaviour rather than a mangled inline render.
   */
  private processGluedControlFlowNode(result: ContentUnitWithNode[], children: Node[], child: Node, index: number, lastProcessedIndex: number): boolean {
    const inlineContent = this.delegate.tryRenderControlFlowInline(child)

    if (inlineContent === null) {
      result.push({
        unit: { content: '', type: 'block', isAtomic: false, breaksFlow: true },
        node: child
      })

      return false
    }

    if (lastProcessedIndex >= 0) {
      const hasWhitespace = hasWhitespaceBetween(children, lastProcessedIndex, index) || lastUnitEndsWithWhitespaceHelper(result)

      if (!hasWhitespace) {
        if (tryMergeAtomicAfterTextHelper(result, children, lastProcessedIndex, inlineContent, 'erb', child)) {
          return true
        }

        if (tryFuseAdjacentAtomicHelper(result, inlineContent, child)) {
          return true
        }
      }
    }

    result.push({
      unit: { content: inlineContent, type: 'erb', isAtomic: true, breaksFlow: false },
      node: child
    })

    return false
  }

  private processERBContentNode(result: ContentUnitWithNode[], children: Node[], child: ERBContentNode | ERBCommentNode, index: number, lastProcessedIndex: number): boolean {
    const erbContent = this.delegate.renderERBAsString(child)

    if (lastProcessedIndex >= 0) {
      const hasWhitespace = hasWhitespaceBetween(children, lastProcessedIndex, index) || lastUnitEndsWithWhitespaceHelper(result)

      if (!hasWhitespace) {
        if (tryMergeAtomicAfterTextHelper(result, children, lastProcessedIndex, erbContent, 'erb', child)) {
          return true
        }

        if (tryFuseAdjacentAtomicHelper(result, erbContent, child)) {
          return true
        }
      }

      if (hasWhitespace && result.length > 0) {
        const lastUnit = result[result.length - 1]
        const lastIsAtomic = lastUnit.unit.isAtomic && (lastUnit.unit.type === 'inline' || lastUnit.unit.type === 'erb')

        if (lastIsAtomic && !lastUnitEndsWithWhitespaceHelper(result)) {
          result.push({
            unit: { content: ' ', type: 'text', isAtomic: true, breaksFlow: false },
            node: null
          })
        }
      }
    }

    result.push({
      unit: { content: erbContent, type: 'erb', isAtomic: true, breaksFlow: false },
      node: child
    })

    if ((isERBCommentNode(child) || isInlineRubyCommentNode(child))) {
      for (let j = index + 1; j < children.length; j++) {
        const nextChild = children[j]
        if (isNode(nextChild, WhitespaceNode)) continue
        if (isAsciiWhitespaceNode(nextChild)) continue

        const hasNewlineBefore = isNode(nextChild, HTMLTextNode) && /\n/.test(nextChild.content.split(/[^ \t\n\r]/)[0] || '')
        if (nextChild.location.start.line > child.location.end.line || hasNewlineBefore) {
          result.push({
            unit: { content: '', type: 'text', isAtomic: false, breaksFlow: true },
            node: null
          })
        }

        break
      }
    }

    return false
  }
}
