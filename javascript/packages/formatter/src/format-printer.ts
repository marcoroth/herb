import { Printer, IdentityPrinter } from "@herb-tools/printer"
import { TextFlowEngine } from "./text-flow-engine.js"
import { AttributeRenderer } from "./attribute-renderer.js"
import { reindentERBContentLines } from "./ruby-literal-lines.js"
import { SpacingAnalyzer } from "./spacing-analyzer.js"
import { HerbDisableCollector } from "./herb-disable-collector.js"
import { HerbDisablePositions, type CapturedPosition } from "./herb-disable-positions.js"
import { getPreservedBodyTags, hasMultilinePreservedBody, matchPreservedBodies, preservedBodySource } from "./format-ignore.js"

import { isTextFlowNode, hasFlowContentBefore, hasFlowContentAfter, isControlFlowGluedToOutput } from "./text-flow-helpers.js"
import { extractHTMLCommentContent, formatHTMLCommentInner, formatERBCommentLines } from "./comment-helpers.js"

import type { ERBNode, HerbBackend } from "@herb-tools/core"
import type { FormatOptions } from "./options.js"
import type { TextFlowDelegate } from "./text-flow-engine.js"
import type { CollectedHerbDisable } from "./herb-disable-collector.js"
import type { AttributeRendererDelegate } from "./attribute-renderer.js"
import type { ElementFormattingAnalysis } from "./format-helpers.js"

interface ChildVisitResult {
  newIndex: number
  lastMeaningfulNode: Node | null
  hasHandledSpacing: boolean
}

import {
  getTagName,
  getCombinedAttributeName,
  isNode,
  isToken,
  isParseResult,
  isNoneOf,
  isERBNode,
  isERBControlFlowNode,
  isERBCommentNode,
  isInlineRubyCommentNode,
  isHTMLOpenTagNode,
  filterNodes,
  getHelper,
  continuesIntoNextNode,
  continuesFromPreviousNode,
  stringIndexFromByteOffset,
} from "@herb-tools/core"

import {
  adjacentTextSeparator,
  areAllNestedElementsInline,
  filterSignificantChildren,
  followsTextWithTrailingWhitespace,
  hasComplexERBControlFlow,
  hasMixedTextAndInlineContent,
  hasMultilineTextContent,
  isContentPreserving,
  endsWithWhitespace,
  endsWithHeredocTerminator,
  ERB_BLOCK_COMMENT_DELIMITER,
  startsWithRubyCommentLine,
  isFrontmatter,
  isInlineElement,
  isAsciiWhitespaceNode,
  isOwnLineERBTag,
  isERBBlockCommentDelimiter,
  NON_SQUIGGLY_HEREDOC,
  LEADING_ASCII_WHITESPACE,
  trimAsciiWhitespace,
  trimTrailingAsciiWhitespace,
  LEADING_LINE_BREAK,
  LEADING_NEWLINE,
  WHITESPACE_ONLY,
  setEdgeWhitespace,
  startsWithWhitespace,
  isNonWhitespaceNode,
  shouldAppendToLastLine,
  isMultilineERBComment,
  shouldPreserveUserSpacing,
  countBlankLines,
  countTrailingBlankLines,
  normalizeBlankLineCount,
} from "./format-helpers.js"

import {
  ASCII_WHITESPACE,
  CONTENT_PRESERVING_ELEMENTS,
  SPACEABLE_CONTAINERS,
} from "./format-helpers.js"

import {
  ParseResult,
  Node,
  DocumentNode,
  HTMLOpenTagNode,
  HTMLConditionalOpenTagNode,
  HTMLCloseTagNode,
  HTMLElementNode,
  HTMLConditionalElementNode,
  HTMLAttributeNode,
  HTMLAttributeValueNode,
  HTMLAttributeNameNode,
  HTMLTextNode,
  HTMLCommentNode,
  HTMLDoctypeNode,
  WhitespaceNode,
  ERBCommentNode,
  ERBContentNode,
  ERBBlockNode,
  ERBIterationBlockNode,
  ERBEndNode,
  ERBElseNode,
  ERBIfNode,
  ERBWhenNode,
  ERBCaseNode,
  ERBCaseMatchNode,
  ERBWhileNode,
  ERBUntilNode,
  ERBForNode,
  ERBRescueNode,
  ERBEnsureNode,
  ERBBeginNode,
  ERBUnlessNode,
  ERBYieldNode,
  ERBInNode,
  ERBRenderNode,
  RubyRenderKeywordsNode,
  RubyParameterNode,
  RubyRenderLocalNode,
  ERBOpenTagNode,
  HTMLVirtualCloseTagNode,
  XMLDeclarationNode,
  XMLProcessingInstructionNode,
  CDATANode,
  Token
} from "@herb-tools/core"

/**
 * The subset of `ERBNode` that carries the given property.
 */
type ERBNodeWith<Property extends string> = Extract<ERBNode, Record<Property, unknown>>

/**
 * Narrows a node to the ERB nodes carrying the given property, so that node types
 * added to `ERBNode` are picked up without maintaining a list of classes here.
 */
function hasERBProperty<Property extends string>(node: Node, property: Property): node is ERBNodeWith<Property> {
  return isERBNode(node) && property in node
}

/**
 * Gets the children of an open tag, narrowing from the union type.
 * Returns empty array for conditional open tags.
 */
function getOpenTagChildren(element: HTMLElementNode): Node[] {
  return isHTMLOpenTagNode(element.open_tag) ? element.open_tag.children : []
}

/**
 * Gets the tag_closing token of an open tag, narrowing from the union type.
 * Returns null for conditional open tags.
 */
function getOpenTagClosing(element: HTMLElementNode): Token | null {
  return isHTMLOpenTagNode(element.open_tag) ? element.open_tag.tag_closing : null
}

/**
 * Checks if an element is an Action View helper call without a block, whose body comes from the call's arguments.
 */
function hasHelperCallBody(element: HTMLElementNode): boolean {
  return isNode(element.open_tag, ERBOpenTagNode) && !isNode(element.close_tag, ERBEndNode)
}

const MARKER_CANDIDATE_RANGES = [[0xFDD0, 0xFDEF], [0xE000, 0xF8FF]]

function characterNotIn(source: string): string | null {
  const preferred = String.fromCharCode(MARKER_CANDIDATE_RANGES[0][0])

  if (!source.includes(preferred)) return preferred

  const used = new Set<number>()

  for (let index = 0; index < source.length; index++) used.add(source.charCodeAt(index))

  for (const [first, last] of MARKER_CANDIDATE_RANGES) {
    for (let code = first; code <= last; code++) {
      if (!used.has(code)) return String.fromCharCode(code)
    }
  }

  return null
}

interface PreservedBody {
  element: HTMLElementNode
  source: string
  placeholder: string
}

/**
 * Printer traverses the Herb AST using the Visitor pattern
 * and emits a formatted string with proper indentation, line breaks, and attribute wrapping.
 */
export class FormatPrinter extends Printer implements TextFlowDelegate, AttributeRendererDelegate {
  /**
   * @deprecated integrate indentWidth into this.options and update FormatOptions to extend from @herb-tools/printer options
   */
  private indentWidth: number

  /**
   * @deprecated integrate maxLineLength into this.options and update FormatOptions to extend from @herb-tools/printer options
   */
  maxLineLength: number

  public source: string

  /**
   * @deprecated refactor to use @herb-tools/printer infrastructre (or rework printer use push and this.lines)
   */
  private lines: string[] = []
  private indentLevel: number = 0
  private inlineMode: boolean = false
  private capturingNodes: boolean = false
  private captureDepth: number = 0
  private preserveInlineWhitespace: boolean = false
  private inContentPreservingContext: boolean = false
  private inConditionalOpenTagContext: boolean = false
  private elementStack: HTMLElementNode[] = []
  private embeddedNewlineBoundaries: Array<{ hasEmbeddedNewline: boolean }> = []
  private preservedBodies: PreservedBody[] = []
  private preservedBodiesByElement = new Map<HTMLElementNode, PreservedBody>()
  private preservedBodyMarker: string | null | undefined
  private preservedBodyMarkerMissing = false
  private rewrittenSource = ""
  private originalPreservedBodies?: Map<HTMLElementNode, string>
  private preservedBodySources = new Map<HTMLElementNode, string>()
  private elementFormattingAnalysis = new Map<HTMLElementNode, ElementFormattingAnalysis>()
  private nodeIsMultiline = new Map<Node, boolean>()
  private inlineFlowContext = new Map<Node, { before: boolean, after: boolean }>()
  private stringLineCount: number = 0
  private textFlow: TextFlowEngine
  private attributeRenderer: AttributeRenderer
  private spacingAnalyzer: SpacingAnalyzer
  private collectedHerbDisable: CollectedHerbDisable[] = []
  private herbDisablePositions = new HerbDisablePositions()
  private sourceLines: string[] | null = null
  private herb?: HerbBackend
  private erbBlockTagNameCache = new Map<Node, string | null>()

  /**
   * @param preservedBodies - The bodies of the elements with a `herb:formatter ignore:content` directive, read from
   * `source` before pre-rewriters changed the tree.
   */
  constructor(source: string, options: Required<FormatOptions>, herb?: HerbBackend, preservedBodies?: Map<HTMLElementNode, string>) {
    super()

    this.herb = herb
    this.source = source
    this.originalPreservedBodies = preservedBodies
    this.indentWidth = options.indentWidth
    this.maxLineLength = options.maxLineLength
    this.textFlow = new TextFlowEngine(this)
    this.attributeRenderer = new AttributeRenderer(this, this.maxLineLength, this.indentWidth)
    this.spacingAnalyzer = new SpacingAnalyzer(this.nodeIsMultiline)
  }

  /**
   * Whether the last `print` returned the source unchanged because the preserved bodies could not be restored.
   */
  returnedSource = false

