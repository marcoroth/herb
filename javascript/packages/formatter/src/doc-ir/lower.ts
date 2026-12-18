/**
 * Lowering: Herb AST → Doc (DOC-IR-DESIGN.md §4).
 *
 * All formatting *policy* lives here; all measurement and line-breaking
 * mechanics live in layout.ts. Whitespace significance comes exclusively
 * from the gap classifier (gaps.ts).
 *
 * Decided policies (see design §4 and §9):
 * - Blank lines: never inserted, authored ones preserved capped at one.
 * - Attribute wrapping: purely width-driven; no attribute-count rules.
 * - Control flow / blocks authored on a single source line stay inline when
 *   they fit; authored multiline they stay multiline (their internal gaps
 *   lower to hardlines, which propagate).
 * - Own-line ERB tags (upstream's `isOwnLineERBTag`) never share a line with
 *   a sibling, even across a glued gap.
 */

import { IdentityPrinter } from "@herb-tools/printer"

import {
  Node,
  DocumentNode,
  LiteralNode,
  HTMLOpenTagNode,
  HTMLConditionalOpenTagNode,
  HTMLCloseTagNode,
  HTMLOmittedCloseTagNode,
  HTMLVirtualCloseTagNode,
  HTMLElementNode,
  HTMLConditionalElementNode,
  HTMLAttributeNode,
  HTMLAttributeValueNode,
  HTMLTextNode,
  HTMLCommentNode,
  HTMLDoctypeNode,
  XMLDeclarationNode,
  CDATANode,
  ERBContentNode,
  ERBCommentNode,
  ERBOpenTagNode,
  ERBBlockNode,
  ERBEndNode,
  ERBElseNode,
  ERBIfNode,
  ERBUnlessNode,
  ERBWhenNode,
  ERBCaseNode,
  ERBCaseMatchNode,
  ERBWhileNode,
  ERBUntilNode,
  ERBForNode,
  ERBRescueNode,
  ERBEnsureNode,
  ERBBeginNode,
  ERBYieldNode,
  ERBInNode,
  ERBRenderNode,
} from "@herb-tools/core"

import {
  getTagName,
  getCombinedAttributeName,
  isNode,
  isCommentNode,
  isERBCommentNode,
  isInlineRubyCommentNode,
  TOKEN_LIST_ATTRIBUTES,
} from "@herb-tools/core"

import {
  FORMATTABLE_ATTRIBUTES,
  isInlineElement,
  isContentPreserving,
  isFrontmatter,
  isERBTagNode,
  isERBBlockCommentDelimiter,
  isOwnLineERBTag,
  endsWithHeredocTerminator,
  isHerbDisableComment,
  isLineBreakingElement,
  isMultilineERBComment,
} from "../format-helpers.js"

import {
  extractHTMLCommentContent,
  formatERBCommentLines,
  isVerbatimHTMLComment,
} from "../comment-helpers.js"

import type { Doc } from "./doc.js"
import { group, indent, line, softline, hardline, fill, join, lineSuffix, literalText, widthExempt } from "./doc.js"
import { printDocToString, propagateBreaks } from "./layout.js"
import { SpacingAnalyzer } from "../spacing-analyzer.js"
import { classifyChildren, SourceIndex, GapKind, GapContext, SourcePosition } from "./gaps.js"

export interface LowerOptions {
  indentWidth: number
  maxLineLength: number
  /** Source text; enables exact gap classification where the parser drops
   *  whitespace nodes (open tags, attribute-position control flow). */
  source?: string
  /** Bodies to emit verbatim, for elements carrying
   *  `<%# herb:formatter ignore:content %>`. */
  preservedBodies?: Map<HTMLElementNode, string>
}

interface Boundaries {
  openEnd?: SourcePosition
  closeStart?: SourcePosition
  openIsERBTag?: boolean
  parent?: HTMLElementNode | null
}

type ChildMode = "element" | "control-flow" | "attributes"

interface LoweredChildren {
  /** Doc for the children (parts joined with separators); "" when empty. */
  doc: Doc
  /** herb:disable comments that preceded any content. The caller places
   *  these directly after the opening construct so they land on its line. */
  leadingSuffixes: Doc[]
  /** True when there were no significant children. */
  empty: boolean
  /** Gap between the parent's opening boundary and the first item. */
  leadingGap: GapKind
  /** Gap between the last item and the parent's closing boundary. */
  trailingGap: GapKind
  /** True when the children form one single text-flow fill run. */
  singleFillRun: boolean
}

const WORD_SEPARATOR = /[ \t\n\r]+/
const ANY_WHITESPACE = /[ \t\n\r]+/g
const ERB_VALUE = /<%[^%]*%>/

interface LocatedToken {
  value: string
  location?: { start: SourcePosition, end: SourcePosition } | null
}

interface ERBTagLike {
  tag_opening?: LocatedToken | null
  content?: LocatedToken | null
  tag_closing?: LocatedToken | null
}

function tagOpenEnd(node: ERBTagLike | null | undefined): SourcePosition | undefined {
  return node?.tag_closing?.location?.end
}

function tagCloseStart(node: ERBTagLike | null | undefined): SourcePosition | undefined {
  return node?.tag_opening?.location?.start
}

function containsLineSuffix(doc: Doc): boolean {
  if (typeof doc === "string") return false
  if (Array.isArray(doc)) return doc.some(containsLineSuffix)

  switch (doc.type) {
    case "lineSuffix": return true
    case "group":
    case "indent": return containsLineSuffix(doc.contents)
    case "fill": return doc.parts.some(containsLineSuffix)
    case "ifBreak": return containsLineSuffix(doc.breakContents) || containsLineSuffix(doc.flatContents)
    default: return false
  }
}

/**
 * Split a multi-line HTML comment body into output lines, keeping each line's
 * indentation *relative* to the body's own left edge. Absolute indentation is
 * the layout engine's business, so it is deliberately not represented here.
 *
 * `closeOnOwnLine` is false when the author glued the closing marker to the
 * last body line (`… b -->`), which the classic printer also keeps glued.
 */
function htmlCommentBody(rawInner: string): { lines: string[], closeOnOwnLine: boolean } {
  const sourceLines = rawInner.split("\n")

  // With `<!-- text`, the first line starts at the marker and not at the
  // body's left edge, so there is no common indent to measure and every line
  // is flattened (matching the classic printer).
  if (sourceLines[0].trim() !== "") {
    return {
      lines: sourceLines.map(sourceLine => sourceLine.trim()).filter(sourceLine => sourceLine !== ""),
      closeOnOwnLine: true,
    }
  }

  const body = sourceLines.slice(1)
  const closeOnOwnLine = body.length > 0 && body[body.length - 1].trim() === ""
  const content = closeOnOwnLine ? body.slice(0, -1) : body

  const indentsOf = (bodyLine: string) => bodyLine.length - bodyLine.trimStart().length

  // Every non-blank body line counts, including the last. The classic printer
  // excludes the last line here, which makes a single glued body line measure
  // against 0 and gain an indent level on every pass.
  const indents = content.filter(bodyLine => bodyLine.trim() !== "").map(indentsOf)
  const minIndent = indents.length > 0 ? Math.min(...indents) : 0

  return {
    lines: content.map(bodyLine => {
      if (bodyLine.trim() === "") return ""

      return " ".repeat(Math.max(0, indentsOf(bodyLine) - minIndent)) + bodyLine.trim()
    }),
    closeOnOwnLine,
  }
}

/**
 * Accumulates alternating fill parts. Content pushed with `glue` joins the
 * previous content part; content pushed with `add` gets a separator.
 */
class FillBuilder {
  private parts: Doc[] = []
  private lastContent: Doc[] | null = null

  get hasContent(): boolean {
    return this.lastContent !== null
  }

  glue(doc: Doc): void {
    if (this.lastContent) {
      this.lastContent.push(doc)
    } else {
      this.lastContent = [doc]
      this.parts.push(this.lastContent)
    }
  }

  add(separator: Doc, doc: Doc): void {
    if (!this.lastContent) {
      this.glue(doc)
      return
    }

    this.lastContent = [doc]
    this.parts.push(separator, this.lastContent)
  }

  toDoc(): Doc {
    if (this.parts.length === 0) return ""
    if (this.parts.length === 1) return this.parts[0]

    return fill(this.parts)
  }
}

/**
 * Whether a lowered Doc is already committed to spanning several lines, before
 * any width measurement. This is the Doc-IR answer to the classic printer's
 * `nodeIsMultiline` side-channel, which it can only fill in while rendering.
 */
function docForcesBreak(doc: Doc): boolean {
  if (typeof doc === "string") return false
  if (Array.isArray(doc)) return doc.some(docForcesBreak)

  switch (doc.type) {
    case "hardline":
    case "literalline":
    case "breakParent":
      return true
    case "group":
      return doc.breakParent === true || docForcesBreak(doc.contents)
    case "indent":
    case "lineSuffix":
      return docForcesBreak(doc.contents)
    case "fill":
      return doc.parts.some(docForcesBreak)
    default:
      return false
  }
}

/**
 * The classic engine keeps an open tag on one line when its only attribute is
 * `class` and that value will not be token-wrapped, whatever the finished
 * line's length (`AttributeRenderer.shouldRenderInline`).
 *
 * `wouldClassAttributeBeMultiline` only consults the indent for a value over 60
 * characters with no ERB in it, so the other answers hold at any depth and
 * lowering is allowed to make them.
 * @param significant the open tag's significant children
 */
function keepsOpenTagOnOneLine(significant: Node[]): boolean {
  if (significant.length !== 1) return false

  const attr = significant[0]

  if (!isNode(attr, HTMLAttributeNode)) return false
  if (!attr.name || getCombinedAttributeName(attr.name) !== "class") return false
  if (!isNode(attr.value, HTMLAttributeValueNode)) return false

  const raw = attr.value.children.map(child => IdentityPrinter.print(child)).join("")
  const normalized = raw.replace(/[\t\r\f\n ]+/g, " ").trim()

  if (/\r?\n/.test(raw) && normalized.length > 80) {
    if (raw.split(/\r?\n/).map(line => line.trim()).filter(Boolean).length > 1) return false
  }

  return /<%/.test(raw) || normalized.length <= 60
}

function breaksLine(gap: GapKind): boolean {
  return gap === "line" || gap === "blank"
}

export class Lowerer {
  private options: LowerOptions
  private tagNameStack: string[] = []
  private openTagKeptVerbatim = false
  private sourceIndex: SourceIndex | undefined
  private bodyDepth = 0
  private nodeIsMultiline = new Map<Node, boolean>()
  private docCache = new Map<Node, Doc>()
  private spacingAnalyzer = new SpacingAnalyzer(this.nodeIsMultiline)

  constructor(options: LowerOptions) {
    this.options = options
    this.sourceIndex = options.source !== undefined ? new SourceIndex(options.source) : undefined
  }

  private gapContext(boundaries: Boundaries = {}): GapContext {
    return { index: this.sourceIndex, ...boundaries }
  }

  private get currentTagName(): string {
    return this.tagNameStack[this.tagNameStack.length - 1] ?? ""
  }

  // --- Entry point ---

  lowerDocument(node: DocumentNode): Doc {
    this.bodyDepth = 0
    this.nodeIsMultiline.clear()
    this.docCache.clear()
    this.spacingAnalyzer.clear()

    let children = node.children
    const parts: Doc[] = []
    const first = children[0]

    if (first && isFrontmatter(first)) {
      parts.push(literalText(first.content.trimEnd()))
      children = children.slice(1)

      if (classifyChildren(children, this.gapContext()).items.length > 0) {
        parts.push(hardline, hardline)
      }
    }

    const body = this.lowerChildren(children, "element")

    parts.push(...body.leadingSuffixes, body.doc)

    return parts
  }

  // --- Child sequences ---

  /**
   * ERB tags that render as a single atomic tag (no body of their own) and
   * can share a line with their siblings. Own-line tags (`isOwnLineERBTag`)
   * are excluded; `lowerChildren` gives them a line of their own.
   */
  private isERBLeaf(node: Node): boolean {
    if (isERBTagNode(node)) return !isHerbDisableComment(node) && !isOwnLineERBTag(node)
    if (isNode(node, ERBYieldNode)) return true
    if (isNode(node, ERBRenderNode)) return !node.end_node

    return false
  }

  private isControlFlowItem(node: Node): boolean {
    return isNode(node, ERBIfNode)
      || isNode(node, ERBUnlessNode)
      || isNode(node, ERBBlockNode)
      || isNode(node, ERBCaseNode)
      || isNode(node, ERBCaseMatchNode)
      || isNode(node, ERBWhileNode)
      || isNode(node, ERBUntilNode)
      || isNode(node, ERBForNode)
      || isNode(node, ERBBeginNode)
  }

  private isFlowItem(node: Node): boolean {
    if (this.isERBLeaf(node)) return true
    if (isNode(node, HTMLTextNode)) return true
    if (isNode(node, HTMLElementNode) && isInlineElement(getTagName(node))) return true

    if (this.isSingleSourceLine(node) && this.isControlFlowItem(node)) {
      return true
    }

    return false
  }

  /**
   * Whether `items[index]` takes part in a text-flow run.
   *
   * Beyond `isFlowItem`, control flow that is *glued* to a neighbour always
   * participates, however many lines it spans. Authored line count is not
   * invariant under formatting, since a glued one-liner too long to fit breaks
   * internally and comes back multiline on the next pass, so deciding by
   * line count alone puts a newline at a glued boundary on the second pass,
   * which both changes rendering and breaks idempotency. Gluedness is
   * invariant, so it is what the decision hangs on.
   */
  private isFlowItemAt(items: Node[], gaps: GapKind[], trailing: GapKind, index: number): boolean {
    const node = items[index]

    if (this.isOwnLineComment(items, gaps, trailing, index)) return false
    if (this.isFlowItem(node)) return true
    if (!this.isControlFlowItem(node)) return false

    const before = gaps[index]
    const after = index + 1 < gaps.length ? gaps[index + 1] : trailing

    return before === "glued" || after === "glued"
  }

  /**
   * A comment the author put on a line of its own stays there. Comments
   * annotate the lines around them, so folding one into a text flow moves the
   * annotation away from what it describes.
   * @param items the significant siblings
   * @param gaps the classified gaps before each sibling
   * @param trailing the gap between the last sibling and the closing boundary
   * @param index position of the sibling being classified
   */
  private isOwnLineComment(items: Node[], gaps: GapKind[], trailing: GapKind, index: number): boolean {
    if (!isCommentNode(items[index])) return false

    const before = gaps[index]
    const after = index + 1 < gaps.length ? gaps[index + 1] : trailing

    return breaksLine(before) && breaksLine(after)
  }