  print(input: Node | ParseResult | Token): string {
    if (isToken(input)) return input.value

    const node: Node = isParseResult(input) ? input.value : input

    this.returnedSource = false
    this.rewrittenSource = this.originalPreservedBodies ? IdentityPrinter.print(node) : ""

    const collector = new HerbDisableCollector()
    collector.visit(node)
    this.collectedHerbDisable = collector.collected
    this.herbDisablePositions = new HerbDisablePositions(collector.collected)

    this.lines = []
    this.indentLevel = 0
    this.stringLineCount = 0
    this.preservedBodies = []
    this.preservedBodiesByElement.clear()
    this.preservedBodyMarker = undefined
    this.preservedBodyMarkerMissing = false
    this.nodeIsMultiline.clear()
    this.inlineFlowContext.clear()
    this.erbBlockTagNameCache.clear()
    this.spacingAnalyzer.clear()

    this.preservedBodySources = new Map()

    if (this.originalPreservedBodies) {
      const matched = matchPreservedBodies(node, this.originalPreservedBodies)

      if (!matched) return this.returnSource()

      this.preservedBodySources = matched
    }

    this.collectInlineFlowContext(node, false, false)

    this.visit(node)

    if (this.preservedBodyMarkerMissing) return this.returnSource()

    this.spliceHerbDisableComments()

    return this.restorePreservedBodies(this.lines.join("\n"))
  }

  private returnSource(): string {
    this.returnedSource = true

    return this.source
  }

  private inlineFlowChildren(node: Node): Node[] | null {
    if (isNode(node, DocumentNode)) return node.children
    if (isNode(node, HTMLElementNode)) return node.body
    if (hasERBProperty(node, "statements")) return node.statements
    if (Array.isArray((node as any).body)) return (node as any).body

    return null
  }

  /**
   * Alternative branches (`else`, `elsif`, `when`, `rescue`, ...) hold their own inline flow,
   * but are not part of the parent's `statements` list.
   */
  private inlineFlowBranches(node: Node): Node[] {
    const branches: Node[] = []

    if (hasERBProperty(node, "subsequent") && node.subsequent) branches.push(node.subsequent)
    if (hasERBProperty(node, "conditions")) branches.push(...node.conditions)
    if (hasERBProperty(node, "rescue_clause") && node.rescue_clause) branches.push(node.rescue_clause)
    if (hasERBProperty(node, "ensure_clause") && node.ensure_clause) branches.push(node.ensure_clause)
    if (hasERBProperty(node, "else_clause") && node.else_clause) branches.push(node.else_clause)

    return branches
  }

  private collectInlineFlowContext(node: Node, inheritedBefore: boolean, inheritedAfter: boolean): void {
    const list = this.inlineFlowChildren(node)

    if (!list) {
      for (const child of node.compactChildNodes()) {
        this.collectInlineFlowContext(child, false, false)
      }

      return
    }

    for (const branch of this.inlineFlowBranches(node)) {
      this.collectInlineFlowContext(branch, inheritedBefore, inheritedAfter)
    }

    const firstIndex = list.findIndex(child => !isAsciiWhitespaceNode(child))
    const lastIndex = list.reduce((found, child, index) => isAsciiWhitespaceNode(child) ? found : index, -1)

    list.forEach((child, index) => {
      const before = hasFlowContentBefore(list, index) || (firstIndex >= 0 && index <= firstIndex && inheritedBefore)
      const after = hasFlowContentAfter(list, index) || (lastIndex >= 0 && index >= lastIndex && inheritedAfter)

      this.inlineFlowContext.set(child, { before, after })

      const staysInline =
        (isNode(child, HTMLElementNode) && isInlineElement(getTagName(child))) ||
        isERBControlFlowNode(child) ||
        hasERBProperty(child, "statements")

      this.collectInlineFlowContext(child, staysInline && before, staysInline && after)
    })
  }

  private edgeWhitespaceIsRendered(node: Node | null): { before: boolean, after: boolean } {
    if (!node) return { before: false, after: false }

    return this.inlineFlowContext.get(node) ?? { before: false, after: false }
  }

  private spliceHerbDisableComments(): void {
    const isDocumentRoot = (entry: CollectedHerbDisable) => !entry.anchor && isNode(entry.parentNode, DocumentNode)
    const documentRootComments = this.collectedHerbDisable.filter(isDocumentRoot).map(entry => entry.commentText)
    const anchored = this.lines.length > 0 ? this.collectedHerbDisable.filter(entry => !isDocumentRoot(entry) && !this.isERBOpeningTagHerbDisable(entry)) : []
    const sentinelled = anchored.filter(entry => entry.shouldStayOnOpeningTag && this.hasOpeningTagSentinel(entry))
    const lastLine = this.lines.length - 1

    const placements = anchored.filter(entry => !sentinelled.includes(entry)).map(entry => {
      const { line, column } = this.herbDisablePositions.positionFor(entry) ?? { line: lastLine, column: this.lines[lastLine].length }
      const lineBreak = this.lines[line].indexOf("\n", column)
      const lineEnd = lineBreak >= 0 ? lineBreak : this.lines[line].length

      return { entry, line, insertAt: entry.shouldStayOnOpeningTag ? column : lineEnd }
    })

    // Splice back to front so each insertion leaves the positions still to come intact. Comments
    // sharing a spot go in last-to-first, which leaves them in source order.
    placements.sort((a, b) =>
      b.line - a.line ||
      b.insertAt - a.insertAt ||
      b.entry.node.location.start.line - a.entry.node.location.start.line ||
      b.entry.node.location.start.column - a.entry.node.location.start.column
    )

    for (const { entry, line, insertAt } of placements) {
      const before = trimTrailingAsciiWhitespace(this.lines[line].slice(0, insertAt))
      const separator = before.endsWith(" ") ? "" : " "

      this.lines[line] = before + separator + entry.commentText + this.lines[line].slice(insertAt)
    }

    sentinelled.forEach(entry => this.replaceOpeningTagSentinel(entry))

    if (documentRootComments.length > 0) {
      this.lines.unshift(...documentRootComments, "")
    }

    this.removeOpeningTagSentinels()
  }

  /**
   * An element rendered inline as a string never visits its opening tag, so no output position is recorded for it.
   * Its rendered opening tag is followed by a sentinel that marks where a `herb:disable` comment held back from its
   * body goes.
   */
  private openingTagSentinel(openTag: Node | null): string {
    const marker = this.marker()

    if (!marker) return ""

    return this.collectedHerbDisable
      .filter(entry => entry.shouldStayOnOpeningTag && entry.anchor === openTag)
      .sort((a, b) =>
        a.node.location.start.line - b.node.location.start.line ||
        a.node.location.start.column - b.node.location.start.column
      )
      .map(entry => this.sentinelFor(entry))
      .join("")
  }

  private sentinelFor(entry: CollectedHerbDisable): string | null {
    const marker = this.marker()

    if (!marker) return null

    return `${marker}h${this.collectedHerbDisable.indexOf(entry)}${marker}`
  }

  private hasOpeningTagSentinel(entry: CollectedHerbDisable): boolean {
    const sentinel = this.sentinelFor(entry)

    return sentinel !== null && this.lines.some(line => line.includes(sentinel))
  }

  private replaceOpeningTagSentinel(entry: CollectedHerbDisable): void {
    const sentinel = this.sentinelFor(entry)

    if (!sentinel) return

    const index = this.lines.findIndex(line => line.includes(sentinel))

    if (index === -1) return

    this.lines[index] = this.lines[index].replace(sentinel, () => entry.commentText)
  }

  private removeOpeningTagSentinels(): void {
    const marker = this.marker()

    if (!marker) return

    const sentinels = new RegExp(`${marker}h\\d+${marker}`, "g")

    this.lines = this.lines.map(line => line.replace(sentinels, ""))
  }

  private isERBOpeningTagHerbDisable(entry: CollectedHerbDisable): boolean {
    return !entry.anchor && isERBNode(entry.parentNode) &&
      entry.parentNode.tag_closing?.location.end.line === entry.node.location.start.line
  }

  visit(node: Node | null | undefined): void {
    super.visit(node)

    if (node) this.markOutputEnd(node)
  }

  markOutputEnd(target: Node | Token): void {
    this.herbDisablePositions.mark(target, this.lines)
  }

  collectMarks<T>(callback: () => T): { result: T, targets: (Node | Token)[] } {
    return this.herbDisablePositions.collect(callback)
  }

  deferMarks(targets: (Node | Token)[]): void {
    this.herbDisablePositions.defer(targets)
  }

  /**
   * Get the current element (top of stack)
   */
  private get currentElement(): HTMLElementNode | null {
    return this.elementStack.length > 0 ? this.elementStack[this.elementStack.length - 1] : null
  }

  /**
   * Get the current tag name from the current element context
   */
  private get currentTagName(): string {
    return this.currentElement?.tag_name?.value ?? ""
  }

  /**
   * Append text to the last line instead of creating a new line
   */
  private pushToLastLine(text: string): void {
    if (this.lines.length > 0) {
      this.lines[this.lines.length - 1] += text
    } else {
      this.lines.push(text)
    }

    this.herbDisablePositions.resolvePending(this.lines)
  }

  /**
   * Capture output from a callback into a separate lines array
   * Useful for testing what output would be generated without affecting the main output
   */
  private capture(callback: () => void): string[] {
    return this.captureWithPositions(callback).lines
  }

  /**
   * Capture output like `capture()`, and also return where each herb:disable anchor ended within the captured
   * lines, for a caller that writes those lines one by one.
   */
  private captureWithPositions(callback: () => void): { lines: string[], positions: CapturedPosition[] } {
    const previousLines = this.lines
    const previousInlineMode = this.inlineMode
    const previousStringLineCount = this.stringLineCount
    let lines: string[] = []
    let positions: CapturedPosition[] = []

    this.lines = []
    this.stringLineCount = 0
    this.herbDisablePositions.enterCapture()
    this.captureDepth++

    try {
      callback()
      lines = this.lines
    } finally {
      positions = this.herbDisablePositions.exitCapture()
      this.lines = previousLines
      this.inlineMode = previousInlineMode
      this.stringLineCount = previousStringLineCount
      this.captureDepth--
    }

    return { lines, positions }
  }

  /**
   * Track a boundary node's multiline status without counting embedded newlines as output entries.
   */
  private trackBoundary(node: Node, callback: () => void, hasEmbeddedNewline = false): void {
    const startLineCount = this.stringLineCount
    const boundary = { hasEmbeddedNewline }

    if (!this.capturingNodes && hasERBProperty(node, "end_node") && node.tag_closing?.value === "-%>" &&
        node.location.start.line === node.location.end.line) {
      // Expanding a trimmed inline block adds rendered whitespace inside its body.
      this.push((this.inlineMode ? "" : this.indent) + IdentityPrinter.print(node))
    } else {
      this.embeddedNewlineBoundaries.push(boundary)

      try {
        callback()
      } finally {
        this.embeddedNewlineBoundaries.pop()
      }
    }

    const endLineCount = this.stringLineCount

    this.nodeIsMultiline.set(node, boundary.hasEmbeddedNewline || (endLineCount - startLineCount) > 1)
  }

  private markEmbeddedNewline(): void {
    for (const boundary of this.embeddedNewlineBoundaries) {
      boundary.hasEmbeddedNewline = true
    }
  }

  /**
   * Capture all nodes that would be visited during a callback
   * Returns a flat list of all nodes without generating any output
   */
  private captureNodes(callback: () => void): Node[] {
    const capturedNodes: Node[] = []
    const previousLines = this.lines
    const previousInlineMode = this.inlineMode
    const previousCapturingNodes = this.capturingNodes

    const originalPush = this.push.bind(this)
    const originalPushToLastLine = this.pushToLastLine.bind(this)
    const originalVisit = this.visit.bind(this)
    const originalMarkOutputEnd = this.markOutputEnd.bind(this)

    this.lines = []
    this.capturingNodes = true
    this.push = () => {}
    this.pushToLastLine = () => {}
    this.markOutputEnd = () => {}

    this.visit = (node: Node) => {
      capturedNodes.push(node)
      originalVisit(node)
    }

    try {
      callback()

      return capturedNodes
    } finally {
      this.lines = previousLines
      this.inlineMode = previousInlineMode
      this.capturingNodes = previousCapturingNodes
      this.push = originalPush
      this.pushToLastLine = originalPushToLastLine
      this.markOutputEnd = originalMarkOutputEnd
      this.visit = originalVisit
    }
  }

  /**
   * @deprecated refactor to use @herb-tools/printer infrastructre (or rework printer use push and this.lines)
   */
  push(line: string) {
    this.lines.push(line)
    this.stringLineCount++
    this.herbDisablePositions.resolvePending(this.lines)
  }

  /**
   * @deprecated refactor to use @herb-tools/printer infrastructre (or rework printer use push and this.lines)
   */
  pushWithIndent(line: string) {
    const indent = WHITESPACE_ONLY.test(line) ? "" : this.indent

    this.push(indent + line)
  }

  private withIndent<T>(callback: () => T): T {
    this.indentLevel++
    const result = callback()
    this.indentLevel--

    return result
  }

  private withInlineMode<T>(callback: () => T): T {
    const was = this.inlineMode
    this.inlineMode = true
    const result = callback()
    this.inlineMode = was

    return result
  }

  private withPreservedInlineWhitespace<T>(callback: () => T): T {
    const was = this.preserveInlineWhitespace
    this.preserveInlineWhitespace = true
    const result = callback()
    this.preserveInlineWhitespace = was

    return result
  }

  private withContentPreserving<T>(callback: () => T): T {
    const was = this.inContentPreservingContext
    this.inContentPreservingContext = true
    const result = callback()
    this.inContentPreservingContext = was

    return result
  }

  get indent(): string {
    return " ".repeat(this.indentLevel * this.indentWidth)
  }

  /**
   * Format ERB content with proper spacing around the inner content.
   * Returns a single space if content is empty, so that an empty tag stays `<% %>`
   * rather than collapsing into the `<%%` literal escape sequence. Otherwise adds a
   * leading space and a trailing space, or a newline when the content ends on a heredoc
   * terminator or a Ruby comment, which needs the closing delimiter on a new line.
   *
   * Content written below the opening tag that starts or ends with a comment line keeps
   * both delimiters on their own lines.
   */
  private formatERBContent(content: string): string {
    const trimmedContent = content.trim();

    if (!trimmedContent) return " "

    const endsWithComment = this.endsWithRubyComment(trimmedContent)

    if (startsWithRubyCommentLine(content) || (endsWithComment && this.isExpandedWithCommentLastLine(content))) {
      return this.expandERBContent(content)
    }

    const suffix = endsWithHeredocTerminator(trimmedContent) || endsWithComment ? `\n${this.inlineMode ? "" : this.indent}` : " "

    return ` ${trimmedContent}${suffix}`
  }

  private endsWithRubyComment(trimmedContent: string): boolean {
    if (!trimmedContent.includes("#") || !this.herb) return false

    return this.herb.parseRuby(trimmedContent).comments.some(comment => {
      const { startOffset, length } = comment.location

      return comment.type === 0 && stringIndexFromByteOffset(trimmedContent, startOffset + length) === trimmedContent.length
    })
  }

  private isExpandedWithCommentLastLine(content: string): boolean {
    return LEADING_LINE_BREAK.test(content) && /\n[ \t]*#[^\n]*$/.test(content.trim())
  }

  /**
   * Put ERB content on its own lines, indented one level below the tag.
   *
   * `=begin` / `=end` have to stay in column 0, so content carrying them keeps its
   * indentation. So does all content when there is no Ruby parser to find the literals.
   */
  private expandERBContent(content: string): string {
    if (!this.herb || ERB_BLOCK_COMMENT_DELIMITER.test(content)) {
      return `\n${content.replace(/^([ \t]*\r?\n)+/, "").trimEnd()}\n${this.indent}`
    }

    const lines = reindentERBContentLines(content, this.indent + " ".repeat(this.indentWidth), this.herb)

    return `\n${lines.join("\n")}\n${this.indent}`
  }

  /**
   * Check if an ERB tag inside this node changes meaning when its lines are joined, since a
   * Ruby comment would swallow the code after it and a heredoc would lose its terminator.
   */
  dependsOnLineBreaks(node: Node): boolean {
    if (isERBNode(node)) {
      const content = node.content?.value ?? ""

      if (endsWithHeredocTerminator(content)) return true
      if (content.includes("\n") && content.includes("#") && this.herb?.parseRuby(content).comments.length) return true
    }

    return node.compactChildNodes().some(child => this.dependsOnLineBreaks(child))
  }

  /**
   * Count total attributes including those inside ERB conditionals
   */
  private getTotalAttributeCount(attributes: HTMLAttributeNode[], inlineNodes: Node[] = []): number {
    let totalAttributeCount = attributes.length

    inlineNodes.forEach(node => {
      if (isERBControlFlowNode(node)) {
        const capturedNodes = this.captureNodes(() => this.visit(node))
        const attributeNodes = filterNodes(capturedNodes, HTMLAttributeNode)

        totalAttributeCount += attributeNodes.length
      }
    })

    return totalAttributeCount
  }

  /**
   * Extract inline nodes (non-attribute, non-whitespace) from a list of nodes
   */
  private extractInlineNodes(nodes: Node[]): Node[] {
    return nodes.filter(child => isNoneOf(child, HTMLAttributeNode, WhitespaceNode))
  }

  /**
   * Render multiline attributes for a tag
   */
  private renderMultilineAttributes(node: HTMLOpenTagNode, isSelfClosing: boolean = false) {
    const tagName = getTagName(node)

    this.pushWithIndent(`<${tagName}`)
    if (node.tag_name) this.markOutputEnd(node.tag_name)

    this.withIndent(() => {
      this.attributeRenderer.indentLevel = this.indentLevel
      node.children.forEach(child => {
        if (isNode(child, HTMLAttributeNode)) {
          this.pushWithIndent(this.attributeRenderer.renderAttribute(child, tagName))
          this.markOutputEnd(child)
        } else if (!isNode(child, WhitespaceNode)) {
          this.visit(child)
        }
      })
    })

    if (isSelfClosing) {
      this.pushWithIndent("/>")
    } else {
      this.pushWithIndent(">")
    }
  }

  /**
   * Reconstruct the text representation of an ERB node
   * @param withFormatting - if true, format the content; if false, preserve original
   */
  reconstructERBNode(node: ERBNode, withFormatting: boolean = true): string {
    const open = node.tag_opening?.value ?? (continuesFromPreviousNode(node) ? "<%" : "")
    const close = node.tag_closing?.value ?? (continuesIntoNextNode(node) ? "%>" : "")
    const content = node.content?.value ?? ""
    const inner = withFormatting ? this.formatERBContent(content) : content

    return open + inner + close
  }

  /**
   * Print an ERB tag (<% %> or <%= %>) with single spaces around inner content.
   */
  printERBNode(node: ERBNode) {
    const indent = this.inlineMode ? "" : this.indent
    const erbText = this.reconstructERBNode(node, true)
    const comments = this.collectedHerbDisable
      .filter(entry => entry.parentNode === node && this.isERBOpeningTagHerbDisable(entry))
      .map(entry => ` ${entry.commentText}`)
      .join("")

    this.push(indent + erbText + comments)
  }

  // --- Visitor methods ---

  visitDocumentNode(node: DocumentNode) {
    const children = this.formatFrontmatter(node)
    const hasTextFlow = this.textFlow.isInTextFlowContext(children)

    if (hasTextFlow) {
      this.withInlineMode(() => {
        this.textFlow.visitTextFlowChildren(children)
      })

      return
    }

    this.visitElementChildren(children, null)
    this.removeTrailingBlankLines()
  }

  private removeTrailingBlankLines(): void {
    while (this.lines.length > 0 && this.lines[this.lines.length - 1] === "") {
      this.lines.pop()
      this.stringLineCount--
    }
  }