  private isAtomicFlowItemAt(items: Node[], gaps: GapKind[], trailing: GapKind, index: number): boolean {
    return this.isFlowItemAt(items, gaps, trailing, index) && !isNode(items[index], HTMLTextNode)
  }

  private isSingleSourceLine(node: Node): boolean {
    return node.location.start.line === node.location.end.line
  }

  private textWords(node: HTMLTextNode): string[] {
    return node.content.split(WORD_SEPARATOR).filter(word => word !== "")
  }

  /**
   * Lower one item to fill units. Text explodes into words; everything else
   * is a single atomic doc.
   */
  private flowUnits(node: Node): Doc[] {
    if (isNode(node, HTMLTextNode)) return this.textWords(node)

    return [this.lowerNodeCached(node)]
  }

  private lowerNodeCached(node: Node): Doc {
    const cached = this.docCache.get(node)

    if (cached !== undefined) return cached

    const doc = this.lowerNode(node)

    this.docCache.set(node, doc)

    return doc
  }

  /**
   * Fill in the multiline answer the spacing rules need, from the lowered Doc
   * instead of from a render that has not happened yet.
   * @param node the sibling to classify
   */
  private recordMultiline(node: Node): boolean {
    const cached = this.nodeIsMultiline.get(node)

    if (cached !== undefined) return cached

    this.nodeIsMultiline.set(node, false)

    const depth = this.bodyDepth * this.options.indentWidth
    const doc = this.lowerNodeCached(node)

    propagateBreaks(doc)

    const breaks = docForcesBreak(doc) || this.breaksOnWidth(doc, depth)

    this.nodeIsMultiline.set(node, breaks)

    return breaks
  }

  /**
   * Whether a Doc with no forced break still has to break because it does not
   * fit. Measuring the flat rendering keeps the answer independent of the line
   * structure the author happened to write, so reformatting cannot flip it.
   * @param doc the lowered sibling
   * @param indentLength columns the sibling is indented by
   */
  private breaksOnWidth(doc: Doc, indentLength: number): boolean {
    const flat = this.renderFlat(doc)

    if (flat === null) return true

    return indentLength + flat.length > this.options.maxLineLength
  }

  private isBlockPart(node: Node | undefined): boolean {
    if (!node) return true

    return isNode(node, HTMLElementNode) && !isInlineElement(getTagName(node))
  }

  private commentKeepsAuthoredBreak(items: Node[], gaps: GapKind[], index: number): boolean {
    if (gaps[index] !== "line") return false

    const previous = items[index - 1]
    const current = items[index]
    const isSingleLineComment = (node: Node | undefined): boolean =>
      node !== undefined && isNode(node, ERBCommentNode) && !isMultilineERBComment(node)

    return isSingleLineComment(previous) || isSingleLineComment(current)
  }

  private isOpeningLineComment(item: Node, gap: GapKind, boundaries: Boundaries, sawNonSuffix: boolean): boolean {
    if (sawNonSuffix || !boundaries.openIsERBTag) return false
    if (gap !== "glued" && gap !== "space") return false

    return isNode(item, ERBCommentNode) && !isMultilineERBComment(item)
  }

  /**
   * Whether the classic printer would open a blank line before `items[index]`.
   * Delegates to the shared {@link SpacingAnalyzer} so both engines read one
   * rule set.
   * @param items the significant siblings
   * @param index position of the sibling about to be emitted
   * @param parent the element holding the siblings, when there is one
   */
  private insertsBlankLine(items: Node[], index: number, parent: HTMLElementNode | null): boolean {
    if (index <= 0) return false

    for (const item of items) this.recordMultiline(item)

    return this.spacingAnalyzer.shouldAddSpacingBetweenSiblings(parent, items, index)
  }

  /**
   * Render a doc flat (no width constraint). Returns null if it still
   * contains newlines (hard breaks) or defers content via lineSuffix, neither
   * of which can be baked into an atom.
   */
  private renderFlat(doc: Doc): string | null {
    if (containsLineSuffix(doc)) return null

    const rendered = printDocToString(doc, { indentWidth: this.options.indentWidth, maxLineLength: Number.MAX_SAFE_INTEGER })

    return rendered.includes("\n") ? null : rendered
  }

  private containsPreservedBody(node: Node): boolean {
    const bodies = this.options.preservedBodies

    if (!bodies || bodies.size === 0) return false

    for (const element of bodies.keys()) {
      if (element === node) return true

      const outer = node.location
      const inner = element.location

      if (!outer || !inner) continue

      const afterStart = inner.start.line > outer.start.line
        || (inner.start.line === outer.start.line && inner.start.column >= outer.start.column)
      const beforeEnd = inner.end.line < outer.end.line
        || (inner.end.line === outer.end.line && inner.end.column <= outer.end.column)

      if (afterStart && beforeEnd) return true
    }

    return false
  }

  private openTagSpansLines(node: Node): boolean {
    if (!isNode(node, HTMLElementNode)) return false

    const openTag = node.open_tag

    return !!openTag && openTag.location.start.line !== openTag.location.end.line
  }

  /** Add an item's units to the builder; `separator` applies before the first
   *  unit (null = glue). With `atomize`, inline elements render as flat
   *  strings so text-flow atoms never break internally (matching the current
   *  formatter's inline rendering). */
  private addUnitsToBuilder(builder: FillBuilder, node: Node, separator: Doc | null, atomize = false): void {
    let units = this.flowUnits(node)

    if (atomize && isNode(node, HTMLElementNode) && !this.containsPreservedBody(node)) {
      const flat = this.renderFlat(units[0])

      if (flat !== null) units = [flat]
    }

    units.forEach((unit, index) => {
      const sep = index === 0 ? separator : line

      if (sep === null) {
        builder.glue(unit)
      } else {
        builder.add(sep, unit)
      }
    })
  }

  private lowerChildren(children: Node[], mode: ChildMode, boundaries: Boundaries = {}): LoweredChildren {
    this.bodyDepth++

    try {
      return this.lowerChildrenAtDepth(children, mode, boundaries)
    } finally {
      this.bodyDepth--
    }
  }