  visitHTMLElementNode(node: HTMLElementNode) {
    this.elementStack.push(node)
    this.elementFormattingAnalysis.set(node, this.analyzeElementFormatting(node))

    const preserved = this.preservedBody(node)
    const preservedIsMultiline = preserved?.source.includes("\n")

    this.trackBoundary(node, () => {
      if (this.inlineMode && node.is_void && this.indentLevel === 0) {
        const openTag = this.capture(() => this.visit(node.open_tag)).join('')
        this.pushToLastLine(openTag)
        return
      }

      this.visit(node.open_tag)

      if (this.capturingNodes || this.captureDepth > 0) {
        const sentinel = this.openingTagSentinel(node.open_tag)

        if (sentinel) this.pushToLastLine(sentinel)
      }

      if (preserved !== null) {
        this.pushToLastLine(preserved.placeholder)

        if (preservedIsMultiline) {
          this.markEmbeddedNewline()
        }
      } else if (node.body.length > 0 && !hasHelperCallBody(node)) {
        this.visitHTMLElementBody(node.body, node)
      }

      if (isNode(node.close_tag, ERBEndNode) && isContentPreserving(node)) {
        this.pushToLastLine(this.reconstructERBNode(node.close_tag, true))
      } else if (node.close_tag) {
        this.visit(node.close_tag)
      }
    }, preservedIsMultiline)

    this.elementStack.pop()
  }

  visitHTMLConditionalElementNode(node: HTMLConditionalElementNode) {
    this.trackBoundary(node, () => {
      if (node.open_conditional) {
        this.visit(node.open_conditional)
      }

      if (node.body.length > 0) {
        if (node.open_conditional) this.push("")

        this.withIndent(() => {
          for (const child of node.body) {
            if (!isAsciiWhitespaceNode(child)) {
              this.visit(child)
            }
          }
        })

        if (node.close_conditional) this.push("")
      }

      if (node.close_conditional) {
        this.visit(node.close_conditional)
      }
    })
  }

  visitHTMLConditionalOpenTagNode(node: HTMLConditionalOpenTagNode) {
    const wasInConditionalOpenTagContext = this.inConditionalOpenTagContext
    this.inConditionalOpenTagContext = true

    this.trackBoundary(node, () => {
      if (node.conditional) {
        this.visit(node.conditional)
      }
    })

    this.inConditionalOpenTagContext = wasInConditionalOpenTagContext
  }

  visitHTMLElementBody(body: Node[], element: HTMLElementNode) {
    if (isContentPreserving(element) || this.inContentPreservingContext) {
      this.visitContentPreservingBody(element)
      return
    }

    const tagName = getTagName(element)
    const analysis = this.elementFormattingAnalysis.get(element)
    const hasTextFlow = this.textFlow.isInTextFlowContext(body)
    const children = filterSignificantChildren(body)

    if (analysis?.elementContentInline) {
      this.visitInlineElementBody(body, tagName, hasTextFlow, children)
      return
    }

    if (children.length === 0) return

    this.withIndent(() => {
      if (hasTextFlow) {
        this.textFlow.visitTextFlowChildren(body)
      } else {
        this.visitElementChildren(body, element)
      }
    })
  }

  private visitContentPreservingBody(element: HTMLElementNode) {
    this.withContentPreserving(() => {
      element.body.map(child => {
        if (isNode(child, HTMLElementNode)) {
          const formattedElement = this.withInlineMode(() => this.capture(() => this.visit(child)).join(""))
          this.pushToLastLine(formattedElement)
        } else {
          this.pushToLastLine(IdentityPrinter.print(child))
        }
      })
    })
  }

  private visitInlineElementBody(body: Node[], tagName: string, hasTextFlow: boolean, children: Node[]) {
    if (children.length === 0) return

    const nodesToRender = hasTextFlow || isInlineElement(tagName) ? body : children

    const hasOnlyTextContent = nodesToRender.every(child => isNode(child, HTMLTextNode) || isNode(child, WhitespaceNode))
    const shouldPreserveSpaces = hasOnlyTextContent && isInlineElement(tagName)

    const lines = this.withInlineMode(() => {
      return this.capture(() => {
        nodesToRender.forEach((child, index) => {
          if (isNode(child, HTMLTextNode)) {
            const collapsedContent = child.content.replace(ASCII_WHITESPACE, ' ')
            const normalizedContent = followsTextWithTrailingWhitespace(nodesToRender, index)
              ? collapsedContent.replace(LEADING_ASCII_WHITESPACE, "")
              : collapsedContent

            if (hasTextFlow) {
              if (normalizedContent && normalizedContent !== ' ') {
                this.push(normalizedContent)
              } else if (normalizedContent === ' ') {
                this.push(' ')
              }
            } else if (shouldPreserveSpaces && normalizedContent) {
              this.push(normalizedContent)
            } else {
              const trimmedContent = trimAsciiWhitespace(normalizedContent)

              if (trimmedContent) {
                this.push(adjacentTextSeparator(nodesToRender, index) + trimmedContent)
              } else if (normalizedContent === ' ') {
                this.push(' ')
              }
            }
          } else if (isNode(child, WhitespaceNode)) {
            return
          } else {
            this.visit(child)
          }
        })
      })
    })

    const content = lines.join('')

    let inlineContent: string

    if (shouldPreserveSpaces) {
      inlineContent = hasTextFlow ? content.replace(ASCII_WHITESPACE, ' ') : content
    } else {
      const edge = this.edgeWhitespaceIsRendered(this.currentElement)

      inlineContent = setEdgeWhitespace(content, edge.before, edge.after)
    }

    if (inlineContent) {
      this.pushToLastLine(inlineContent)
    }
  }

  /**
   * Visit ERB control-flow statements (the body of an `if`, `while`, `when`, …).
   *
   * These go through the same path as element bodies so that they get the
   * whitespace-preserving machinery, `shouldAppendToLastLine` and text-flow
   * runs, which plain `visitAll` skipped, letting line breaks land on glued
   * content and inject whitespace into the rendered output (#1729).
   *
   * Blank-line insertion stays off: the "rule of three" spacing is a layout
   * choice for sibling *elements*, and applying it inside a control-flow body
   * would start inserting blank lines into ERB that never had them.
   */
  private visitStatements(statements: Node[], openingTag: Node | null = null) {
    this.visitElementChildren(this.appendOpeningLineComment(statements, openingTag), null, { allowBlankLines: false })
  }

  /**
   * Visit element children with intelligent spacing logic
   *
   * Tracks line positions and immediately splices blank lines after rendering each child.
   */
  private visitElementChildren(body: Node[], parentElement: HTMLElementNode | null, options: { allowBlankLines?: boolean } = {}) {
    const { allowBlankLines = true } = options

    let lastMeaningfulNode: Node | null = null
    let hasHandledSpacing = false

    for (let index = 0; index < body.length; index++) {
      const child = body[index]

      if (shouldPreserveUserSpacing(child, body, index)) {
        if (!hasHandledSpacing) {
          const blankLines = isNode(child, HTMLTextNode) ? normalizeBlankLineCount(countBlankLines(child.content)) : 1

          for (let blankLine = 0; blankLine < blankLines; blankLine++) {
            this.push("")
          }
        }

        hasHandledSpacing = true
        continue
      }

      if (!isNonWhitespaceNode(child)) continue

      const textFlowResult = this.visitTextFlowRunInChildren(body, index, lastMeaningfulNode, hasHandledSpacing)

      if (textFlowResult) {
        index = textFlowResult.newIndex
        lastMeaningfulNode = textFlowResult.lastMeaningfulNode
        hasHandledSpacing = textFlowResult.hasHandledSpacing
        continue
      }

      if (shouldAppendToLastLine(child, body, index)) {
        this.appendChildToLastLine(child, body, index)
        lastMeaningfulNode = child
        hasHandledSpacing = false
        continue
      }

      const childStartLine = this.stringLineCount
      this.visit(child)

      if (allowBlankLines && lastMeaningfulNode && !hasHandledSpacing) {
        const shouldAddSpacing = this.spacingAnalyzer.shouldAddSpacingBetweenSiblings(parentElement, body, index)

        if (shouldAddSpacing) {
          this.lines.splice(childStartLine, 0, "")
          this.stringLineCount++

          if (!this.capturingNodes) {
            this.herbDisablePositions.shiftFrom(childStartLine)
          }
        }
      }

      lastMeaningfulNode = child
      hasHandledSpacing = false
    }
  }

  /**
   * Appends a single-line ERB comment written right after an opening tag to the line that tag was printed on, and
   * returns the body that is left to print. A comment on the same line as code applies to that line only, so moving
   * it into the body would change what a `rubocop:disable` or similar directive covers.
   */
  private appendOpeningLineComment(body: Node[], openingTag: Node | null): Node[] {
    if (!isERBNode(openingTag) || !openingTag.tag_closing) return body

    const openingLine = openingTag.tag_closing.location.end.line
    let remainingStart = 0

    for (let index = 0; index < body.length; index++) {
      const child = body[index]

      if (!isNonWhitespaceNode(child)) continue
      if (!isNode(child, ERBCommentNode) || isMultilineERBComment(child)) break
      if (child.location.start.line !== openingLine) break

      this.appendChildToLastLine(child, body, index)
      remainingStart = index + 1
    }

    return remainingStart === 0 ? body : body.slice(remainingStart)
  }

  private visitTextFlowRunInChildren(body: Node[], index: number, lastMeaningfulNode: Node | null, hasHandledSpacing: boolean): ChildVisitResult | null {
    const child = body[index]

    if (!isTextFlowNode(child) && !isControlFlowGluedToOutput(body, index)) return null

    const run = this.textFlow.collectTextFlowRun(body, index)

    if (!run) return null

    if (lastMeaningfulNode && !hasHandledSpacing) {
      const blankLinesBefore = normalizeBlankLineCount(this.spacingAnalyzer.blankLinesBetween(body, index))

      for (let blankLine = 0; blankLine < blankLinesBefore; blankLine++) {
        this.push("")
      }
    }

    this.textFlow.visitTextFlowChildren(run.nodes)

    const lastRunNode = run.nodes[run.nodes.length - 1]
    const blankLinesInTrailing = isNode(lastRunNode, HTMLTextNode) ? countTrailingBlankLines(lastRunNode.content) : 0
    const blankLinesAfter = normalizeBlankLineCount(Math.max(blankLinesInTrailing, this.spacingAnalyzer.blankLinesBetween(body, run.endIndex)))

    for (let blankLine = 0; blankLine < blankLinesAfter; blankLine++) {
      this.push("")
    }

    return {
      newIndex: run.endIndex - 1,
      lastMeaningfulNode: run.nodes[run.nodes.length - 1],
      hasHandledSpacing: blankLinesAfter > 0,
    }
  }