  private lowerChildrenAtDepth(children: Node[], mode: ChildMode, boundaries: Boundaries = {}): LoweredChildren {
    const { items, gaps, trailing } = classifyChildren(children, this.gapContext(boundaries))

    const allInlineSiblings = mode === "element"
      && items.length > 1
      && !gaps.includes("blank")
      && trailing !== "blank"
      && items.every(item => !isOwnLineERBTag(item)
        && (isNode(item, HTMLTextNode)
          || this.isERBLeaf(item)
          || (isNode(item, HTMLElementNode) && isInlineElement(getTagName(item)))))

    const out: Doc[] = []
    const leadingSuffixes: Doc[] = []

    let currentBuilder: FillBuilder | null = null
    let hasParts = false
    let sawNonSuffix = false
    let leadingSuffixCount = 0
    let fillRunCount = 0
    let nonFillParts = 0

    const flushBuilder = () => {
      if (currentBuilder && currentBuilder.hasContent) {
        out.push(currentBuilder.toDoc())
        hasParts = true
      }

      currentBuilder = null
    }

    const startPart = (separator: Doc) => {
      flushBuilder()

      if (hasParts) out.push(separator)

      currentBuilder = new FillBuilder()
    }

    const blockSeparator = (gap: GapKind): Doc => {
      // Own-line ERB tags (=begin/=end delimiters, heredocs, multi-line
      // comments) never share a line with a sibling, whatever the source gap.
      // This adds a newline at a glued gap, which only changes inputs whose
      // Ruby was already broken.
      const previousItem = items[index - 1]
      const ownLine = isOwnLineERBTag(items[index]) || (previousItem !== undefined && isOwnLineERBTag(previousItem))

      if (ownLine && gap !== "blank") return hardline

      if (mode === "control-flow" || mode === "attributes") {
        switch (gap) {
          // In attribute position, glued source (`id="a"<% if %>`) would
          // render invalid HTML; normalize to a breakable space.
          case "glued": return mode === "attributes" ? line : softline
          case "space": return line
          case "blank": return [hardline, hardline]
          default: return hardline
        }
      }

      // The one insertion exception (design §4): a blank line after a
      // doctype or XML declaration.
      if (previousItem && (isNode(previousItem, HTMLDoctypeNode) || isNode(previousItem, XMLDeclarationNode))) {
        return [hardline, hardline]
      }

      if (gap === "blank") return [hardline, hardline]

      // A newline at a glued boundary between non-block parts would add
      // whitespace that renders, so neither a break nor a blank goes here
      // (#1729).
      if (gap === "glued" && !this.isBlockPart(previousItem) && !this.isBlockPart(items[index])) return ""

      if (mode === "element" && this.insertsBlankLine(items, index, boundaries.parent ?? null)) {
        return [hardline, hardline]
      }

      if (allInlineSiblings) return line

      return hardline
    }

    let index = 0

    while (index < items.length) {
      const item = items[index]
      const gap = gaps[index]

      // herb:disable comments authored on the same line as their anchor
      // become line suffixes there; ones on their own line stay put. A
      // leading comment only has an anchor when the parent has an opening
      // construct (element open tag, control-flow tag) on its line. After an
      // ERB opening tag any single-line comment is anchored, because moving it
      // into the body changes the range a directive covers (#3103).
      const nextItem = items[index + 1]
      const nextGap = gaps[index + 1]
      const beforePreservedBody = nextItem !== undefined
        && (nextGap === "glued" || nextGap === "space")
        && this.containsPreservedBody(nextItem)
      const anchoredDisable = isHerbDisableComment(item) && !beforePreservedBody && (gap === "glued" || gap === "space") && (sawNonSuffix || boundaries.openEnd)
      const openingLineComment = this.isOpeningLineComment(item, gap, boundaries, sawNonSuffix)

      if (anchoredDisable || openingLineComment) {
        const separator = openingLineComment && gap === "glued" ? "" : " "
        const suffix = lineSuffix(separator + IdentityPrinter.print(item).trim())

        if (!sawNonSuffix) {
          leadingSuffixes.push(suffix)
          leadingSuffixCount++
        } else if (currentBuilder?.hasContent) {
          currentBuilder.glue(suffix)
        } else {
          out.push(suffix)
        }

        index++
        continue
      }

      sawNonSuffix = true

      // Text-flow runs (element mode): consecutive flow items connected by
      // non-blank gaps, containing both text and something atomic.
      if (mode !== "attributes" && this.isFlowItemAt(items, gaps, trailing, index)) {
        let end = index + 1

        while (end < items.length
          && this.isFlowItemAt(items, gaps, trailing, end)
          && gaps[end] !== "blank"
          && !isHerbDisableComment(items[end])
          && !this.commentKeepsAuthoredBreak(items, gaps, end)) {
          end++
        }

        const run = items.slice(index, end)
        const hasText = run.some(node => isNode(node, HTMLTextNode) && this.textWords(node).length > 0)
        const hasAtomic = run.some((_, offset) => this.isAtomicFlowItemAt(items, gaps, trailing, index + offset))

        if (run.length >= 2 && hasText && hasAtomic) {
          startPart(blockSeparator(gap))

          let afterFlowBreak = false

          for (let runIndex = index; runIndex < end; runIndex++) {
            const runGap = gaps[runIndex]

            // A non-glued <br>/<hr> also starts fresh: it sits at the start
            // of a line when the flow is broken (glued ones like `,<br>`
            // stay attached, which is #469).
            if (isLineBreakingElement(items[runIndex]) && runIndex > index && !afterFlowBreak && runGap !== "glued") {
              flushBuilder()
              out.push(line)
              currentBuilder = new FillBuilder()
              afterFlowBreak = true
            }

            const separator = runIndex === index || afterFlowBreak || runGap === "glued" ? null : line

            this.addUnitsToBuilder(currentBuilder!, items[runIndex], separator, true)
            afterFlowBreak = false

            // A <br>/<hr> ends the visual line: split the fill here and join
            // with a group-mode separator, so broken paragraphs break after
            // it while inline-fitting ones keep the authored spacing.
            if (isLineBreakingElement(items[runIndex]) && runIndex + 1 < end) {
              flushBuilder()
              out.push(gaps[runIndex + 1] === "glued" ? softline : line)
              currentBuilder = new FillBuilder()
              afterFlowBreak = true
            }
          }

          fillRunCount++
          index = end
          continue
        }
      }

      // Merge rules: same-source-line content that must stay on the previous
      // part's output line.
      const previous = index > 0 ? items[index - 1] : null
      let merge: Doc | null = null

      if (previous && currentBuilder?.hasContent) {
        if (isOwnLineERBTag(previous)) {
          // Never merge onto an own-line tag's line (see blockSeparator).
        } else if (mode === "control-flow" || mode === "attributes") {
          if (gap === "glued" && (isNode(item, HTMLTextNode) || this.isERBLeaf(item) || (isNode(item, HTMLElementNode) && isInlineElement(getTagName(item))))) {
            merge = ""
          }
        } else {
          const previousIsInlineAtom = this.isERBLeaf(previous) || (isNode(previous, HTMLElementNode) && isInlineElement(getTagName(previous)))

          if (this.isERBLeaf(item) && (gap === "glued" || gap === "space")) {
            merge = gap === "space" ? " " : ""
          } else if (gap === "glued" && previousIsInlineAtom && (isNode(item, HTMLTextNode) || (isNode(item, HTMLElementNode) && isInlineElement(getTagName(item))))) {
            merge = ""
          }
        }
      }

      if (merge !== null) {
        if (merge !== "") currentBuilder!.glue(merge)

        this.addUnitsToBuilder(currentBuilder!, item, null, !this.openTagSpansLines(item))
        index++
        continue
      }

      startPart(blockSeparator(gap))
      this.addUnitsToBuilder(currentBuilder!, item, null)
      nonFillParts++
      index++
    }

    flushBuilder()

    // An own-line tag at either end also takes a line break at the parent's
    // boundary, so a glued or spaced boundary is reported as a line gap.
    const boundaryGap = (gap: GapKind, edge: Node | undefined): GapKind =>
      edge !== undefined && isOwnLineERBTag(edge) && (gap === "glued" || gap === "space") ? "line" : gap

    return {
      doc: out.length === 1 ? out[0] : out,
      leadingSuffixes,
      empty: !hasParts,
      leadingGap: boundaryGap(gaps[leadingSuffixCount] ?? trailing, items[leadingSuffixCount]),
      trailingGap: boundaryGap(trailing, items[items.length - 1]),
      singleFillRun: fillRunCount === 1 && nonFillParts === 0,
    }
  }

  // --- Node dispatch ---

  lowerNode(node: Node): Doc {
    if (isNode(node, HTMLElementNode)) return this.lowerElement(node)
    if (isNode(node, HTMLTextNode)) return this.lowerText(node)
    if (isNode(node, HTMLOpenTagNode)) return this.lowerOpenTag(node)
    if (isNode(node, HTMLCloseTagNode)) return literalText(IdentityPrinter.print(node))
    if (isNode(node, HTMLOmittedCloseTagNode) || isNode(node, HTMLVirtualCloseTagNode)) return ""
    if (isNode(node, HTMLAttributeNode)) return this.lowerAttribute(node, this.currentTagName)
    if (isNode(node, HTMLCommentNode)) return this.lowerHTMLComment(node)
    if (isNode(node, HTMLDoctypeNode)) return literalText(IdentityPrinter.print(node))
    if (isNode(node, XMLDeclarationNode)) return literalText(IdentityPrinter.print(node))
    if (isNode(node, CDATANode)) return literalText(IdentityPrinter.print(node))
    if (isNode(node, HTMLConditionalElementNode)) return this.lowerConditionalElement(node)
    if (isNode(node, HTMLConditionalOpenTagNode)) return node.conditional ? this.lowerNode(node.conditional) : ""
    // Ruby reads `=begin`/`=end` only in column 0, so the tag is reproduced
    // as authored; `literalline` does not re-indent.
    if (isERBBlockCommentDelimiter(node)) return literalText(IdentityPrinter.print(node))
    if (isERBCommentNode(node) || isInlineRubyCommentNode(node)) return this.lowerERBComment(node as ERBCommentNode | ERBContentNode)
    if (isNode(node, ERBContentNode)) return this.erbTagDoc(node)
    if (isNode(node, ERBOpenTagNode)) return this.erbTagDoc(node)
    if (isNode(node, ERBEndNode)) return this.erbTagDoc(node)
    if (isNode(node, ERBYieldNode)) return this.erbTagDoc(node)
    if (isNode(node, ERBIfNode)) return this.lowerIf(node)
    if (isNode(node, ERBUnlessNode)) return this.lowerUnless(node)
    if (isNode(node, ERBBlockNode)) return this.lowerBlock(node)
    if (isNode(node, ERBRenderNode)) return this.lowerRender(node)
    if (isNode(node, ERBCaseNode) || isNode(node, ERBCaseMatchNode)) return this.lowerCase(node)
    if (isNode(node, ERBWhileNode) || isNode(node, ERBUntilNode) || isNode(node, ERBForNode)) return this.lowerLoop(node)
    if (isNode(node, ERBBeginNode)) return this.lowerBegin(node)
    if (isNode(node, ERBInNode)) return this.lowerClause(node, node.statements)
    if (isNode(node, ERBWhenNode)) return this.lowerClause(node, node.statements)

    return literalText(IdentityPrinter.print(node))
  }

  private lowerText(node: HTMLTextNode): Doc {
    const words = this.textWords(node)

    if (words.length === 0) return ""
    if (words.length === 1) return words[0]

    return fill(join(line, words))
  }

  // --- ERB tags ---

  private erbTagString(node: ERBTagLike, withFormatting = true): string {
    // A tag that both continues and closes a block (`<% else\n y\nend %>`)
    // parses as two nodes since #2632, each holding one delimiter. Supplying
    // the missing one prints them as the two tags the classic printer emits,
    // instead of running them together into a single tag.
    const open = node.tag_opening?.value ?? "<%"
    const close = node.tag_closing?.value ?? "%>"
    const content = node.content?.value ?? ""

    if (!withFormatting) return open + content + close

    const trimmed = content.trim()

    // An empty tag keeps one inner space: `<%%>` would parse as the ERB
    // literal-escape `<%%` (and is not a formatting fixpoint).
    if (!trimmed) return open + " " + close

    // A heredoc terminator must be alone on its line, so the closing tag goes
    // on the next one (#476, #2648).
    const suffix = endsWithHeredocTerminator(content) ? "\n" : " "

    return open + ` ${trimmed}${suffix}` + close
  }

  private erbTagDoc(node: ERBTagLike): Doc {
    // The second half of a tag split by #2632 carries no opening delimiter.
    // It is printed as a tag of its own, so it starts its own line.
    if (node.tag_opening === undefined || node.tag_opening === null) {
      return [hardline, this.erbTagDocInner(node)]
    }

    return this.erbTagDocInner(node)
  }

  private erbTagDocInner(node: ERBTagLike): Doc {
    const expanded = this.authorExpandedERBTag(node)

    if (expanded !== null) return expanded

    const content = node.content?.value ?? ""

    // A heredoc terminator must be alone on its line, so the closing tag goes
    // on the next one. Carrying that newline as a `hardline` instead of inside
    // literal text lets the engine indent `%>` to the tag's own level, which
    // is where the classic printer puts it.
    if (content.trim() && endsWithHeredocTerminator(content)) {
      const open = node.tag_opening?.value ?? "<%"
      const close = node.tag_closing?.value ?? "%>"

      return [literalText(`${open} ${content.trim()}`), hardline, close]
    }

    return literalText(this.erbTagString(node))
  }

  /**
   * A tag the author opened on a line of its own (`<%=` then the code on the
   * next line) keeps that shape, with the layout engine supplying the
   * indentation. Collapsing it onto one line is what upstream #2059 stopped
   * the classic printer doing.
   * @param node the ERB tag
   */
  private authorExpandedERBTag(node: ERBTagLike): Doc | null {
    const raw = node.content?.value ?? ""

    if (!/^[ \t]*\r?\n/.test(raw) || !raw.trim()) return null

    const open = node.tag_opening?.value ?? "<%"
    const close = node.tag_closing?.value ?? "%>"
    const lines = raw.replace(/^[ \t]*\r?\n/, "").replace(/\s+$/, "").split(/\r?\n/)
    const widths = lines.filter(line => line.trim()).map(line => line.match(/^[ \t]*/)![0].length)
    const dedent = widths.length > 0 ? Math.min(...widths) : 0
    const body = lines.map(line => line.slice(dedent))

    if (body.length === 1) return null

    return group([open, indent([hardline, join(hardline, body)]), hardline, close])
  }

  private lowerERBComment(node: ERBCommentNode | ERBContentNode): Doc {
    const content = node?.content?.value || ""

    if (!content.trim()) {
      return (node.tag_opening?.value || "<%#") + " " + (node.tag_closing?.value || "%>")
    }

    const result = formatERBCommentLines(
      node.tag_opening?.value || "<%#",
      content,
      node.tag_closing?.value || "%>",
    )

    if (result.type === "single-line") return result.text

    return [
      result.header,
      indent([hardline, join(hardline, result.contentLines)]),
      hardline,
      result.footer,
    ]
  }

  // --- Control flow ---