  visitHTMLOpenTagNode(node: HTMLOpenTagNode) {
    const attributes = filterNodes(node.children, HTMLAttributeNode)
    const inlineNodes = this.extractInlineNodes(node.children)
    const isSelfClosing = node.tag_closing?.value === "/>"

    if (this.inConditionalOpenTagContext) {
      const inline = this.renderInlineOpen(getTagName(node), attributes, isSelfClosing, inlineNodes, node.children)
      this.push(this.indent + inline)
      return
    }

    if (this.currentElement && this.elementFormattingAnalysis.has(this.currentElement)) {
      const analysis = this.elementFormattingAnalysis.get(this.currentElement)!

      if (analysis.openTagInline) {
        const inline = this.renderInlineOpen(getTagName(node), attributes, isSelfClosing, inlineNodes, node.children)

        this.push(this.inlineMode ? inline : this.indent + inline)
        return
      } else {
        this.renderMultilineAttributes(node, isSelfClosing)

        return
      }
    }

    const inline = this.renderInlineOpen(getTagName(node), attributes, isSelfClosing, inlineNodes, node.children)
    const totalAttributeCount = this.getTotalAttributeCount(attributes, inlineNodes)
    this.attributeRenderer.indentLevel = this.indentLevel
    const shouldKeepInline = this.attributeRenderer.shouldRenderInline(
      totalAttributeCount,
      inline.length,
      this.indent.length,
      this.maxLineLength,
      false,
      this.attributeRenderer.hasMultilineAttributes(attributes),
      attributes
    )

    if (shouldKeepInline) {
      this.push(this.inlineMode ? inline : this.indent + inline)
    } else {
      this.renderMultilineAttributes(node, isSelfClosing)
    }
  }

  visitHTMLCloseTagNode(node: HTMLCloseTagNode) {
    const closingTag = IdentityPrinter.print(node)
    const analysis = this.currentElement && this.elementFormattingAnalysis.get(this.currentElement)
    const closeTagInline = analysis?.closeTagInline

    if (this.inContentPreservingContext || (this.currentElement && closeTagInline)) {
      this.pushToLastLine(closingTag)
    } else {
      this.pushWithIndent(closingTag)
    }
  }

  visitHTMLTextNode(node: HTMLTextNode) {
    if (this.inlineMode) {
      const collapsed = node.content.replace(ASCII_WHITESPACE, ' ')
      const edge = this.edgeWhitespaceIsRendered(node)
      const normalizedContent = this.preserveInlineWhitespace
        ? collapsed
        : setEdgeWhitespace(collapsed, edge.before, edge.after)

      if (normalizedContent) {
        this.push(normalizedContent)
      }

      return
    }

    const text = trimAsciiWhitespace(node.content)

    if (!text) return

    const wrapWidth = this.maxLineLength - this.indent.length
    const words = text.split(/[ \t\n\r]+/)
    const lines: string[] = []

    let line = ""

    for (const word of words) {
      if ((line + (line ? " " : "") + word).length > wrapWidth && line) {
        lines.push(this.indent + line)
        line = word
      } else {
        line += (line ? " " : "") + word
      }
    }

    if (line) lines.push(this.indent + line)

    lines.forEach(line => this.push(line))
  }

  visitHTMLAttributeNode(node: HTMLAttributeNode) {
    this.attributeRenderer.indentLevel = this.indentLevel
    const attribute = this.attributeRenderer.renderAttribute(node, this.currentTagName)

    if (this.inlineMode) {
      this.push(` ${attribute}`)
    } else {
      this.pushWithIndent(attribute)
    }
  }

  visitHTMLAttributeNameNode(node: HTMLAttributeNameNode) {
    this.pushWithIndent(getCombinedAttributeName(node))
  }

  visitHTMLAttributeValueNode(node: HTMLAttributeValueNode) {
    this.pushWithIndent(IdentityPrinter.print(node))
  }

  visitHTMLCommentNode(node: HTMLCommentNode) {
    const open = node.comment_start?.value ?? ""
    const close = node.comment_end?.value ?? ""
    const rawInner = node.children && node.children.length > 0
      ? extractHTMLCommentContent(node.children)
      : ""
    const inner = rawInner ? formatHTMLCommentInner(rawInner, this.indentWidth, this.indent) : ""

    this.pushWithIndent(open + inner + close)
  }

  visitERBCommentNode(node: ERBCommentNode | ERBContentNode) {
    const result = formatERBCommentLines(
      node.tag_opening?.value || "<%#",
      node?.content?.value || "",
      node.tag_closing?.value || "%>"
    )

    if (result.type === 'single-line') {
      if (this.inlineMode) {
        this.push(result.text)
      } else {
        this.pushWithIndent(result.text)
      }
    } else if (this.inlineMode) {
      const childIndent = " ".repeat(this.indentWidth)
      const contentLines = result.contentLines.map(line => line.trim() === "" ? "" : childIndent + line)

      this.push([result.header, ...contentLines, result.footer].join("\n"))
    } else {
      this.pushWithIndent(result.header)

      this.withIndent(() => {
        result.contentLines.forEach(line => this.pushWithIndent(line))
      })

      this.pushWithIndent(result.footer)
    }
  }

  visitHTMLDoctypeNode(node: HTMLDoctypeNode) {
    this.pushWithIndent(IdentityPrinter.print(node))
  }

  visitXMLDeclarationNode(node: XMLDeclarationNode) {
    this.pushWithIndent(IdentityPrinter.print(node))
  }

  visitXMLProcessingInstructionNode(node: XMLProcessingInstructionNode) {
    this.pushWithIndent(IdentityPrinter.print(node))
  }

  visitCDATANode(node: CDATANode) {
    this.pushWithIndent(IdentityPrinter.print(node))
  }

  visitERBContentNode(node: ERBContentNode) {
    if ((isERBCommentNode(node) || isInlineRubyCommentNode(node))) {
      this.visitERBCommentNode(node)
    } else if (isERBBlockCommentDelimiter(node)) {
      this.printVerbatimERBNode(node)
    } else if (!this.inlineMode && this.shouldExpandERBContent(node)) {
      this.printExpandedERBNode(node)
    } else {
      this.printERBNode(node)
    }
  }

  /**
   * An ERB content tag is kept expanded (delimiters on their own lines) when
   * the author placed a newline directly after the opening tag and the
   * content spans multiple lines, mirroring how Prettier preserves
   * user-authored expansion of object literals.
   *
   * Non-squiggly heredocs (`<<` and `<<-`) are excluded: their bodies are
   * whitespace-significant, so re-indenting them would change the string
   * value. Those fall back to the default single-header rendering.
   *
   * @todo revisit once we have access to Prism nodes
   */
  private shouldExpandERBContent(node: ERBContentNode): boolean {
    const content = node.content?.value ?? ""

    if (!LEADING_LINE_BREAK.test(content)) return false
    if (!content.trim().includes("\n")) return false

    return !NON_SQUIGGLY_HEREDOC.test(content)
  }

  /**
   * Print an ERB tag expanded across multiple lines:
   *
   *   <%=
   *     content
   *   %>
   *
   * Content lines are dedented by their common leading whitespace, then
   * re-indented one level below the tag. Lines inside a Ruby literal keep the
   * whitespace that is part of its value.
   */
  private printExpandedERBNode(node: ERBContentNode) {
    const open = node.tag_opening?.value ?? "<%"
    const close = node.tag_closing?.value ?? "%>"
    const content = node.content?.value ?? ""

    this.pushWithIndent(open)

    this.withIndent(() => {
      reindentERBContentLines(content, this.indent, this.herb).forEach(line => this.push(line))
    })

    this.pushWithIndent(close)
  }

  /**
   * Print an ERB tag exactly as it was written, indenting only its first line.
   *
   * Ruby recognizes `=begin` / `=end` only at the start of a line, so a tag carrying one
   * is reproduced byte for byte and its later lines are left in the column the author put
   * them in.
   */
  private printVerbatimERBNode(node: ERBContentNode) {
    const [first, ...rest] = IdentityPrinter.print(node).split("\n")

    this.pushWithIndent(first)

    rest.forEach(line => this.push(line))
  }

  visitERBOpenTagNode(node: ERBOpenTagNode) {
    this.printERBNode(node)
  }

  visitHTMLVirtualCloseTagNode(_node: HTMLVirtualCloseTagNode) {
    // Virtual closing tags don't print anything (they are synthetic)
  }

  visitERBEndNode(node: ERBEndNode) {
    this.printERBNode(node)
  }

  visitERBRenderNode(node: ERBRenderNode) {
    if (node.end_node) {
      this.trackBoundary(node, () => {
        this.printERBNode(node)

        this.withIndent(() => {
          const body = this.appendOpeningLineComment(node.body, node)

          if (this.textFlow.isInTextFlowContext(body)) {
            this.textFlow.visitTextFlowChildren(body)
          } else {
            this.visitElementChildren(body, null)
          }
        })

        if (node.rescue_clause) this.visit(node.rescue_clause)
        if (node.else_clause) this.visit(node.else_clause)
        if (node.ensure_clause) this.visit(node.ensure_clause)

        this.visit(node.end_node)
      })
    } else {
      this.printERBNode(node)
    }
  }

  visitRubyRenderKeywordsNode(_node: RubyRenderKeywordsNode) {
    // no-op: extracted metadata, nothing to print
  }

  visitRubyParameterNode(_node: RubyParameterNode) {
    // no-op: extracted metadata, nothing to print
  }

  visitRubyRenderLocalNode(_node: RubyRenderLocalNode) {
    // extracted metadata, nothing to print
  }

  visitERBYieldNode(node: ERBYieldNode) {
    this.trackBoundary(node, () => {
      this.printERBNode(node)
    })
  }

  visitERBInNode(node: ERBInNode) {
    this.trackBoundary(node, () => {
      this.printERBNode(node)
      this.visitBranchStatements(node.statements, node)
    })
  }

  visitERBCaseMatchNode(node: ERBCaseMatchNode) {
    this.trackBoundary(node, () => {
      this.printERBNode(node)

      this.withIndent(() => this.visitStatements(node.children, node))
      this.visitAll(node.conditions)

      if (node.else_clause) this.visit(node.else_clause)
      if (node.end_node) this.visit(node.end_node)
    })
  }

  visitERBIterationBlockNode(node: ERBIterationBlockNode) {
    this.visitERBBlockNode(node)
  }

  visitERBBlockNode(node: ERBBlockNode | ERBIterationBlockNode) {
    this.trackBoundary(node, () => {
      this.printERBNode(node)

      if (this.isContentPreservingBlock(node)) {
        if (this.visitPreservedERBBlockBody(node)) return
      } else {
        const visitBody = () => {
          const body = this.appendOpeningLineComment(node.body, node)

          if (this.textFlow.isInTextFlowContext(body)) {
            this.textFlow.visitTextFlowChildren(body)
          } else {
            this.visitElementChildren(body, null)
          }
        }

        if (this.inlineMode) {
          visitBody()
        } else {
          this.withIndent(visitBody)
        }
      }

      if (node.rescue_clause) this.visit(node.rescue_clause)
      if (node.else_clause) this.visit(node.else_clause)
      if (node.ensure_clause) this.visit(node.ensure_clause)
      if (node.end_node) this.visit(node.end_node)
    })
  }

  /**
   * Prints the body as written. Returns true when it also printed the closing tag, because
   * a line break before the closing tag of a `pre` or `textarea` would become part of its content.
   */
  private visitPreservedERBBlockBody(node: ERBBlockNode | ERBIterationBlockNode): boolean {
    const raw = node.body.map(child => IdentityPrinter.print(child)).join("")
    const lines = raw.split("\n")

    const hasClauses = node.rescue_clause || node.else_clause || node.ensure_clause
    const isPreformatted = ["pre", "textarea"].includes(this.resolveERBBlockTagName(node) ?? "")
    const endsOnOwnLine = lines.length > 1 && lines[lines.length - 1].trim() === ""

    if (isPreformatted && node.end_node && !hasClauses && !endsOnOwnLine) {
      this.pushToLastLine(lines[0])
      lines.slice(1).forEach(line => this.push(line))
      this.pushToLastLine(this.reconstructERBNode(node.end_node, true))

      return true
    }

    if (lines.length > 0 && lines[0].trim() !== "") this.pushToLastLine(lines[0])

    lines.shift()

    if (lines.length > 0 && lines[lines.length - 1].trim() === "") lines.pop()

    lines.forEach(line => this.push(line))

    return false
  }

  private isContentPreservingBlock(node: ERBBlockNode | ERBIterationBlockNode): boolean {
    const tagName = this.resolveERBBlockTagName(node)

    return tagName !== null && CONTENT_PRESERVING_ELEMENTS.has(tagName)
  }

  private resolveERBBlockTagName(node: ERBBlockNode | ERBIterationBlockNode): string | null {
    if (this.erbBlockTagNameCache.has(node)) return this.erbBlockTagNameCache.get(node)!

    const resolved = this.prismERBBlockTagName(node)
    this.erbBlockTagNameCache.set(node, resolved)

    return resolved
  }

  private prismERBBlockTagName(node: ERBBlockNode | ERBIterationBlockNode): string | null {
    if (!this.herb) return null

    const content = node.content?.value ?? ""

    try {
      const result = this.herb.parse(`<%${content}%><% end %>`, { prism_nodes: true })
      const block = result.value.children.find(child => isNode(child, ERBBlockNode)) as ERBBlockNode | undefined
      const call = block?.prismNode

      if (!call) return null

      if (call.receiver) {
        const receiver = call.receiver

        if (receiver.name === "tag" && !receiver.receiver && typeof call.name === "string") {
          return call.name.toLowerCase()
        }

        return null
      }

      const helper = getHelper(call.name)

      if (helper?.supportsBlock && helper.tagName) return helper.tagName.toLowerCase()

      if (call.name === "content_tag") {
        const first = call.arguments_?.arguments_?.[0]
        const value = first?.unescaped?.value

        return typeof value === "string" ? value.toLowerCase() : null
      }
    } catch {
      return null
    }

    return null
  }

  visitERBIfNode(node: ERBIfNode) {
    this.trackBoundary(node, () => {
      this.printERBNode(node)

      if (this.inlineMode) {
        this.visitInlineStatements(node.statements, statement => this.visit(statement))
      } else {
        this.visitBranchStatements(node.statements, node)
      }

      if (node.subsequent) this.visit(node.subsequent)
      if (node.end_node) this.visit(node.end_node)
    })
  }

  /**
   * Visits the statements of an ERB control flow node or one of its branches.
   * Indenting them would inject whitespace into the surrounding text flow when inline.
   */
  private visitBranchStatements(statements: Node[], branch: Node | null = null) {
    if (this.inlineMode) {
      this.visitInlineStatements(statements)
    } else {
      this.withIndent(() => this.visitStatements(statements, branch))
    }
  }

  /**
   * Visits statements inline, with a space between an HTML attribute and the ERB tag after it.
   * Without the space, `disabled <%= name %>` would turn into a single attribute.
   *
   * Attributes never go through `visit()`, and other statements only do for `if`, because the layout depends on
   * which nodes `captureNodes()` sees there.
   */
  private visitInlineStatements(statements: Node[], visitStatement = (statement: Node) => statement.accept(this)) {
    statements.forEach((statement, index) => {
      const next = statements[index + 1]

      if (!isNode(statement, HTMLAttributeNode)) return visitStatement(statement)

      statement.accept(this)

      if (next && !isNode(next, HTMLAttributeNode)) this.pushToLastLine(" ")
    })

    if (statements.some(statement => isNode(statement, HTMLAttributeNode))) this.pushToLastLine(" ")
  }

  visitERBElseNode(node: ERBElseNode) {
    this.printERBNode(node)
    this.visitBranchStatements(node.statements, node)
  }

  visitERBWhenNode(node: ERBWhenNode) {
    this.printERBNode(node)
    this.visitBranchStatements(node.statements, node)
  }

  visitERBCaseNode(node: ERBCaseNode) {
    this.trackBoundary(node, () => {
      this.printERBNode(node)

      this.withIndent(() => this.visitStatements(node.children, node))
      this.visitAll(node.conditions)

      if (node.else_clause) this.visit(node.else_clause)
      if (node.end_node) this.visit(node.end_node)
    })
  }

  visitERBBeginNode(node: ERBBeginNode) {
    this.trackBoundary(node, () => {
      this.printERBNode(node)
      this.visitBranchStatements(node.statements, node)

      if (node.rescue_clause) this.visit(node.rescue_clause)
      if (node.else_clause) this.visit(node.else_clause)
      if (node.ensure_clause) this.visit(node.ensure_clause)
      if (node.end_node) this.visit(node.end_node)
    })
  }

  visitERBWhileNode(node: ERBWhileNode) {
    this.trackBoundary(node, () => {
      this.printERBNode(node)
      this.visitBranchStatements(node.statements, node)

      if (node.end_node) this.visit(node.end_node)
    })
  }

  visitERBUntilNode(node: ERBUntilNode) {
    this.trackBoundary(node, () => {
      this.printERBNode(node)
      this.visitBranchStatements(node.statements, node)

      if (node.end_node) this.visit(node.end_node)
    })
  }

  visitERBForNode(node: ERBForNode) {
    this.trackBoundary(node, () => {
      this.printERBNode(node)
      this.visitBranchStatements(node.statements, node)

      if (node.end_node) this.visit(node.end_node)
    })
  }

  visitERBRescueNode(node: ERBRescueNode) {
    this.printERBNode(node)
    this.visitBranchStatements(node.statements, node)
  }

  visitERBEnsureNode(node: ERBEnsureNode) {
    this.printERBNode(node)
    this.visitBranchStatements(node.statements, node)
  }

  visitERBUnlessNode(node: ERBUnlessNode) {
    this.trackBoundary(node, () => {
      this.printERBNode(node)
      this.visitBranchStatements(node.statements, node)

      if (node.else_clause) this.visit(node.else_clause)
      if (node.end_node) this.visit(node.end_node)
    })
  }

  // --- Element Formatting Analysis Helpers ---

  /**
   * Analyzes an HTMLElementNode and returns formatting decisions for all parts
   */
  private analyzeElementFormatting(node: HTMLElementNode): ElementFormattingAnalysis {
    const openTagInline = this.shouldRenderOpenTagInline(node)
    const elementContentInline = this.shouldRenderElementContentInline(node)
    const closeTagInline = this.shouldRenderCloseTagInline(node, elementContentInline)

    return {
      openTagInline,
      elementContentInline,
      closeTagInline
    }
  }

  /**
   * Determines if the open tag should be rendered inline
   */
  private shouldRenderOpenTagInline(node: HTMLElementNode): boolean {
    if (isNode(node.open_tag, HTMLConditionalOpenTagNode)) {
      return false
    }

    if (this.inContentPreservingContext) return true

    const openTag = node.open_tag
    const children = openTag?.children || []
    const attributes = filterNodes(children, HTMLAttributeNode)
    const inlineNodes = this.extractInlineNodes(children)
    const hasERBControlFlow = inlineNodes.some(node => isERBControlFlowNode(node)) || children.some(node => isERBControlFlowNode(node))
    const hasComplexERB = hasERBControlFlow && hasComplexERBControlFlow(inlineNodes)

    if (hasComplexERB) return false

    const totalAttributeCount = this.getTotalAttributeCount(attributes, inlineNodes)
    this.attributeRenderer.indentLevel = this.indentLevel
    const hasMultilineAttrs = this.attributeRenderer.hasMultilineAttributes(attributes)

    if (hasMultilineAttrs) return false

    const inline = this.renderInlineOpen(
      getTagName(node),
      attributes,
      openTag?.tag_closing?.value === "/>",
      inlineNodes,
      children
    )

    return this.attributeRenderer.shouldRenderInline(
      totalAttributeCount,
      inline.length,
      this.indent.length,
      this.maxLineLength,
      hasComplexERB,
      hasMultilineAttrs,
      attributes
    )
  }