  /**
   * Map a boundary gap of an ERB body to a separator.
   *
   * A glued boundary lowers to plain concatenation, never `softline`: the
   * body's content is inline in the surrounding flow, so a newline there
   * would render as whitespace the source did not have (`…overflows<% end
   * %>!` must not become `…overflows\n<% end %>!`). In attribute position a
   * glued boundary instead needs a space, since the alternative is invalid
   * HTML.
   */
  private mapBoundaryGap(gap: GapKind, attributes = false): Doc {
    switch (gap) {
      case "glued": return attributes ? line : ""
      case "space": return line
      default: return hardline
    }
  }

  /**
   * A control-flow segment: opening tag, indented statements, positioned so
   * subsequent clause tags (elsif/else/end) sit at the tag's own level.
   * Attribute-position segments normalize glued boundaries to spaces, because
   * glued source would render invalid HTML around the attribute.
   */
  private controlFlowSegment(tag: Doc, statements: Node[], boundaries: Boundaries = {}): { parts: Doc[], trailingSeparator: Doc } {
    const attributes = statements.some(child => isNode(child, HTMLAttributeNode))
    const body = this.lowerChildren(statements, attributes ? "attributes" : "control-flow", { ...boundaries, openIsERBTag: true })

    if (body.empty) {
      return { parts: [tag, ...body.leadingSuffixes], trailingSeparator: this.mapBoundaryGap(body.trailingGap, attributes) }
    }

    return {
      parts: [tag, ...body.leadingSuffixes, indent([this.mapBoundaryGap(body.leadingGap, attributes), body.doc])],
      trailingSeparator: this.mapBoundaryGap(body.trailingGap, attributes),
    }
  }

  private lowerIf(node: ERBIfNode): Doc {
    const parts: Doc[] = []

    let current: ERBIfNode | ERBElseNode | null = node

    while (current) {
      const next: ERBIfNode | ERBElseNode | null = isNode(current, ERBIfNode) ? current.subsequent : null
      const segment = this.controlFlowSegment(this.erbTagDoc(current), current.statements, {
        openEnd: tagOpenEnd(current),
        closeStart: tagCloseStart(next ?? node.end_node),
      })

      parts.push(...segment.parts, segment.trailingSeparator)

      current = next
    }

    if (node.end_node) parts.push(this.erbTagDoc(node.end_node))

    return group(parts)
  }

  private lowerUnless(node: ERBUnlessNode): Doc {
    const parts: Doc[] = []
    const segment = this.controlFlowSegment(this.erbTagDoc(node), node.statements, {
      openEnd: tagOpenEnd(node),
      closeStart: tagCloseStart(node.else_clause ?? node.end_node),
    })

    parts.push(...segment.parts, segment.trailingSeparator)

    if (node.else_clause) {
      const elseSegment = this.controlFlowSegment(this.erbTagDoc(node.else_clause), node.else_clause.statements, {
        openEnd: tagOpenEnd(node.else_clause),
        closeStart: tagCloseStart(node.end_node),
      })

      parts.push(...elseSegment.parts, elseSegment.trailingSeparator)
    }

    if (node.end_node) parts.push(this.erbTagDoc(node.end_node))

    return group(parts)
  }

  private lowerBlock(node: ERBBlockNode | ERBRenderNode): Doc {
    const parts: Doc[] = []
    const body = this.lowerChildren(node.body, "element", {
      openEnd: tagOpenEnd(node),
      openIsERBTag: true,
      closeStart: tagCloseStart(node.rescue_clause ?? node.else_clause ?? node.ensure_clause ?? node.end_node),
    })

    parts.push(this.erbTagDoc(node), ...body.leadingSuffixes)

    if (!body.empty) {
      parts.push(indent([this.mapBoundaryGap(body.leadingGap), body.doc]))
    }

    parts.push(this.mapBoundaryGap(body.trailingGap))

    const clauses = [node.rescue_clause, node.else_clause, node.ensure_clause].filter(Boolean) as (ERBRescueNode | ERBElseNode | ERBEnsureNode)[]

    clauses.forEach((clause, index) => {
      const nextTag = (clauses[index + 1] ?? node.end_node) as ERBTagLike | null
      const chain = this.lowerClauseChain(clause, nextTag)

      parts.push(chain.parts, chain.trailingSeparator)
    })

    if (node.end_node) parts.push(this.erbTagDoc(node.end_node))

    return group(parts, { breakParent: true })
  }

  private lowerRender(node: ERBRenderNode): Doc {
    if (!node.end_node) return this.erbTagDoc(node)

    return this.lowerBlock(node)
  }

  /** rescue chains: each clause tag at parent level with indented statements. */
  /**
   * Lower a rescue/else/ensure chain. `nextTag` is whatever follows the chain
   * (the next clause or `<% end %>`), so the separator before it comes from
   * the source gap instead of being forced to a newline.
   */
  private lowerClauseChain(clause: ERBRescueNode | ERBElseNode | ERBEnsureNode, nextTag: ERBTagLike | null): { parts: Doc[], trailingSeparator: Doc } {
    const parts: Doc[] = []

    let current: Node | null = clause
    let trailingSeparator: Doc = hardline

    while (current) {
      const statements: Node[] = (current as ERBRescueNode).statements ?? []
      const next: Node | null = isNode(current, ERBRescueNode) ? current.subsequent : null
      const segment = this.controlFlowSegment(this.erbTagDoc(current as unknown as ERBTagLike), statements, {
        openEnd: tagOpenEnd(current as unknown as ERBTagLike),
        closeStart: tagCloseStart((next as unknown as ERBTagLike) ?? nextTag),
      })

      parts.push(...segment.parts)
      trailingSeparator = segment.trailingSeparator

      if (next) parts.push(segment.trailingSeparator)

      current = next
    }

    return { parts, trailingSeparator }
  }

  private lowerClause(node: ERBWhenNode | ERBInNode, statements: Node[]): Doc {
    const segment = this.controlFlowSegment(this.erbTagDoc(node), statements, { openEnd: tagOpenEnd(node) })

    return segment.parts
  }

  private lowerCase(node: ERBCaseNode | ERBCaseMatchNode): Doc {
    const parts: Doc[] = [this.erbTagDoc(node)]

    const clauses: { tag: ERBTagLike, statements: Node[] }[] = []

    for (const condition of node.conditions) {
      const clause = condition as unknown as { statements?: Node[] } & ERBTagLike

      clauses.push({ tag: clause, statements: clause.statements ?? [] })
    }

    if (node.else_clause) {
      clauses.push({ tag: node.else_clause, statements: node.else_clause.statements })
    }

    const firstBoundary = (clauses[0]?.tag ?? node.end_node) as ERBTagLike | null
    const lead = this.lowerChildren(node.children, "control-flow", {
      openEnd: tagOpenEnd(node),
      openIsERBTag: true,
      closeStart: tagCloseStart(firstBoundary),
    })

    parts.push(...lead.leadingSuffixes)

    if (!lead.empty) {
      parts.push(indent([this.mapBoundaryGap(lead.leadingGap), lead.doc]))
    }

    parts.push(this.mapBoundaryGap(lead.trailingGap))

    clauses.forEach((clause, index) => {
      const next = (clauses[index + 1]?.tag ?? node.end_node) as ERBTagLike | null
      const segment = this.controlFlowSegment(this.erbTagDoc(clause.tag), clause.statements, {
        openEnd: tagOpenEnd(clause.tag),
        closeStart: tagCloseStart(next),
      })

      parts.push(...segment.parts, segment.trailingSeparator)
    })

    if (node.end_node) parts.push(this.erbTagDoc(node.end_node))

    return group(parts)
  }