  /**
   * Determines if the element content should be rendered inline
   */
  private shouldRenderElementContentInline(node: HTMLElementNode): boolean {
    const tagName = getTagName(node)
    const children = filterSignificantChildren(node.body)
    const openTagInline = this.shouldRenderOpenTagInline(node)
    const openTagClosing = getOpenTagClosing(node)

    if (!openTagInline) return false

    if (children.length === 0) return true

    const hasNonInlineChildElements = children.some(child => {
      if (isNode(child, HTMLElementNode)) {
        return !this.shouldRenderElementContentInline(child)
      }

      return false
    })

    if (hasNonInlineChildElements) return false

    if (openTagClosing && this.startsItsOwnLine(node)) {
      const first = children[0]
      const startsOnNewLine = first.location.start.line > openTagClosing.location.end.line
      const hasLeadingNewline = isNode(first, HTMLTextNode) && LEADING_NEWLINE.test(first.content)

      if (startsOnNewLine || hasLeadingNewline) {
        return false
      }
    }

    if (isInlineElement(tagName)) {
      const fullInlineResult = this.tryRenderInlineFull(node, tagName, filterNodes(getOpenTagChildren(node), HTMLAttributeNode), node.body)

      if (fullInlineResult) {
        return this.fitsOnCurrentLine(fullInlineResult) || this.contentIsGluedToTags(node)
      }

      return false
    }

    if (SPACEABLE_CONTAINERS.has(tagName)) {
      const allChildrenAreERB = children.length > 1 && children.every(child => isERBNode(child))

      if (allChildrenAreERB) return false
    }

    if (!isInlineElement(tagName) && openTagClosing) {
      const first = children[0]
      const startsOnNewLine = first.location.start.line > openTagClosing.location.end.line
      const hasLeadingNewline = isNode(first, HTMLTextNode) && LEADING_NEWLINE.test(first.content)
      const contentStartsOnNewLine = startsOnNewLine || hasLeadingNewline

      if (contentStartsOnNewLine) {
        return false
      }
    }

    const allNestedAreInline = areAllNestedElementsInline(children)
    const hasMultilineText = hasMultilineTextContent(children)
    const hasMixedContent = hasMixedTextAndInlineContent(children)

    if (allNestedAreInline && (!hasMultilineText || hasMixedContent)) {
      const fullInlineResult = this.tryRenderInlineFull(node, tagName, filterNodes(getOpenTagChildren(node), HTMLAttributeNode), node.body)

      if (fullInlineResult && this.fitsOnCurrentLine(fullInlineResult)) {
        return true
      }
    }

    const inlineResult = this.tryRenderInline(children, tagName)

    if (inlineResult) {
      const openTagResult = this.renderInlineOpen(
        tagName,
        filterNodes(getOpenTagChildren(node), HTMLAttributeNode),
        false,
        [],
        getOpenTagChildren(node)
      )

      const childrenContent = this.renderChildrenInline(children)
      const fullLine = openTagResult + childrenContent + `</${tagName}>`

      if (this.fitsOnCurrentLine(fullLine)) {
        return true
      }
    }

    return false
  }

  /**
   * Determines if the close tag should be rendered inline (usually follows content decision)
   */
  private shouldRenderCloseTagInline(node: HTMLElementNode, elementContentInline: boolean): boolean {
    if (node.is_void) return true
    if (getOpenTagClosing(node)?.value === "/>") return true
    if (getPreservedBodyTags(node)) return true
    if (isContentPreserving(node)) return true

    const children = filterSignificantChildren(node.body)

    if (children.length === 0) return true

    return elementContentInline
  }


  // --- Utility methods ---

  private preservedBody(node: HTMLElementNode): PreservedBody | null {
    const existing = this.preservedBodiesByElement.get(node)

    if (existing) return existing

    const source = this.preservedBodySources.get(node) ?? preservedBodySource(node, this.source)

    if (source === null) return null

    const marker = this.marker()

    if (marker === null) {
      this.preservedBodyMarkerMissing = true

      return null
    }

    const placeholder = `${marker}${this.preservedBodies.length}`.padEnd(source.length - 1, marker) + marker
    const preserved = { element: node, source, placeholder }

    this.preservedBodies.push(preserved)
    this.preservedBodiesByElement.set(node, preserved)

    return preserved
  }

  private marker(): string | null {
    if (this.preservedBodyMarker === undefined) this.preservedBodyMarker = characterNotIn(this.source + this.rewrittenSource)

    return this.preservedBodyMarker
  }

  private restorePreservedBodies(output: string): string {
    if (this.preservedBodies.length === 0 || !this.preservedBodyMarker) return output

    const placeholders = new RegExp(`${this.preservedBodyMarker}(\\d+)${this.preservedBodyMarker}+`, "g")

    return output.replace(placeholders, (placeholder, index) => this.preservedBodies[Number(index)]?.source ?? placeholder)
  }

  private contentIsGluedToTags(node: HTMLElementNode): boolean {
    const body = node.body

    if (body.length === 0) return false

    const first = body[0]
    const last = body[body.length - 1]

    const gluedStart = !isAsciiWhitespaceNode(first) && !(isNode(first, HTMLTextNode) && startsWithWhitespace(first.content))
    const gluedEnd = !isAsciiWhitespaceNode(last) && !(isNode(last, HTMLTextNode) && endsWithWhitespace(last.content))

    return gluedStart || gluedEnd
  }

  private startsItsOwnLine(node: HTMLElementNode): boolean {
    const start = node.open_tag?.location.start
    if (!start) return false

    this.sourceLines ||= this.source.split("\n")

    const line = this.sourceLines[start.line - 1]
    if (line === undefined) return false

    return WHITESPACE_ONLY.test(line.slice(0, start.column))
  }

  private fitsOnCurrentLine(content: string): boolean {
    return this.indent.length + content.length <= this.maxLineLength
  }

  private formatFrontmatter(node: DocumentNode): Node[] {
    const firstChild = node.children[0]
    const hasFrontmatter = firstChild && isFrontmatter(firstChild)

    if (!hasFrontmatter) return node.children

    this.push(firstChild.content.trimEnd())

    const remaining = node.children.slice(1)

    if (remaining.length > 0) this.push("")

    return remaining
  }

  /**
   * Append a child node to the last output line
   */
  private appendChildToLastLine(child: Node, siblings?: Node[], index?: number): void {
    if (isNode(child, HTMLTextNode)) {
      this.pushToLastLine(trimAsciiWhitespace(child.content))
    } else {
      let hasSpaceBefore = false

      if (siblings && index !== undefined && index > 0) {
        const prevSibling = siblings[index - 1]

        if (isAsciiWhitespaceNode(prevSibling) || isNode(prevSibling, WhitespaceNode) || isNode(prevSibling, HTMLAttributeNode)) {
          hasSpaceBefore = true
        }

        if (isNode(prevSibling, HTMLTextNode) && endsWithWhitespace(prevSibling.content)) {
          hasSpaceBefore = true
        }
      }

      if (isNode(child, HTMLElementNode) && !this.analyzeElementFormatting(child).elementContentInline) {
        const { lines, positions } = this.captureWithPositions(() => this.visit(child))
        const [firstLine = "", ...remainingLines] = lines
        const prefix = hasSpaceBefore ? " " : ""
        const startLine = Math.max(this.lines.length - 1, 0)
        const startColumn = this.lines[startLine]?.length ?? 0
        const leadingWhitespace = firstLine.length - firstLine.trimStart().length

        this.herbDisablePositions.place(positions, startLine, startColumn + prefix.length - leadingWhitespace)
        this.pushToLastLine(prefix + firstLine.trimStart())
        remainingLines.forEach(line => this.push(line))

        return
      }

      const inlineContent = this.withInlineMode(() => this.capture(() => this.visit(child)).join(""))
      this.pushToLastLine((hasSpaceBefore ? " " : "") + inlineContent)
    }
  }


  // --- TextFlowDelegate implementation ---

  /**
   * Render an inline element as a string
   */
  renderInlineElementAsString(element: HTMLElementNode): string | null {
    if (isNode(element.open_tag, ERBOpenTagNode)) {
      return this.tryRenderInlineHelperElement(element)
    }

    const tagName = getTagName(element)
    const tagClosing = getOpenTagClosing(element)

    if (element.is_void || tagClosing?.value === "/>") {
      const children = getOpenTagChildren(element)
      const attributes = filterNodes(children, HTMLAttributeNode)
      const isSelfClosing = tagClosing?.value === "/>"

      return this.renderInlineOpen(tagName, attributes, isSelfClosing, this.extractInlineNodes(children), children)
    }

    const childInline = this.tryRenderInlineFull(element, tagName,
      filterNodes(getOpenTagChildren(element), HTMLAttributeNode),
      element.body
    )

    return childInline ?? this.tryRenderEmptyInlineElement(element) ?? ""
  }

  /**
   * Render an element with an empty body as its opening and closing tag, or null when the body has content.
   * `tryRenderInlineFull` rejects an empty body, so a run of adjacent inline elements renders it here to keep it in the run.
   */
  private tryRenderEmptyInlineElement(element: HTMLElementNode): string | null {
    if (element.body.length > 0) return null

    if (!isHTMLOpenTagNode(element.open_tag)) return null

    const tagName = getTagName(element)
    const openTagChildren = getOpenTagChildren(element)
    const attributes = filterNodes(openTagChildren, HTMLAttributeNode)

    return this.renderInlineOpen(tagName, attributes, false, this.extractInlineNodes(openTagChildren), openTagChildren) +
      this.openingTagSentinel(element.open_tag) +
      `</${tagName}>`
  }

  /**
   * Render an ERB node as a string
   */
  renderERBAsString(node: ERBContentNode | ERBCommentNode): string {
    return this.withInlineMode(() => this.capture(() => this.visit(node)).join(""))
  }

  /**
   * Render an ERB control-flow node (`<% if %> … <% end %>`) as a single
   * atomic token for text flow, preserving every space that is significant in
   * the rendered output.
   *
   * Returns null when the node cannot be represented on one line, it wraps a
   * block-level element, or one of its ERB tags spans multiple lines, in
   * which case the caller falls back to the normal block layout.
   */
  tryRenderControlFlowInline(node: Node): string | null {
    const contained = this.captureNodes(() => this.visit(node))

    const hasBlockContent = contained.some(child =>
      isNode(child, HTMLElementNode) && !isInlineElement(getTagName(child))
    )

    if (hasBlockContent) return null

    const hasMultilineERB = contained.some(child =>
      isERBNode(child) && (child.content?.value ?? "").includes("\n")
    )

    if (hasMultilineERB) return null

    const rendered = this.withInlineMode(() =>
      this.withPreservedInlineWhitespace(() => this.capture(() => this.visit(node)).join(""))
    )

    return trimAsciiWhitespace(rendered) ? rendered : null
  }

  /**
   * Try to render an inline element, returning the full inline string or null if it can't be inlined.
   */
  tryRenderInlineElement(element: HTMLElementNode): string | null {
    const tagName = getTagName(element)
    const tagClosing = getOpenTagClosing(element)

    if (isNode(element.open_tag, ERBOpenTagNode) || element.is_void || tagClosing?.value === "/>") {
      return this.renderInlineElementAsString(element)
    }

    return this.tryRenderInlineFull(element, tagName, filterNodes(getOpenTagChildren(element), HTMLAttributeNode), element.body)
  }

  /**
   * Render an inline element that touches its neighbours as one string, including when it or an element inside it is empty.
   * Returns null when the element cannot be rendered on one line.
   */
  tryRenderGluedInlineElement(element: HTMLElementNode): string | null {
    return this.tryRenderInlineElement(element) ??
      this.tryRenderInlineFull(element, getTagName(element), filterNodes(getOpenTagChildren(element), HTMLAttributeNode), element.body, true)
  }

  private renderInlineOpen(name: string, attributes: HTMLAttributeNode[], selfClose: boolean, inlineNodes: Node[] = [], allChildren: Node[] = []): string {
    this.attributeRenderer.indentLevel = this.indentLevel
    const parts = attributes.map(attribute => this.attributeRenderer.renderAttribute(attribute, name))

    if (inlineNodes.length > 0) {
      let result = `<${name}`

      if (allChildren.length > 0) {
        const lines = this.capture(() => {
          allChildren.forEach(child => {
            if (isNode(child, HTMLAttributeNode)) {
              this.lines.push(" " + this.attributeRenderer.renderAttribute(child, name))
            } else if (!(isNode(child, WhitespaceNode))) {
              this.withInlineMode(() => {
                this.lines.push(" ")
                this.visit(child)
              })
            }
          })
        })

        result += lines.join("")
      } else {
        if (parts.length > 0) {
          result += ` ${parts.join(" ")}`
        }

        const lines = this.capture(() => {
          inlineNodes.forEach(node => {
            if (!isERBControlFlowNode(node)) {
              this.withInlineMode(() => this.visit(node))
            } else {
              this.visit(node)
            }
          })
        })

        result += lines.join("")
      }

      result += selfClose ? " />" : ">"

      return result
    }

    return `<${name}${parts.length ? " " + parts.join(" ") : ""}${selfClose ? " />" : ">"}`
  }

  /**
   * Try to render a complete element inline including opening tag, children, and closing tag
   */
  private tryRenderInlineFull(_node: HTMLElementNode, tagName: string, attributes: HTMLAttributeNode[], children: Node[], allowEmpty = false): string | null {
    if (isNode(_node.open_tag, ERBOpenTagNode)) {
      return this.tryRenderInlineHelperElement(_node, allowEmpty)
    }

    const openTagChildren = getOpenTagChildren(_node)
    const inlineNodes = this.extractInlineNodes(openTagChildren)

    let result = this.renderInlineOpen(tagName, attributes, false, inlineNodes, openTagChildren) + this.openingTagSentinel(_node.open_tag)

    const childrenContent = this.preservedBody(_node)?.placeholder ?? this.tryRenderChildrenInline(children, tagName, _node, allowEmpty)

    if (childrenContent === null || (!childrenContent && !allowEmpty)) return null

    result += childrenContent
    result += `</${tagName}>`

    return result
  }

  /**
   * Render an Action View helper element as its helper call, with its block body and `<% end %>` when it takes a block.
   * Returns null when the call, the body or the end tag cannot be rendered on one line.
   * The body of a helper without a block comes from the call's arguments, so it is never rendered separately.
   */
  private tryRenderInlineHelperElement(element: HTMLElementNode, allowEmpty = false): string | null {
    const render = (node: Node) => this.withInlineMode(() => this.capture(() => this.visit(node))).join("\n")
    const call = render(element.open_tag!) + this.openingTagSentinel(element.open_tag)

    if (!isNode(element.close_tag, ERBEndNode)) {
      return call.includes("\n") ? null : call
    }

    const body = this.tryRenderChildrenInline(element.body, getTagName(element), element, allowEmpty)

    if (body === null) return null

    const result = call + body + render(element.close_tag)

    return result.includes("\n") ? null : result
  }

  /**
   * Try to render just the children inline (without tags)
   */
  private tryRenderChildrenInline(children: Node[], tagName?: string, element?: Node, allowEmpty = false): string | null {
    let result = ""
    let hasInternalWhitespace = false

    const hasOnlyTextContent = children.every(child => isNode(child, HTMLTextNode) || isNode(child, WhitespaceNode))
    const shouldPreserveSpaces = hasOnlyTextContent && tagName && isInlineElement(tagName)

    const edge = this.edgeWhitespaceIsRendered(element ?? null)
    const leadingWhitespaceIsRendered = edge.before
    const trailingWhitespaceIsRendered = edge.after

    for (const child of children) {
      if (isOwnLineERBTag(child)) {
        return null
      }

      if (isERBControlFlowNode(child) && child.location.start.line !== child.location.end.line) {
        return null
      }

      if (isNode(child, HTMLTextNode)) {
        const normalizedContent = child.content.replace(ASCII_WHITESPACE, ' ')
        const hasLeadingSpace = startsWithWhitespace(child.content)
        const hasTrailingSpace = endsWithWhitespace(child.content)
        const trimmedContent = trimAsciiWhitespace(normalizedContent)

        if (trimmedContent) {
          if (hasLeadingSpace && (result || shouldPreserveSpaces) && !result.endsWith(' ')) {
            result += ' '
          }

          result += trimmedContent

          if (hasTrailingSpace) {
            result += ' '
          }

          continue
        }
      }

      if (isAsciiWhitespaceNode(child) && !result.endsWith(' ')) {
        if (result) {
          result += ' '
          hasInternalWhitespace = true
        } else if (leadingWhitespaceIsRendered) {
          result += ' '
        }
      } else if (isNode(child, HTMLElementNode)) {
        const tagName = getTagName(child)

        if (!isInlineElement(tagName)) {
          return null
        }

        const childInline = allowEmpty
          ? this.tryRenderGluedInlineElement(child)
          : this.tryRenderInlineFull(child, tagName, filterNodes(getOpenTagChildren(child), HTMLAttributeNode), child.body)

        if (!childInline) {
          return null
        }

        result += childInline
      } else if (!isNode(child, HTMLTextNode) && !isAsciiWhitespaceNode(child)) {
        const captured = this.withInlineMode(() => this.capture(() => this.visit(child)).join(""))
        result += captured
      }
    }

    if (shouldPreserveSpaces) {
      return result
    }

    return setEdgeWhitespace(result, leadingWhitespaceIsRendered, trailingWhitespaceIsRendered)
  }

  /**
   * Try to render children inline if they are simple enough.
   * Returns the inline string if possible, null otherwise.
   */
  private tryRenderInline(children: Node[], tagName: string): string | null {
    for (const child of children) {
      if (isNode(child, HTMLTextNode)) {
        if (child.content.includes('\n')) {
          return null
        }
      } else if (isNode(child, HTMLElementNode)) {
        if (!isInlineElement(getTagName(child))) {
          return null
        }
      } else if (isNode(child, ERBContentNode)) {
        if (isOwnLineERBTag(child)) {
          return null
        }
      } else {
        return null
      }
    }

    let content = ""

    this.capture(() => {
      content = this.renderChildrenInline(children)
    })

    return `<${tagName}>${content}</${tagName}>`
  }


  private renderChildrenInline(children: Node[]) {
    let content = ''

    for (const child of children) {
      if (isNode(child, HTMLTextNode)) {
        content += child.content
      } else if (isNode(child, HTMLElementNode) && isNode(child.open_tag, ERBOpenTagNode)) {
        content += this.tryRenderInlineHelperElement(child) ?? this.reconstructERBNode(child.open_tag, true)
      } else if (isNode(child, HTMLElementNode)) {
        const tagName = getTagName(child)
        const attributes = filterNodes(getOpenTagChildren(child), HTMLAttributeNode)
        this.attributeRenderer.indentLevel = this.indentLevel
        const attributesString = this.attributeRenderer.renderAttributesString(attributes, tagName)
        const childContent = this.renderChildrenInline(child.body)

        content += `<${tagName}${attributesString}>${childContent}</${tagName}>`
      } else if (isNode(child, ERBContentNode)) {
        content += this.reconstructERBNode(child, true)
      }
    }

    return trimAsciiWhitespace(content.replace(ASCII_WHITESPACE, ' '))
  }
}