  private lowerLoop(node: ERBWhileNode | ERBUntilNode | ERBForNode): Doc {
    const parts: Doc[] = []
    const segment = this.controlFlowSegment(this.erbTagDoc(node), node.statements, {
      openEnd: tagOpenEnd(node),
      closeStart: tagCloseStart(node.end_node),
    })

    parts.push(...segment.parts, segment.trailingSeparator)

    if (node.end_node) parts.push(this.erbTagDoc(node.end_node))

    return group(parts)
  }

  private lowerBegin(node: ERBBeginNode): Doc {
    const parts: Doc[] = []
    const segment = this.controlFlowSegment(this.erbTagDoc(node), node.statements, {
      openEnd: tagOpenEnd(node),
      closeStart: tagCloseStart(node.rescue_clause ?? node.else_clause ?? node.ensure_clause ?? node.end_node),
    })

    parts.push(...segment.parts, segment.trailingSeparator)

    const clauses = [node.rescue_clause, node.else_clause, node.ensure_clause].filter(Boolean) as (ERBRescueNode | ERBElseNode | ERBEnsureNode)[]

    clauses.forEach((clause, index) => {
      const nextTag = (clauses[index + 1] ?? node.end_node) as ERBTagLike | null
      const chain = this.lowerClauseChain(clause, nextTag)

      parts.push(chain.parts, chain.trailingSeparator)
    })

    if (node.end_node) parts.push(this.erbTagDoc(node.end_node))

    return group(parts)
  }

  // --- Elements ---

  private lowerElement(node: HTMLElementNode): Doc {
    const tagName = getTagName(node)

    this.tagNameStack.push(tagName)

    try {
      const directiveBody = this.options.preservedBodies?.get(node)

      this.openTagKeptVerbatim = directiveBody !== undefined

      const openDoc = node.open_tag ? this.lowerNode(node.open_tag) : ""

      this.openTagKeptVerbatim = false

      const closeDoc = node.close_tag ? this.lowerNode(node.close_tag) : ""

      if (node.is_void && !node.close_tag) return openDoc

      if (directiveBody !== undefined) {
        const flatOpen = this.renderFlat(openDoc)
        const open = flatOpen !== null && flatOpen.length <= this.options.maxLineLength ? flatOpen : openDoc

        return [open, widthExempt(literalText(directiveBody)), closeDoc]
      }

      if (isContentPreserving(node)) {
        // Keep the open tag flat when it fits on its own (breaking next to
        // preserved content is fragile); a genuinely over-long tag still
        // wraps, like the current formatter's script/style tags.
        const preservedBody = this.lowerPreservedBody(node.body)
        const flatOpen = this.renderFlat(openDoc)
        const firstBodyLine = this.preservedFirstLine(node.body)
        const openTag = node.open_tag
        const attributeCount = openTag && isNode(openTag, HTMLOpenTagNode)
          ? openTag.children.filter((child: Node) => isNode(child, HTMLAttributeNode)).length
          : 0
        const widthBudget = attributeCount > 1 ? firstBodyLine : 0
        const open = flatOpen !== null && flatOpen.length + widthBudget <= this.options.maxLineLength ? flatOpen : openDoc

        return [open, preservedBody, closeDoc]
      }

      const body = this.lowerChildren(node.body, "element", {
        openEnd: node.open_tag?.location?.end,
        closeStart: node.close_tag?.location?.start,
        parent: node,
      })

      if (body.empty) {
        return [openDoc, ...body.leadingSuffixes, closeDoc]
      }

      const inline = isInlineElement(tagName)

      const boundary = (gap: GapKind): Doc => {
        if (!inline) return softline

        // Whitespace-sensitive: a glued boundary of an inline element must
        // never break, because a newline there would add rendered whitespace.
        // An over-long line is the lesser evil (same trade-off as the current
        // formatter's inline rendering).
        return gap === "glued" ? "" : line
      }

      const authoredMultiline = node.open_tag && node.close_tag
        ? node.open_tag.location.end.line !== node.close_tag.location.start.line
        : !this.isSingleSourceLine(node)

      // Block-level child elements always put the parent body on its own
      // lines (matching the current formatter's element layout).
      const classified = classifyChildren(node.body, this.gapContext())
      const hasBlockChild = classified.items
        .some(child => isNode(child, HTMLElementNode) && !isInlineElement(getTagName(child)))

      // A body that is nothing but comments on their own lines keeps them
      // there, including inside an inline element where fitting would
      // otherwise collapse the whole thing onto one line.
      const onlyOwnLineComments = classified.items.length > 0
        && classified.items.every(child => isCommentNode(child))
        && breaksLine(body.leadingGap)
        && breaksLine(body.trailingGap)

      const hasControlFlowChild = classified.items.some(child => this.isControlFlowItem(child))

      const singleInlineChild = classified.items.length === 1
        && body.leadingGap === "glued"
        && body.trailingGap === "glued"
        && (this.isERBLeaf(classified.items[0])
          || (isNode(classified.items[0], HTMLElementNode) && isInlineElement(getTagName(classified.items[0]))))

      const collapseEligible = (body.singleFillRun && (body.leadingGap === "glued" || body.leadingGap === "space"))
        || singleInlineChild
      const forceBreak = (!inline && authoredMultiline && !collapseEligible)
        || (!inline && hasControlFlowChild)
        || hasBlockChild
        || onlyOwnLineComments

      return group([
        openDoc,
        ...body.leadingSuffixes,
        indent([boundary(body.leadingGap), body.doc]),
        boundary(body.trailingGap),
        closeDoc,
      ], { breakParent: forceBreak })
    } finally {
      this.tagNameStack.pop()
    }
  }

  private preservedFirstLine(body: Node[]): number {
    const source = body.map(child => this.preservedChildSource(child)).join("")
    const newline = source.indexOf("\n")

    return newline === -1 ? source.length : newline
  }

  private lowerPreservedBody(body: Node[]): Doc {
    return literalText(body.map(child => this.preservedChildSource(child)).join(""))
  }

  /**
   * Source for one child of a content-preserving element. The classic printer
   * normalizes a nested element's own tags, so `class='x'` becomes
   * `class="x"`, and leaves everything between them exactly as authored. Text
   * is verbatim at every depth, which is the whole point of the context.
   * @param node the child to render
   */
  private preservedChildSource(node: Node): string {
    if (!isNode(node, HTMLElementNode)) return IdentityPrinter.print(node)

    const flat = { indentWidth: this.options.indentWidth, maxLineLength: Number.MAX_SAFE_INTEGER }
    const open = node.open_tag ? printDocToString(this.lowerNode(node.open_tag), flat) : ""
    const close = node.close_tag ? printDocToString(this.lowerNode(node.close_tag), flat) : ""
    const inner = node.body.map(child => this.preservedChildSource(child)).join("")

    return open + inner + close
  }

  private lowerConditionalElement(node: HTMLConditionalElementNode): Doc {
    const parts: Doc[] = []

    if (node.open_conditional) parts.push(this.lowerNode(node.open_conditional))

    const body = this.lowerChildren(node.body, "element", {
      openEnd: node.open_tag?.location?.end,
      closeStart: node.close_tag?.location?.start,
    })

    if (!body.empty) {
      parts.push(indent([hardline, hardline, body.doc]), hardline, hardline)
    } else {
      parts.push(hardline)
    }

    if (node.close_conditional) parts.push(this.lowerNode(node.close_conditional))

    return group(parts, { breakParent: true })
  }

  // --- Open tags and attributes ---

  private lowerOpenTag(node: HTMLOpenTagNode): Doc {
    const tagName = getTagName(node)
    const selfClosing = node.tag_closing?.value === "/>"
    const significant = classifyChildren(node.children, this.gapContext()).items

    if (significant.length === 0) {
      return `<${tagName}${selfClosing ? " />" : ">"}`
    }

    if (keepsOpenTagOnOneLine(significant)) {
      const attrs = significant.map(child => this.lowerNode(child))

      return [`<${tagName}`, " ", ...attrs, selfClosing ? " />" : ">"]
    }

    const parts: Doc[][] = []
    const leadingSuffixes: Doc[] = []

    for (const child of significant) {
      // herb:disable comments in the open tag stay on the line of what they
      // annotate (the preceding attribute, or the tag itself), so the
      // directive keeps applying to that output line when the tag breaks.
      if (isHerbDisableComment(child) && !this.openTagKeptVerbatim) {
        const suffix = lineSuffix(" " + IdentityPrinter.print(child).trim())

        if (parts.length === 0) {
          leadingSuffixes.push(suffix)
        } else {
          parts[parts.length - 1].push(suffix)
        }

        continue
      }

      if (isNode(child, HTMLAttributeNode)) {
        parts.push([this.lowerAttribute(child, tagName)])
      } else {
        parts.push([this.lowerNode(child)])
      }
    }

    if (parts.length === 0) {
      return [`<${tagName}`, ...leadingSuffixes, selfClosing ? " />" : ">"]
    }

    return group([
      `<${tagName}`,
      ...leadingSuffixes,
      indent([line, join(line, parts)]),
      selfClosing ? [line, "/>"] : [softline, ">"],
    ], { measureAlone: true })
  }

  private lowerAttribute(attr: HTMLAttributeNode, tagName: string): Doc {
    const name = attr.name ? getCombinedAttributeName(attr.name) : ""
    const equals = attr.equals?.value ?? ""

    if (!isNode(attr.value, HTMLAttributeValueNode)) {
      return name + equals
    }

    const valueNode = attr.value
    const isTokenList = TOKEN_LIST_ATTRIBUTES.has(name)

    let openQuote = valueNode.open_quote?.value ?? ""
    let closeQuote = valueNode.close_quote?.value ?? ""
    let htmlText = ""

    const content = valueNode.children.map((child: Node) => {
      if (isNode(child, HTMLTextNode) || isNode(child, LiteralNode)) {
        htmlText += child.content

        return child.content
      }

      if (isERBTagNode(child)) {
        return this.erbTagString(child)
      }

      const printed = IdentityPrinter.print(child)

      if (isTokenList) {
        return printed.replace(/%>([^<\s])/g, "%> $1").replace(/([^>\s])<%/g, "$1 <%")
      }

      return printed
    }).join("")

    if (openQuote === "" && closeQuote === "") {
      openQuote = '"'
      closeQuote = '"'
    } else if (openQuote === "'" && closeQuote === "'" && !htmlText.includes('"')) {
      openQuote = '"'
      closeQuote = '"'
    }

    const globalFormattable = FORMATTABLE_ATTRIBUTES["*"] ?? []
    const tagFormattable = FORMATTABLE_ATTRIBUTES[tagName.toLowerCase()] ?? []
    const formattable = globalFormattable.includes(name) || tagFormattable.includes(name)

    if (formattable) {
      const normalized = content.replace(ANY_WHITESPACE, " ").trim()

      if (name === "class" && !ERB_VALUE.test(normalized)) {
        // A long class value authored across several lines keeps its
        // authored line structure (matches the current formatter).
        if (/\r?\n/.test(content) && normalized.length > 80) {
          const lines = content.split(/\r?\n/).map(valueLine => valueLine.trim()).filter(Boolean)

          if (lines.length > 1) {
            return [name, equals, group([openQuote, indent([hardline, join(hardline, lines)]), hardline, closeQuote])]
          }
        }

        const tokens = normalized.split(" ").filter(Boolean)

        if (tokens.length > 1) {
          return [name, equals, group([openQuote, indent([softline, fill(join(line, tokens))]), softline, closeQuote])]
        }
      }

      return [name, equals, openQuote, normalized, closeQuote]
    }

    return [name, equals, openQuote, literalText(content), closeQuote]
  }

  // --- Comments ---

  /**
   * A multi-line comment body is lowered as a real Doc, not as literal text,
   * so the layout engine supplies its base indentation and a nested comment
   * stays aligned with its own `<!--`. Only the body's *relative* indentation
   * is baked in, as leading spaces on each line.
   *
   * The classic printer solves the same problem by threading the enclosing
   * indentation into `formatHTMLCommentInner` as a string (upstream #1998).
   * That is not available here, because lowering cannot know how deep layout
   * will place the node, and it is why literal text is the wrong carrier.
   * `literalline` exists precisely to suppress re-indentation.
   */
  private lowerHTMLComment(node: HTMLCommentNode): Doc {
    const open = node.comment_start?.value ?? ""
    const close = node.comment_end?.value ?? ""
    const rawInner = node.children && node.children.length > 0
      ? extractHTMLCommentContent(node.children)
      : ""

    if (rawInner.trim() === "") return `${open}${close}`

    const trimmedInner = rawInner.trim()

    // An IE conditional comment guards real markup; it is copied verbatim
    // instead of being treated as a body we may re-indent. The
    // downlevel-revealed form (`<!--[if !mso]><!-->` … `<!--<![endif]-->`) parses as two
    // comments, one per half, so either end alone is enough.
    if (trimmedInner.startsWith("[if ") || trimmedInner.endsWith("<![endif]")) {
      return literalText(open + rawInner + close)
    }

    // Directive comments other tools read (`email_off`, `#include`, `googleoff`,
    // …) only work exactly as authored, so the body keeps its own spacing.
    // Shares the pattern list with the classic printer (upstream #2985).
    if (isVerbatimHTMLComment(rawInner)) {
      return literalText(open + rawInner + close)
    }

    if (!rawInner.includes("\n")) return `${open} ${trimmedInner} ${close}`

    const { lines, closeOnOwnLine } = htmlCommentBody(rawInner)

    if (lines.length === 0) return `${open} ${trimmedInner} ${close}`

    return [
      open,
      indent([hardline, join(hardline, lines)]),
      ...(closeOnOwnLine ? [hardline] : []),
      close,
    ]
  }
}

/**
 * Spike entry point: format a parsed document with the Doc-IR pipeline.
 * Pass the original source in `options.source` for exact gap classification.
 */
export function printWithDocIR(node: DocumentNode, options: LowerOptions): string {
  const lowerer = new Lowerer(options)
  const doc = lowerer.lowerDocument(node)

  return printDocToString(doc, { indentWidth: options.indentWidth, maxLineLength: options.maxLineLength })
}
