import { CHARACTER_REFERENCE_PATTERN, PrismVisitor, Visitor, Location, isPrismNodeType, isPositionEqual, hasDynamicOutput, getValidatableStaticContent, getAttributeName, getNamedCharacterReference, getStaticAttributeValue, hasStaticAttributeValue, hasDynamicAttributeName, getCombinedAttributeNameString, getAttributeValueNodes, getAttributeValue, getTagLocalName, forEachAttribute, getAttribute, findAttributeByName, hasAttribute, isERBOpenTagNode, isERBOutputNode, isLiteralNode, isRubyLiteralNode, isHTMLElementNode, isHTMLOpenTagNode, isHTMLConditionalOpenTagNode, isHTMLAttributeNode, isWhitespaceNode, isCommentNode, isHTMLCloseTagNode, isERBIfNode, isERBElseNode, isERBUnlessNode, getAttributes, Position, SourceOffsets } from "@herb-tools/core"
import { ancestorVerdict, closestAncestor, EMPTY_CHAIN, projectRelativePath } from "@herb-tools/analysis"

import type { ERBOpenTagNode, HTMLAttributeNameNode, HTMLAttributeNode, HTMLElementNode, HTMLOpenTagNode, LexResult, PrismLocation, Token, Node, PrismNode } from "@herb-tools/core"
import type { AncestorChain, PartialDeclaration, Verdict, PartialContext, StaticAttributeMap } from "@herb-tools/analysis"

import { DEFAULT_LINT_CONTEXT } from "../types.js"
import { isStoredBlockCall } from "./prism-rule-utils.js"
import { staticAncestorAttributes } from "@herb-tools/analysis"

import type * as Nodes from "@herb-tools/core"
import type { DiagnosticTag } from "@herb-tools/core"
import type { UnboundLintOffense, LintContext, LintSeverity, BaseAutofixContext } from "../types.js"

export enum ControlFlowType {
  CONDITIONAL,
  LOOP
}

const DETACHED_BLOCK_HELPERS = new Set(["content_for", "javascript_tag"])
const JAVASCRIPT_TAG_HELPER = new Set(["javascript_tag"])


const NATIVELY_KEYBOARD_FOCUSABLE_ELEMENTS = new Set([
  "button",
  "input",
  "select",
  "summary",
  "textarea",
])

const DISABLEABLE_ELEMENTS = new Set(["button", "input", "select", "textarea"])

/**
 * Whether an HTML element can be reached through sequential keyboard navigation.
 *
 * This deliberately excludes elements with a negative `tabindex`, even though
 * scripts can still focus them, because callers use it to detect keyboard-focus
 * accessibility problems.
 */
export function isKeyboardFocusableElement(node: HTMLElementNode | HTMLOpenTagNode): boolean {
  const tagName = getTagLocalName(node)
  if (!tagName) return false

  if (DISABLEABLE_ELEMENTS.has(tagName) && hasAttribute(node, "disabled")) return false
  if (tagName === "input" && getStaticAttributeValue(node, "type")?.toLowerCase() === "hidden") return false

  const tabindexAttribute = getAttribute(node, "tabindex")
  const tabindexValue = getStaticAttributeValue(tabindexAttribute)
  const tabindex = tabindexValue === null || tabindexValue.trim() === "" ? null : Number.parseInt(tabindexValue, 10)

  if (tabindexAttribute && tabindex !== null && !Number.isNaN(tabindex)) {
    return tabindex >= 0
  }

  if (tagName === "a") return hasAttribute(node, "href")

  return NATIVELY_KEYBOARD_FOCUSABLE_ELEMENTS.has(tagName)
}

/**
 * Whether an ERB block opens with a call to one of the given helpers.
 *
 * A block node's content is its opening statement, so the helper being called
 * is the leading identifier. Anchoring there keeps `my_content_for` and
 * `helper.content_for` out without needing to guard the boundaries.
 */
function blockOpensWith(node: Nodes.ERBBlockNode, helpers: Set<string>): boolean {
  const [call] = (node.content?.value ?? "").trim().split(/[\s(]/, 1)

  return helpers.has(call)
}

/**
 * Whether an ERB block is a `javascript_tag ... do` block whose body Action
 * View renders inside a `<script>` element. Blocks whose top-level `type`
 * option is `"text/html"` are excluded, matching how
 * `<script type="text/html">` templates are treated. Reading the option needs
 * the block's Prism node, so rules using this should enable `prism_nodes`.
 */
export function isJavaScriptTagBlock(node: Nodes.ERBBlockNode): boolean {
  if (!blockOpensWith(node, JAVASCRIPT_TAG_HELPER)) return false

  return javaScriptTagTypeOption(node.prismNode)?.toLowerCase() !== "text/html"
}

/**
 * The nodes of a `javascript_tag` block that end up inside the `<script>`
 * element: its body and the statements of its `rescue`, `else` and `ensure`
 * clauses.
 */
export function javaScriptTagBlockContent(node: Nodes.ERBBlockNode): Node[] {
  const nodes = [...node.body]

  for (let rescue = node.rescue_clause; rescue; rescue = rescue.subsequent) {
    nodes.push(...rescue.statements)
  }

  if (node.else_clause) nodes.push(...node.else_clause.statements)
  if (node.ensure_clause) nodes.push(...node.ensure_clause.statements)

  return nodes
}

const NON_HASH_LITERAL_NODE_TYPES = [
  "StringNode",
  "InterpolatedStringNode",
  "SymbolNode",
  "InterpolatedSymbolNode",
  "NilNode",
  "TrueNode",
  "FalseNode",
  "IntegerNode",
  "FloatNode",
] as const

class LeadingJavaScriptTagCallFinder extends PrismVisitor {
  public call: PrismNode | null = null

  constructor(private readonly startOffset: number) {
    super()
  }

  visitCallNode(node: PrismNode): void {
    if (this.call) return

    if (!node.receiver && JAVASCRIPT_TAG_HELPER.has(node.name) && node.location.startOffset === this.startOffset) {
      this.call = node
      return
    }

    this.visitChildNodes(node)
  }
}

/**
 * The `javascript_tag` call that a block's Prism node starts with. Ruby after
 * the closing `end`, such as `end.html_safe`, `end if condition` or
 * `end || fallback`, wraps the call in other nodes, but the call still starts
 * where the outermost node does.
 */
function findJavaScriptTagCall(node: PrismNode | null | undefined): PrismNode | null {
  if (!node) return null

  const finder = new LeadingJavaScriptTagCallFinder(node.location.startOffset)
  finder.visit(node)

  return finder.call
}

/**
 * The static value of the top-level `type` option passed to a
 * `javascript_tag ... do` call, in any of the `type: "..."`,
 * `:type => "..."` or `"type" => "..."` forms. Options nested in another
 * hash, such as `data: { type: "..." }`, are ignored.
 *
 * With a block, Action View takes the options from the first argument when
 * it is a Hash, and from the second argument otherwise. So the first argument
 * is read when it is a hash literal and the second when the first is some
 * other literal; for anything else, such as a variable, the value is unknown.
 */
function javaScriptTagTypeOption(node: PrismNode | null): string | null {
  const call = findJavaScriptTagCall(node)
  if (!call) return null

  const args: PrismNode[] = call.arguments_?.arguments_ ?? []
  const [first, second] = args

  if (isHashArgument(first)) return hashTypeOption(first)

  if (first && NON_HASH_LITERAL_NODE_TYPES.some(type => isPrismNodeType(first, type)) && isHashArgument(second)) {
    return hashTypeOption(second)
  }

  return null
}

function isHashArgument(node: PrismNode | undefined): boolean {
  return !!node && (isPrismNodeType(node, "KeywordHashNode") || isPrismNodeType(node, "HashNode"))
}

/**
 * The static value of the `type` key in a hash literal. Elements are read in
 * order, as Ruby applies them: a later `type` wins, and a `**splat` or a key
 * that isn't a literal symbol or string after it could replace it, so the
 * value is unknown unless another `type` follows.
 */
function hashTypeOption(hash: PrismNode): string | null {
  let type: string | null = null

  for (const element of hash.elements) {
    if (isPrismNodeType(element, "AssocSplatNode")) {
      type = null
      continue
    }

    if (!isPrismNodeType(element, "AssocNode")) continue

    const key = element.key

    if (!isPrismNodeType(key, "SymbolNode") && !isPrismNodeType(key, "StringNode")) {
      type = null
      continue
    }

    if (key.unescaped?.value !== "type") continue

    type = isPrismNodeType(element.value, "StringNode") ? element.value.unescaped?.value ?? null : null
  }

  return type
}

/**
 * Base visitor class that provides common functionality for rule visitors
 */
export abstract class BaseRuleVisitor<TAutofixContext extends BaseAutofixContext = BaseAutofixContext> extends Visitor {
  public readonly offenses: UnboundLintOffense<TAutofixContext>[] = []
  protected ruleName: string
  protected context: LintContext

  constructor(ruleName: string, context?: Partial<LintContext>) {
    super()

    this.ruleName = ruleName
    this.context = { ...DEFAULT_LINT_CONTEXT, ...context }
  }

  /**
   * Helper method to create an unbound lint offense (without severity).
   * The Linter will bind severity based on the rule's config.
   */
  protected createOffense(message: string, location: Location, autofixContext?: TAutofixContext, severity?: LintSeverity, tags?: DiagnosticTag[]): UnboundLintOffense<TAutofixContext> {
    return {
      rule: this.ruleName,
      code: this.ruleName,
      source: "Herb Linter",
      message,
      location,
      autofixContext,
      severity,
      tags,
    }
  }

  /**
   * Helper method to add an offense to the offenses array
   */
  protected addOffense(message: string, location: Location, autofixContext?: TAutofixContext, severity?: LintSeverity, tags?: DiagnosticTag[]): void {
    this.offenses.push(this.createOffense(message, location, autofixContext, severity, tags))
  }

  /**
   * Like `addOffense`, but records the frames that explain the offense, so a
   * formatter can show why it applies. A chain with no frames is dropped, since
   * there would be nothing to render.
   */
  protected addOffenseWithChain(message: string, location: Location, chain: AncestorChain | null, autofixContext?: TAutofixContext, severity?: LintSeverity, tags?: DiagnosticTag[]): void {
    const offense = this.createOffense(message, location, autofixContext, severity, tags)

    this.offenses.push(chain && chain.frames.length > 0 ? { ...offense, renderedFrom: chain } : offense)
  }

  /**
   * A single frame pointing at a partial's `locals:` declaration, for offenses
   * that are an argument about a declaration in another file.
   */
  protected declarationChain(declaration: PartialDeclaration): AncestorChain | null {
    if (!declaration.location) return null

    return {
      tags: [],
      occurrences: 1,
      frames: [{ file: declaration.file, ancestors: [], via: "declaration", location: declaration.location }],
    }
  }

  /**
   * The file being linted, as the project-relative path the partial indexes are
   * keyed by.
   *
   * The CLI passes absolute file names, which resolve against neither index and
   * silently defeat relative partial name resolution, so anything looking a file
   * up in an index wants this rather than `context.fileName`.
   */
  protected get sourceFile(): string | undefined {
    const fileName = this.context.fileName
    if (!fileName) return undefined

    return projectRelativePath(fileName, this.context.projectPath)
  }
}

/**
 * Mixin that adds control flow tracking capabilities to rule visitors
 * This allows rules to track state across different control flow structures
 * like if/else branches, loops, etc.
 *
 * @template TAutofixContext - Type for autofix context (node + custom data)
 * @template TControlFlowState - Type for state passed between onEnterControlFlow and onExitControlFlow
 * @template TBranchState - Type for state passed between onEnterBranch and onExitBranch
 */
export abstract class ControlFlowTrackingVisitor<TAutofixContext extends BaseAutofixContext = BaseAutofixContext, TControlFlowState = any, TBranchState = any> extends BaseRuleVisitor<TAutofixContext> {
  protected isInControlFlow: boolean = false
  protected currentControlFlowType: ControlFlowType | null = null

  /**
   * Handle visiting a control flow node with proper scope management
   */
  protected handleControlFlowNode(_node: Node, controlFlowType: ControlFlowType, visitChildren: () => void): void {
    const wasInControlFlow = this.isInControlFlow
    const previousControlFlowType = this.currentControlFlowType

    this.isInControlFlow = true
    this.currentControlFlowType = controlFlowType

    const stateToRestore = this.onEnterControlFlow(controlFlowType, wasInControlFlow)

    visitChildren()

    this.onExitControlFlow(controlFlowType, wasInControlFlow, stateToRestore)

    this.isInControlFlow = wasInControlFlow
    this.currentControlFlowType = previousControlFlowType
  }

  /**
   * Handle visiting a branch node (like else, when) with proper scope management
   */
  protected startNewBranch(visitChildren: () => void): void {
    const stateToRestore = this.onEnterBranch()

    visitChildren()

    this.onExitBranch(stateToRestore)
  }

  visitERBIfNode(node: Nodes.ERBIfNode): void {
    this.handleControlFlowNode(node, ControlFlowType.CONDITIONAL, () => super.visitERBIfNode(node))
  }

  visitERBUnlessNode(node: Nodes.ERBUnlessNode): void {
    this.handleControlFlowNode(node, ControlFlowType.CONDITIONAL, () => super.visitERBUnlessNode(node))
  }

  visitERBCaseNode(node: Nodes.ERBCaseNode): void {
    this.handleControlFlowNode(node, ControlFlowType.CONDITIONAL, () => super.visitERBCaseNode(node))
  }

  visitERBCaseMatchNode(node: Nodes.ERBCaseMatchNode): void {
    this.handleControlFlowNode(node, ControlFlowType.CONDITIONAL, () => super.visitERBCaseMatchNode(node))
  }

  visitERBWhileNode(node: Nodes.ERBWhileNode): void {
    this.handleControlFlowNode(node, ControlFlowType.LOOP, () => super.visitERBWhileNode(node))
  }

  visitERBForNode(node: Nodes.ERBForNode): void {
    this.handleControlFlowNode(node, ControlFlowType.LOOP, () => super.visitERBForNode(node))
  }

  visitERBUntilNode(node: Nodes.ERBUntilNode): void {
    this.handleControlFlowNode(node, ControlFlowType.LOOP, () => super.visitERBUntilNode(node))
  }

  visitERBBlockNode(node: Nodes.ERBBlockNode): void {
    this.handleControlFlowNode(node, ControlFlowType.CONDITIONAL, () => super.visitERBBlockNode(node))
  }

  visitERBIterationBlockNode(node: Nodes.ERBIterationBlockNode): void {
    this.handleControlFlowNode(node, ControlFlowType.LOOP, () => super.visitERBIterationBlockNode(node))
  }

  visitERBElseNode(node: Nodes.ERBElseNode): void {
    this.startNewBranch(() => super.visitERBElseNode(node))
  }

  visitERBWhenNode(node: Nodes.ERBWhenNode): void {
    this.startNewBranch(() => super.visitERBWhenNode(node))
  }

  protected abstract onEnterControlFlow(controlFlowType: ControlFlowType, wasAlreadyInControlFlow: boolean): TControlFlowState
  protected abstract onExitControlFlow(controlFlowType: ControlFlowType, wasAlreadyInControlFlow: boolean, stateToRestore: TControlFlowState): void
  protected abstract onEnterBranch(): TBranchState
  protected abstract onExitBranch(stateToRestore: TBranchState): void
}


/**
 * Mixin that tracks the current HTML element stack during AST traversal.
 * Provides convenient access to the current element, tag name, parent element,
 * and ancestry checks.
 *
 * Useful for rules that need element context when visiting child nodes
 * (e.g., checking attributes in the context of their parent element).
 *
 * @template TAutofixContext - Type for autofix context (node + custom data)
 */
export abstract class ElementStackVisitor<TAutofixContext extends BaseAutofixContext = BaseAutofixContext> extends BaseRuleVisitor<TAutofixContext> {
  private elementStack: HTMLElementNode[] = []
  private detachedBlockDepth = 0

  visitHTMLElementNode(node: HTMLElementNode): void {
    this.elementStack.push(node)
    super.visitHTMLElementNode(node)
    this.elementStack.pop()
  }

  visitERBBlockNode(node: Nodes.ERBBlockNode): void {
    const isDetached = blockOpensWith(node, DETACHED_BLOCK_HELPERS)
    if (isDetached) this.detachedBlockDepth++

    super.visitERBBlockNode(node)

    if (isDetached) this.detachedBlockDepth--
  }

  /**
   * The current HTML element being visited, or null if not inside an element.
   */
  protected get currentElement(): HTMLElementNode | null {
    return this.elementStack.at(-1) ?? null
  }

  /**
   * The tag name of the current HTML element, or null if not inside an element.
   */
  protected get currentTagName(): string | null {
    const element = this.currentElement
    return element ? getTagLocalName(element) : null
  }

  /**
   * The parent HTML element (one level up), or null if at the top level.
   */
  protected get parentElement(): HTMLElementNode | null {
    return this.elementStack.at(-2) ?? null
  }

  /**
   * The tag name of the parent HTML element, or null if at the top level.
   */
  protected get parentTagName(): string | null {
    const element = this.parentElement
    return element ? getTagLocalName(element) : null
  }

  /**
   * Checks if the current traversal position is inside an element with any of the given tag names.
   */
  protected isInsideElement(...tagNames: string[]): boolean {
    return this.elementStack.some(element => {
      const name = getTagLocalName(element)
      return name !== null && tagNames.includes(name)
    })
  }

  /**
   * Whether the current position sits inside a block whose contents render
   * somewhere else, such as `content_for`. The surrounding markup says nothing
   * about where these nodes end up.
   */
  protected get isInsideDetachedBlock(): boolean {
    return this.detachedBlockDepth > 0
  }

  /**
   * All ancestor HTML elements, from outermost to innermost.
   */
  protected get ancestors(): readonly HTMLElementNode[] {
    return this.elementStack
  }

  /**
   * The tag names of all ancestor HTML elements, from outermost to innermost.
   */
  protected get ancestorTagNames(): string[] {
    return this.elementStack.map(element => getTagLocalName(element)).filter((name): name is string => name !== null)
  }

  /**
   * Selected static attributes for each local ancestor, aligned with `ancestorTagNames`.
   */
  protected get ancestorAttributes(): StaticAttributeMap[] {
    return this.elementStack.flatMap(element => {
      if (getTagLocalName(element) === null) return []
      return [staticAncestorAttributes(element)]
    })
  }

  /**
   * Like `isInsideElement`, but also considers the ancestors this file renders
   * into at every call site, so a partial can be judged by the context its
   * callers place it in.
   *
   * Returns `mixed` when the call sites disagree and `unknown` when there is
   * not enough information to tell, both of which rules should stay silent on.
   */
  protected isInsideElementAcrossCallers(...tagNames: string[]): Verdict {
    return ancestorVerdict(this.renderedContext, this.ancestorTagNames, ...tagNames)
  }

  /**
   * Like `isInsideElementAcrossCallers`, but ignores the local element stack.
   *
   * For rules that already check the current file themselves, so the two
   * checks don't report the same nesting twice.
   */
  protected isRenderedInsideElement(...tagNames: string[]): Verdict {
    return ancestorVerdict(this.renderedContext, [], ...tagNames)
  }

  /**
   * The innermost ancestor matching one of the given tags, across the local
   * element stack and the ancestors this file renders into.
   */
  protected closestElementAcrossCallers(...tagNames: string[]): string | null {
    return closestAncestor(this.renderedContext, this.ancestorTagNames, ...tagNames)
  }

  /**
   * The innermost matching ancestor from the callers alone, ignoring the local
   * element stack.
   */
  protected closestRenderedElement(...tagNames: string[]): string | null {
    return closestAncestor(this.renderedContext, [], ...tagNames)
  }

  /**
   * The first resolved chain that nests this file inside one of the given tags.
   *
   * Useful for a `mixed` verdict, where only some call sites are at fault and
   * the report needs to name one of them.
   */
  protected renderedChainInside(...tagNames: string[]): AncestorChain | null {
    return this.renderedContext.chains.find(chain => chain.tags.some(tag => tagNames.includes(tag))) ?? null
  }

  /**
   * Judges every resolved chain with a predicate over the full ancestor list,
   * for rules whose question is more than "inside this tag".
   *
   * `isInsideElementAcrossCallers` answers one tag at a time, which cannot
   * express a condition like "inside `<body>` but not inside `<head>`" once the
   * call sites disagree, because each half comes back `mixed` on its own even
   * though individual chains give a clear answer.
   *
   * Returns an offending chain alongside the verdict, so a `mixed` report can
   * point at a call site that is actually at fault.
   */
  protected placementAcrossCallers(misplaced: (ancestors: string[], attributes: StaticAttributeMap[]) => boolean): { verdict: Verdict, chain: AncestorChain | null } {
    const { chains } = this.renderedContext
    const local = this.ancestorTagNames

    if (chains.length === 0) return { verdict: "unknown", chain: null }

    const localAttributes = this.ancestorAttributes
    const offending = chains.filter(chain => misplaced(
      [...chain.tags, ...local],
      [...(chain.attributes ?? chain.tags.map(() => ({}))), ...localAttributes],
    ))

    if (offending.length === chains.length) return { verdict: "always", chain: offending[0] }
    if (offending.length > 0) return { verdict: "mixed", chain: offending[0] }

    return { verdict: "never", chain: null }
  }

  /**
   * Like `addOffense`, but records the call chain that put this file where it
   * is, so a formatter can show why the offense applies.
   *
   * Defaults to the first resolved chain. Pass one explicitly when only some
   * call sites are at fault, so the report points at one that is.
   *
   * Nothing is recorded for a file judged on its own contents, which is what a
   * whole document and a `content_for` body both are.
   */
  protected addOffenseWithCallChain(message: string, location: Location, chain: AncestorChain | null = this.renderedContext.chains[0] ?? null, autofixContext?: TAutofixContext, severity?: LintSeverity, tags?: DiagnosticTag[]): void {
    this.addOffenseWithChain(message, location, chain, autofixContext, severity, tags)
  }

  /**
   * The ancestors this file renders into.
   *
   * A file that already contains its own `<html>`, `<head>` or `<body>` is a
   * whole document, so its own element stack is the entire truth and no caller
   * lookup is needed.
   */
  private get renderedContext(): PartialContext {
    if (this.isInsideElement("html", "head", "body")) return { chains: [EMPTY_CHAIN], resolved: true }

    if (this.detachedBlockDepth > 0) return { chains: [], resolved: false }

    const callers = this.context.partialCallers
    const fileName = this.sourceFile

    if (!callers || !fileName) return { chains: [], resolved: false }

    return callers.contextOf(fileName)
  }

  /**
   * The current nesting depth (number of ancestor HTML elements).
   */
  protected get elementDepth(): number {
    return this.elementStack.length
  }
}

/**
 * Common HTML element categorization
 */
export const HTML_BLOCK_ELEMENTS = new Set([
  "address", "article", "aside", "blockquote", "canvas", "dd", "div", "dl",
  "dt", "fieldset", "figcaption", "figure", "footer", "form", "h1", "h2",
  "h3", "h4", "h5", "h6", "header", "hr", "li", "main", "nav", "noscript",
  "ol", "p", "pre", "section", "table", "tfoot", "ul", "video"
])

export { HTML_BOOLEAN_ATTRIBUTES, isBooleanAttribute } from "@herb-tools/core"
export { HTML_INLINE_ELEMENTS, isInlineElement } from "@herb-tools/core"
export { HTML_ELEMENTS, HTML_ELEMENT_NAMES, HTML_VOID_ELEMENTS, HTML_DEPRECATED_ELEMENTS, isKnownHTMLElement, isVoidElement, isDeprecatedElement, isCustomElement } from "@herb-tools/core"

export const HEADING_TAGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"])

/**
 * SVG elements that use camelCase naming
 */
export const SVG_CAMEL_CASE_ELEMENTS = new Set([
  "animateMotion",
  "animateTransform",
  "clipPath",
  "feBlend",
  "feColorMatrix",
  "feComponentTransfer",
  "feComposite",
  "feConvolveMatrix",
  "feDiffuseLighting",
  "feDisplacementMap",
  "feDistantLight",
  "feDropShadow",
  "feFlood",
  "feFuncA",
  "feFuncB",
  "feFuncG",
  "feFuncR",
  "feGaussianBlur",
  "feImage",
  "feMerge",
  "feMergeNode",
  "feMorphology",
  "feOffset",
  "fePointLight",
  "feSpecularLighting",
  "feSpotLight",
  "feTile",
  "feTurbulence",
  "foreignObject",
  "glyphRef",
  "linearGradient",
  "radialGradient",
  "textPath"
])

/**
 * Mapping from lowercase SVG element names to their correct camelCase versions
 * Generated dynamically from SVG_CAMEL_CASE_ELEMENTS
 */
export const SVG_LOWERCASE_TO_CAMELCASE = new Map(
  Array.from(SVG_CAMEL_CASE_ELEMENTS).map(element => [element.toLowerCase(), element])
)

/**
 * All known SVG elements (lowercase), including both camelCase and lowercase-only elements
 */
export const SVG_KNOWN_ELEMENTS = new Set([
  ...Array.from(SVG_CAMEL_CASE_ELEMENTS).map(element => element.toLowerCase()),
  "a", "animate", "circle", "defs", "desc", "ellipse", "g", "image", "line",
  "marker", "mask", "metadata", "path", "pattern", "polygon", "polyline",
  "rect", "stop", "switch", "symbol", "text", "title", "tspan", "use",
  "filter", "set", "style",
])

export function isKnownSVGElement(tagName: string): boolean {
  return SVG_KNOWN_ELEMENTS.has(tagName.toLowerCase())
}

/**
 * All known MathML elements
 */
export const MATHML_KNOWN_ELEMENTS = new Set([
  "annotation", "annotation-xml",
  "maction", "math", "menclose", "merror", "mfenced", "mfrac",
  "mglyph", "mi", "mlabeledtr", "mmultiscripts", "mn", "mo",
  "mover", "mpadded", "mphantom", "mprescripts", "mroot", "mrow",
  "ms", "mspace", "msqrt", "mstyle", "msub", "msubsup", "msup",
  "mtable", "mtd", "mtext", "mtr", "munder", "munderover",
  "none", "semantics",
])

export function isKnownMathMLElement(tagName: string): boolean {
  return MATHML_KNOWN_ELEMENTS.has(tagName.toLowerCase())
}

function decodeCodePoint(codePoint: number): string {
  if (codePoint === 0 || codePoint > 0x10ffff || (codePoint >= 0xd800 && codePoint <= 0xdfff)) {
    return String.fromCodePoint(0xfffd)
  }

  return String.fromCodePoint(codePoint)
}

/**
 * Replaces the character references in `text` with the characters they stand for.
 * Unknown named references are kept as written.
 */
export function decodeCharacterReferences(text: string): string {
  return text.replace(CHARACTER_REFERENCE_PATTERN, (reference: string, hex?: string, decimal?: string, name?: string) => {
    if (hex) return decodeCodePoint(parseInt(hex, 16))
    if (decimal) return decodeCodePoint(parseInt(decimal, 10))

    return (name && getNamedCharacterReference(name)?.characters) ?? reference
  })
}

/**
 * Decodes the character references in a static attribute value the way a browser does.
 * Values written through Action View tag helpers, including `tag.attributes`, are Ruby strings,
 * so they are returned as written. Their separator is `:` or `=>`, or a synthetic `=` positioned
 * at the start of the attribute. Values read from a rendered page are already decoded, and their
 * `=` is positioned the same way or has no location.
 */
export function decodeAttributeValue(value: string, attribute: HTMLAttributeNode): string {
  const { equals } = attribute

  if (equals?.value.trim() !== "=") return value
  if (!equals.location || isPositionEqual(equals.location.start, attribute.location.start)) return value

  return decodeCharacterReferences(value)
}

/**
 * Splits a `role` value into its tokens on ASCII whitespace, keeping their case.
 * @see https://html.spec.whatwg.org/multipage/common-microsyntaxes.html#space-separated-tokens
 */
export function getRoleTokens(value: string | null | undefined): string[] {
  if (!value) return []

  return value.split(/[\t\n\f\r ]+/).filter(token => token.length > 0)
}

/**
 * Lowercases ASCII letters only, the way browsers match `role` tokens.
 * @see https://infra.spec.whatwg.org/#ascii-lowercase
 */
export function asciiLowercase(value: string): string {
  return value.replace(/[A-Z]/g, letter => letter.toLowerCase())
}

export const VALID_ARIA_ROLES = new Set([
  "banner", "complementary", "contentinfo", "form", "main", "navigation", "region", "search",
  "application", "article", "blockquote", "caption", "cell", "code", "columnheader", "definition",
  "deletion", "directory", "document", "emphasis", "feed", "figure", "generic", "group", "heading",
  "img", "insertion", "list", "listitem", "math", "meter", "none", "note", "paragraph",
  "presentation", "row", "rowgroup", "rowheader", "separator", "strong", "subscript",
  "superscript", "table", "term", "time", "tooltip",
  "alert", "alertdialog", "button", "checkbox", "combobox", "dialog", "grid", "gridcell", "link",
  "listbox", "menu", "menubar", "menuitem", "menuitemcheckbox", "menuitemradio", "option",
  "progressbar", "radio", "radiogroup", "scrollbar", "searchbox", "slider", "spinbutton",
  "status", "switch", "tab", "tablist", "tabpanel", "textbox", "timer", "toolbar", "tree",
  "treegrid", "treeitem",
  "log", "marquee",
  "comment", "image", "mark", "sectionfooter", "sectionheader", "suggestion",
  "graphics-document", "graphics-object", "graphics-symbol",
  "doc-abstract", "doc-acknowledgments", "doc-afterword", "doc-appendix", "doc-backlink",
  "doc-biblioentry", "doc-bibliography", "doc-biblioref", "doc-chapter", "doc-colophon",
  "doc-conclusion", "doc-cover", "doc-credit", "doc-credits", "doc-dedication", "doc-endnote",
  "doc-endnotes", "doc-epigraph", "doc-epilogue", "doc-errata", "doc-example", "doc-footnote",
  "doc-foreword", "doc-glossary", "doc-glossref", "doc-index", "doc-introduction",
  "doc-noteref", "doc-notice", "doc-pagebreak", "doc-pagefooter", "doc-pageheader",
  "doc-pagelist", "doc-part", "doc-preface", "doc-prologue", "doc-pullquote", "doc-qna",
  "doc-subtitle", "doc-tip", "doc-toc"
]);

/**
 * Returns the role a browser picks from a `role` attribute, which is the first recognized token.
 * Returns `undefined` when there is no recognized role, and `null` when the value is dynamic.
 * @see https://w3c.github.io/aria/#host_general_role
 */
export function getRoleToken(roleAttribute: HTMLAttributeNode | null): string | null | undefined {
  if (!roleAttribute) return undefined
  if (roleAttribute.value?.children && !hasStaticAttributeValue(roleAttribute)) return null

  const value = decodeAttributeValue(getStaticAttributeValue(roleAttribute) ?? "", roleAttribute)
  const tokens = getRoleTokens(value).map(asciiLowercase)

  return tokens.find(token => VALID_ARIA_ROLES.has(token))
}

/**
 * Attributes that give an element its accessible name.
 */
export const LABEL_ATTRIBUTES = ["aria-label", "aria-labelledby"] as const

const NON_RENDERED_ELEMENTS = new Set(["script", "style", "template"])

/**
 * Returns the static value of an attribute with its character references decoded.
 */
export function getDecodedAttributeValue(attribute: HTMLAttributeNode): string {
  return decodeAttributeValue(getStaticAttributeValue(attribute) ?? "", attribute)
}

/**
 * Whether an attribute has a value that is dynamic or contains more than whitespace.
 */
export function hasNonBlankValue(attribute: HTMLAttributeNode | null): boolean {
  if (!attribute?.value) return false
  if (!hasStaticAttributeValue(attribute)) return true

  return getDecodedAttributeValue(attribute).trim() !== ""
}

/**
 * The node that holds the attributes of an element, and the content that follows it.
 */
export interface ElementBranch {
  container: HTMLElementNode | HTMLOpenTagNode
  body: Node[]
}

/**
 * Returns the index after the close tag that matches the open tag at `index`, or -1 when the
 * nodes don't close it.
 */
function indexAfterCloseTag(nodes: Node[], index: number): number {
  const tagName = getTagLocalName(nodes[index] as HTMLOpenTagNode)
  let depth = 0

  for (let current = index; current < nodes.length; current++) {
    const node = nodes[current]

    if (isHTMLOpenTagNode(node) && getTagLocalName(node) === tagName) depth++
    if (isHTMLCloseTagNode(node) && getTagLocalName(node) === tagName) depth--
    if (depth === 0) return current + 1
  }

  return -1
}

function withoutHiddenContent(nodes: Node[]): Node[] {
  const visible: Node[] = []
  let index = 0

  while (index < nodes.length) {
    const node = nodes[index]

    if (isHTMLOpenTagNode(node) && isHiddenFromAccessibilityTree(node)) {
      index = Math.max(indexAfterCloseTag(nodes, index), index + 1)
    } else {
      visible.push(node)
      index++
    }
  }

  return visible
}

function getConditionalStatements(node: Nodes.HTMLConditionalOpenTagNode): Node[][] {
  const { conditional } = node
  if (!conditional) return []
  if (isERBUnlessNode(conditional)) return [conditional.statements, conditional.else_clause?.statements ?? []]

  const branches: Node[][] = []
  let current: Node | null = conditional

  while (current && (isERBIfNode(current) || isERBElseNode(current))) {
    branches.push(current.statements)
    current = isERBIfNode(current) ? current.subsequent : null
  }

  return branches
}

/**
 * Returns the index of the open tag that a branch leaves open for the rest of the element, or -1.
 */
function findWrapperIndex(statements: Node[], tagName: string | null): number {
  return statements.findIndex((statement, position) =>
    isHTMLOpenTagNode(statement) && getTagLocalName(statement) === tagName && indexAfterCloseTag(statements, position) === -1
  )
}

/**
 * Returns one branch per open tag of an element. An element has a single branch, unless its open
 * tag is conditional. The body of a branch includes the content between its open tag and the end
 * of the condition.
 */
export function getElementBranches(node: HTMLElementNode): ElementBranch[] {
  if (!isHTMLConditionalOpenTagNode(node.open_tag)) return [{ container: node, body: node.body }]

  const tagName = getTagLocalName(node)

  return getConditionalStatements(node.open_tag).flatMap(statements => {
    const index = findWrapperIndex(statements, tagName)

    if (index === -1) return []

    const container = statements[index] as HTMLOpenTagNode

    return [{ container, body: [...withoutHiddenContent(statements.slice(index + 1)), ...node.body] }]
  })
}

/**
 * Returns the visible nodes that the branches of a conditional open tag have before their open tag.
 */
function getNodesBeforeConditionalOpenTag(node: HTMLElementNode): Node[] {
  if (!isHTMLConditionalOpenTagNode(node.open_tag)) return []

  const tagName = getTagLocalName(node)

  return getConditionalStatements(node.open_tag).flatMap(statements => {
    const index = findWrapperIndex(statements, tagName)

    return index === -1 ? [] : withoutHiddenContent(statements.slice(0, index))
  })
}

function pairVisibleElements(nodes: Node[]): ElementBranch[] {
  const elements: ElementBranch[] = []
  let index = 0

  while (index < nodes.length) {
    const node = nodes[index]

    if (isHTMLOpenTagNode(node)) {
      const end = indexAfterCloseTag(nodes, index)

      if (end !== -1 && isHiddenFromAccessibilityTree(node)) {
        index = end
        continue
      }

      if (end !== -1) {
        elements.push({ container: node, body: withoutHiddenContent(nodes.slice(index + 1, end - 1)) })
      }
    } else if (isHTMLElementNode(node)) {
      if (!isHiddenFromAccessibilityTree(node)) {
        elements.push({ container: node, body: withoutHiddenContent(node.body) }, ...pairVisibleElements(node.body))
      }
    } else {
      elements.push(...pairVisibleElements(node.compactChildNodes()))
    }

    index++
  }

  return elements
}

/**
 * Returns the visible elements inside the branches of a conditional open tag. The parser keeps
 * the tags in a branch as a flat list, so only elements built by an Action View helper have an
 * `HTMLElementNode` as their container.
 */
export function getElementsInConditionalOpenTag(node: HTMLElementNode): ElementBranch[] {
  if (!isHTMLConditionalOpenTagNode(node.open_tag)) return []

  const tagName = getTagLocalName(node)

  return getConditionalStatements(node.open_tag).flatMap(statements => {
    const index = findWrapperIndex(statements, tagName)

    if (index === -1) return []

    const elementsBefore = pairVisibleElements(statements.slice(0, index))

    if (isHiddenFromAccessibilityTree(statements[index] as HTMLOpenTagNode)) return elementsBefore

    return [...elementsBefore, ...pairVisibleElements(statements.slice(index + 1))]
  })
}

/**
 * Whether an element and its content are kept out of the accessibility tree.
 */
export function isHiddenFromAccessibilityTree(node: HTMLElementNode | HTMLOpenTagNode): boolean {
  if (NON_RENDERED_ELEMENTS.has(getTagLocalName(node))) return true
  if (getAttribute(node, "hidden")) return true

  const ariaHidden = getAttribute(node, "aria-hidden")

  return ariaHidden !== null && getDecodedAttributeValue(ariaHidden).trim().toLowerCase() === "true"
}

/**
 * Returns the ids a static attribute refers to, split on ASCII whitespace.
 * @see https://html.spec.whatwg.org/multipage/common-microsyntaxes.html#space-separated-tokens
 */
export function getIdReferences(attribute: HTMLAttributeNode): string[] {
  return getDecodedAttributeValue(attribute).split(/[\t\n\f\r ]+/).filter(id => id.length > 0)
}

function onlyReferencesItself(node: HTMLElementNode | HTMLOpenTagNode, labelledBy: HTMLAttributeNode): boolean {
  const id = getAttribute(node, "id")

  if (!id || !hasStaticAttributeValue(id) || !hasStaticAttributeValue(labelledBy)) return false

  const ownId = getDecodedAttributeValue(id)

  return getIdReferences(labelledBy).every(reference => reference === ownId)
}

/**
 * Whether an element is named by its `aria-label`, or by an `aria-labelledby` that refers to
 * something other than the element itself.
 */
export function hasLabel(node: HTMLElementNode | HTMLOpenTagNode): boolean {
  if (hasNonBlankValue(getAttribute(node, "aria-label"))) return true

  const labelledBy = getAttribute(node, "aria-labelledby")

  return labelledBy !== null && hasNonBlankValue(labelledBy) && !onlyReferencesItself(node, labelledBy)
}

/**
 * ARIA attributes that apply to every element, including the ones with deprecated global use.
 * @see https://www.w3.org/TR/wai-aria-1.2/#global_states
 */
const GLOBAL_ARIA_ATTRIBUTES = new Set([
  "aria-atomic",
  "aria-busy",
  "aria-controls",
  "aria-current",
  "aria-describedby",
  "aria-details",
  "aria-disabled",
  "aria-dropeffect",
  "aria-errormessage",
  "aria-flowto",
  "aria-grabbed",
  "aria-haspopup",
  "aria-hidden",
  "aria-invalid",
  "aria-keyshortcuts",
  "aria-label",
  "aria-labelledby",
  "aria-live",
  "aria-owns",
  "aria-relevant",
  "aria-roledescription",
])

/**
 * Whether an open tag has attributes that depend on ERB, such as an attribute in an `<% if %>`.
 */
function hasConditionalAttributes(node: HTMLElementNode | HTMLOpenTagNode): boolean {
  const openTag = isHTMLOpenTagNode(node) ? node : node.open_tag

  if (!isHTMLOpenTagNode(openTag) && !isERBOpenTagNode(openTag)) return false

  return openTag.children.some(child => !isHTMLAttributeNode(child) && !isWhitespaceNode(child) && !isCommentNode(child))
}

/**
 * Whether an image is removed from the accessibility tree by its role. Browsers ignore a
 * `presentation` or `none` role on elements that are focusable or have global ARIA attributes.
 * Returns `false` when ERB in the open tag can add such an attribute.
 * @see https://www.w3.org/TR/wai-aria-1.2/#conflict_resolution_presentation_none
 */
function isPresentationalImage(node: HTMLElementNode | HTMLOpenTagNode): boolean {
  const role = getRoleToken(getAttribute(node, "role"))

  if (role !== "presentation" && role !== "none") return false
  if (hasAttribute(node, "tabindex") || hasConditionalAttributes(node)) return false

  return !getAttributes(node).some(attribute => GLOBAL_ARIA_ATTRIBUTES.has(getAttributeName(attribute) ?? ""))
}

function isNamedImage(node: HTMLElementNode | HTMLOpenTagNode): boolean {
  return getTagLocalName(node) === "img" && hasNonBlankValue(getAttribute(node, "alt")) && !isPresentationalImage(node)
}

class AccessibleContentVisitor extends Visitor {
  hasAccessibleContent = false

  visitHTMLElementNode(node: HTMLElementNode): void {
    this.visitAll(getNodesBeforeConditionalOpenTag(node))

    const branches = getElementBranches(node).filter(({ container }) => !isHiddenFromAccessibilityTree(container))

    if (branches.some(({ container }) => isNamedImage(container) || hasLabel(container))) {
      this.hasAccessibleContent = true
      return
    }

    for (const { body } of branches) {
      this.visitAll(body)
    }
  }

  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    if (isNamedImage(node) || hasLabel(node)) {
      this.hasAccessibleContent = true
    }
  }

  visitHTMLTextNode(node: Nodes.HTMLTextNode): void {
    this.checkText(decodeCharacterReferences(node.content))
  }

  visitLiteralNode(node: Nodes.LiteralNode): void {
    this.checkText(node.content)
  }

  visitRubyLiteralNode(_node: Nodes.RubyLiteralNode): void {
    this.hasAccessibleContent = true
  }

  visitRubyParameterNode(_node: Nodes.RubyParameterNode): void {}

  visitERBBlockNode(node: Nodes.ERBBlockNode): void {
    if (isStoredBlockCall(node.prismNode, isERBOutputNode(node))) return

    super.visitERBBlockNode(node)
  }

  visitERBNode(node: Nodes.ERBNode): void {
    if (isERBOutputNode(node)) {
      this.hasAccessibleContent = true
    }
  }

  visitHTMLAttributeNode(node: HTMLAttributeNode): void {
    if (LABEL_ATTRIBUTES.some(name => name === getAttributeName(node)) && hasNonBlankValue(node)) {
      this.hasAccessibleContent = true
    }
  }

  visitHTMLCommentNode(_node: Nodes.HTMLCommentNode): void {}

  private checkText(content: string): void {
    if (content.trim() !== "") {
      this.hasAccessibleContent = true
    }
  }
}

/**
 * Whether any of the nodes provides content for assistive technologies: text, ERB output,
 * an image with `alt` text, or a labelled element, in any control flow branch. Content that a
 * block stores for later, as in `content_for`, is only left out when the nodes were parsed with
 * `prism_nodes`.
 */
export function hasAccessibleContent(nodes: Node[]): boolean {
  const visitor = new AccessibleContentVisitor()

  visitor.visitAll(nodes)

  return visitor.hasAccessibleContent
}

/**
 * Abstract ARIA roles used to support the WAI-ARIA Roles Model.
 * Authors MUST NOT use abstract roles in content.
 * @see https://www.w3.org/TR/wai-aria-1.0/roles#abstract_roles
 */
export const ABSTRACT_ARIA_ROLES = new Set([
  "command",
  "composite",
  "input",
  "landmark",
  "range",
  "roletype",
  "section",
  "sectionhead",
  "select",
  "structure",
  "widget",
  "window"
]);

/**
 * Parameter types for AttributeVisitorMixin methods
 */
export interface StaticAttributeStaticValueParams {
  attributeName: string
  attributeValue: string
  attributeNode: HTMLAttributeNode
  originalAttributeName: string
  parentNode: HTMLOpenTagNode | ERBOpenTagNode
}

export interface StaticAttributeDynamicValueParams {
  attributeName: string
  valueNodes: Node[]
  attributeNode: HTMLAttributeNode
  originalAttributeName: string
  parentNode: HTMLOpenTagNode | ERBOpenTagNode
  combinedValue?: string | null
}

export interface DynamicAttributeStaticValueParams {
  nameNodes: Node[]
  attributeValue: string
  attributeNode: HTMLAttributeNode
  parentNode: HTMLOpenTagNode | ERBOpenTagNode
  combinedName?: string
}

export interface DynamicAttributeDynamicValueParams {
  nameNodes: Node[]
  valueNodes: Node[]
  attributeNode: HTMLAttributeNode
  parentNode: HTMLOpenTagNode | ERBOpenTagNode
  combinedName?: string
  combinedValue?: string | null
}

export const ARIA_ATTRIBUTES =  new Set([
  'aria-activedescendant',
  'aria-atomic',
  'aria-autocomplete',
  'aria-busy',
  'aria-checked',
  'aria-colcount',
  'aria-colindex',
  'aria-colspan',
  'aria-controls',
  'aria-current',
  'aria-describedby',
  'aria-details',
  'aria-disabled',
  'aria-dropeffect',
  'aria-errormessage',
  'aria-expanded',
  'aria-flowto',
  'aria-grabbed',
  'aria-haspopup',
  'aria-hidden',
  'aria-invalid',
  'aria-keyshortcuts',
  'aria-label',
  'aria-labelledby',
  'aria-level',
  'aria-live',
  'aria-modal',
  'aria-multiline',
  'aria-multiselectable',
  'aria-orientation',
  'aria-owns',
  'aria-placeholder',
  'aria-posinset',
  'aria-pressed',
  'aria-readonly',
  'aria-relevant',
  'aria-required',
  'aria-roledescription',
  'aria-rowcount',
  'aria-rowindex',
  'aria-rowspan',
  'aria-selected',
  'aria-setsize',
  'aria-sort',
  'aria-valuemax',
  'aria-valuemin',
  'aria-valuenow',
  'aria-valuetext',
])

/**
 * Helper function to create a location at the end of the source with a 1-character range
 */
export function createEndOfFileLocation(source: string): Location {
  const lines = source.split('\n')
  const lastLineNumber = lines.length
  const lastLine = lines[lines.length - 1]
  const lastColumnNumber = lastLine.length

  const startColumn = lastColumnNumber > 0 ? lastColumnNumber - 1 : 0

  return Location.from(lastLineNumber, startColumn, lastLineNumber, lastColumnNumber)
}

/**
 * Checks if an element is block-level
 */
export function isBlockElement(tagName: string): boolean {
  return HTML_BLOCK_ELEMENTS.has(tagName.toLowerCase())
}

/**
 * Attribute visitor that provides granular processing based on both
 * attribute name type (static/dynamic) and value type (static/dynamic)
 *
 * This gives you 4 distinct methods to override:
 * - checkStaticAttributeStaticValue()   - name="class" value="foo"
 * - checkStaticAttributeDynamicValue()  - name="class" value="<%= css_class %>"
 * - checkDynamicAttributeStaticValue()  - name="data-<%= key %>" value="foo"
 * - checkDynamicAttributeDynamicValue() - name="data-<%= key %>" value="<%= value %>"
 */
export abstract class AttributeVisitorMixin<TAutofixContext extends BaseAutofixContext = BaseAutofixContext> extends BaseRuleVisitor<TAutofixContext> {
  constructor(ruleName: string, context?: Partial<LintContext>) {
    super(ruleName, context)
  }

  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    this.checkAttributesOnNode(node)
    super.visitHTMLOpenTagNode(node)
  }

  visitERBOpenTagNode(node: ERBOpenTagNode): void {
    this.checkAttributesOnNode(node)
    super.visitERBOpenTagNode(node)
  }

  private checkAttributesOnNode(node: HTMLOpenTagNode | ERBOpenTagNode): void {
    forEachAttribute(node, (attributeNode) => {
      const staticAttributeName = getAttributeName(attributeNode)
      const originalAttributeName = getAttributeName(attributeNode, false) || ""
      const isDynamicName = hasDynamicAttributeName(attributeNode)
      const staticAttributeValue = getStaticAttributeValue(attributeNode)
      const valueNodes = getAttributeValueNodes(attributeNode)
      const hasOutputERB = hasDynamicOutput(valueNodes)
      const isEffectivelyStaticValue = !hasDynamicOutput(valueNodes)

      if (staticAttributeName && staticAttributeValue !== null) {
        this.checkStaticAttributeStaticValue({
          attributeName: staticAttributeName,
          attributeValue: staticAttributeValue,
          attributeNode,
          originalAttributeName,
          parentNode: node
        })
      } else if (staticAttributeName && isEffectivelyStaticValue && !hasOutputERB) {
        const validatableContent = getValidatableStaticContent(valueNodes) || ""

        this.checkStaticAttributeStaticValue({ attributeName: staticAttributeName, attributeValue: validatableContent, attributeNode, originalAttributeName, parentNode: node })
      } else if (staticAttributeName && hasOutputERB) {
        const combinedValue = getAttributeValue(attributeNode)

        this.checkStaticAttributeDynamicValue({ attributeName: staticAttributeName, valueNodes, attributeNode, parentNode: node, originalAttributeName, combinedValue })
      } else if (isDynamicName && staticAttributeValue !== null) {
        const nameNode = attributeNode.name as HTMLAttributeNameNode
        const nameNodes = nameNode.children || []
        const combinedName = getCombinedAttributeNameString(attributeNode)

        this.checkDynamicAttributeStaticValue({ nameNodes, attributeValue: staticAttributeValue, attributeNode, parentNode: node, combinedName })
      } else if (isDynamicName) {
        const nameNode = attributeNode.name as HTMLAttributeNameNode
        const nameNodes = nameNode.children || []
        const combinedName = getCombinedAttributeNameString(attributeNode)
        const combinedValue = getAttributeValue(attributeNode)

        this.checkDynamicAttributeDynamicValue({ nameNodes, valueNodes, attributeNode, parentNode: node, combinedName, combinedValue })
      }
    })
  }

  /**
   * Static attribute name with static value: class="container"
   */
  protected checkStaticAttributeStaticValue(_params: StaticAttributeStaticValueParams): void {
    // Default implementation does nothing
  }

  /**
   * Static attribute name with dynamic value: class="<%= css_class %>"
   */
  protected checkStaticAttributeDynamicValue(_params: StaticAttributeDynamicValueParams): void {
    // Default implementation does nothing
  }

  /**
   * Dynamic attribute name with static value: data-<%= key %>="foo"
   */
  protected checkDynamicAttributeStaticValue(_params: DynamicAttributeStaticValueParams): void {
    // Default implementation does nothing
  }

  /**
   * Dynamic attribute name with dynamic value: data-<%= key %>="<%= value %>"
   */
  protected checkDynamicAttributeDynamicValue(_params: DynamicAttributeDynamicValueParams): void {
    // Default implementation does nothing
  }
}

/**
 * Base lexer visitor class that provides common functionality for lexer-based rule visitors
 */
export abstract class BaseLexerRuleVisitor<TAutofixContext extends BaseAutofixContext = BaseAutofixContext> {
  public readonly offenses: UnboundLintOffense<TAutofixContext>[] = []
  protected ruleName: string
  protected context: LintContext

  constructor(ruleName: string, context?: Partial<LintContext>) {
    this.ruleName = ruleName
    this.context = { ...DEFAULT_LINT_CONTEXT, ...context }
  }

  /**
   * Helper method to create an unbound lint offense (without severity).
   * The Linter will bind severity based on the rule's config.
   */
  protected createOffense(message: string, location: Location, autofixContext?: TAutofixContext, severity?: LintSeverity, tags?: DiagnosticTag[]): UnboundLintOffense<TAutofixContext> {
    return {
      rule: this.ruleName,
      code: this.ruleName,
      source: "Herb Linter",
      message,
      location,
      autofixContext,
      severity,
      tags,
    }
  }

  /**
   * Helper method to add an offense to the offenses array
   */
  protected addOffense(message: string, location: Location, autofixContext?: TAutofixContext, severity?: LintSeverity, tags?: DiagnosticTag[]): void {
    this.offenses.push(this.createOffense(message, location, autofixContext, severity, tags))
  }

  /**
   * Main entry point for lexer rule visitors
   * @param lexResult - The lexer result containing tokens and source
   */
  visit(lexResult: LexResult): void {
    this.visitTokens(lexResult.value.tokens)
  }

  /**
   * Visit all tokens
   * Override this method to implement token-level checks
   */
  protected visitTokens(tokens: Token[]): void {
    for (const token of tokens) {
      this.visitToken(token)
    }
  }

  /**
   * Visit individual tokens
   * Override this method to implement per-token checks
   */
  protected visitToken(_token: Token): void {
    // Default implementation does nothing
  }
}

/**
 * Base source visitor class that provides common functionality for source-based rule visitors
 */
export abstract class BaseSourceRuleVisitor<TAutofixContext extends BaseAutofixContext = BaseAutofixContext> {
  public readonly offenses: UnboundLintOffense<TAutofixContext>[] = []
  protected ruleName: string
  protected context: LintContext

  constructor(ruleName: string, context?: Partial<LintContext>) {
    this.ruleName = ruleName
    this.context = { ...DEFAULT_LINT_CONTEXT, ...context }
  }

  /**
   * Helper method to create an unbound lint offense (without severity).
   * The Linter will bind severity based on the rule's config.
   */
  protected createOffense(message: string, location: Location, autofixContext?: TAutofixContext, severity?: LintSeverity, tags?: DiagnosticTag[]): UnboundLintOffense<TAutofixContext> {
    return {
      rule: this.ruleName,
      code: this.ruleName,
      source: "Herb Linter",
      message,
      location,
      autofixContext,
      severity,
      tags,
    }
  }

  /**
   * Helper method to add an offense to the offenses array
   */
  protected addOffense(message: string, location: Location, autofixContext?: TAutofixContext, severity?: LintSeverity, tags?: DiagnosticTag[]): void {
    this.offenses.push(this.createOffense(message, location, autofixContext, severity, tags))
  }

  /**
   * Main entry point for source rule visitors
   * @param source - The raw source code
   */
  visit(source: string): void {
    this.visitSource(source)
  }

  /**
   * Visit the source code directly
   * Override this method to implement source-level checks
   */
  protected abstract visitSource(source: string): void
}

/**
 * Autofix utilities for applying string replacements
 */

/**
 * Checks if two locations are equal
 * @param a - First location
 * @param b - Second location
 * @returns true if locations are equal
 */
export function locationsEqual(a: Location, b: Location): boolean {
  return isPositionEqual(a.start, b.start) && isPositionEqual(a.end, b.end)
}

/**
 * Finds a node in the AST that has a specific location
 * Uses direct recursive traversal for reliability
 * @param root - The root node to search from
 * @param location - The location to match
 * @param predicate - Optional predicate function to filter nodes (e.g., isERBNode)
 * @returns The matching node or null if not found
 */
export function findNodeByLocation(root: Node, location: Location, predicate?: (node: Node) => boolean): any {
  const visited = new Set<any>()

  function search(node: any): any {
    if (!node || visited.has(node)) return null
    visited.add(node)

    if (node.location && locationsEqual(node.location, location)) {
      if (!predicate || predicate(node)) {
        return node
      }
    }

    const propsToCheck = ['tag_opening', 'tag_closing', 'tag_name', 'name', 'equals', 'value', 'content']
    for (const prop of propsToCheck) {
      if (node[prop]?.location && locationsEqual(node[prop].location, location)) {
        if (!predicate || predicate(node)) {
          return node
        }
      }
    }

    if (typeof node.compactChildNodes === 'function') {
      for (const child of node.compactChildNodes()) {
        const found = search(child)
        if (found) return found
      }
    } else {
      if (node.children && Array.isArray(node.children)) {
        for (const child of node.children) {
          const found = search(child)
          if (found) return found
        }
      }

      if (node.body && Array.isArray(node.body)) {
        for (const child of node.body) {
          const found = search(child)
          if (found) return found
        }
      }
    }

    return null
  }

  return search(root)
}

/**
 * AST Navigation Utilities
 * These utilities help navigate the AST tree for complex autofix operations
 */

/**
 * Finds the parent node of a given child node in the AST
 * @param root - The root node to search from (typically the document node)
 * @param target - The child node to find the parent of
 * @returns The parent node, or null if not found
 *
 * @example
 * const parent = findParent(result.value, offense.autofixContext.node)
 * if (parent?.type === "AST_HTML_ELEMENT_NODE") {
 *   // Modify parent...
 * }
 */
export function findParent(root: Node, target: Node): Node | null {
  let parentNode: Node | null = null

  const search = (node: Node, _parent: Node | null = null): void => {
    if (parentNode) return

    const nodeAny = node as any

    if (nodeAny.children) {
      for (const child of nodeAny.children) {
        if (child === target) {
          parentNode = node
          return
        }
      }
    }

    const propsToCheck = ['open_tag', 'close_tag', 'body', 'name', 'value']

    for (const prop of propsToCheck) {
      const value = (node as any)[prop]
      if (value === target) {
        parentNode = node
        return
      }
      if (Array.isArray(value) && value.includes(target)) {
        parentNode = node
        return
      }
    }

    if (nodeAny.children) {
      for (const child of nodeAny.children) {
        search(child, node)
        if (parentNode) return
      }
    }

    for (const prop of propsToCheck) {
      const value = (node as any)[prop]
      if (Array.isArray(value)) {
        for (const item of value) {
          if (item && typeof item === 'object' && 'type' in item) {
            search(item, node)
            if (parentNode) return
          }
        }
      } else if (value && typeof value === 'object' && 'type' in value) {
        search(value, node)
        if (parentNode) return
      }
    }
  }

  search(root)

  return parentNode
}

export const DOCUMENT_ONLY_TAG_NAMES = new Set<string>([
  "html"
])

export const HTML_ONLY_TAG_NAMES = new Set<string>([
  "head", "body"
])

export const HEAD_ONLY_TAG_NAMES = new Set<string>([
  "base",
  "title",
  "style",
  "meta",
  "link",
])

export const HEAD_AND_BODY_TAG_NAMES = new Set<string>([
  "script",
  "noscript",
  "template",
])

export function isDocumentOnlyTag(tagName: string): boolean {
  return DOCUMENT_ONLY_TAG_NAMES.has(tagName.toLowerCase())
}

export function isHtmlOnlyTag(tagName: string): boolean {
  return HTML_ONLY_TAG_NAMES.has(tagName.toLowerCase())
}

export function isHeadOnlyTag(tagName: string): boolean {
  return HEAD_ONLY_TAG_NAMES.has(tagName.toLowerCase())
}

export function isHeadAndBodyTag(tagName: string): boolean {
  return HEAD_AND_BODY_TAG_NAMES.has(tagName.toLowerCase())
}

export function isBodyOnlyTag(tagName: string): boolean {
  const tag = tagName.toLowerCase()

  return (
    !isDocumentOnlyTag(tag) &&
    !isHtmlOnlyTag(tag) &&
    !isHeadOnlyTag(tag) &&
    !isHeadAndBodyTag(tag)
  )
}

export function isBodyTag(tagName: string): boolean {
  const tag = tagName.toLowerCase()
  return (
    !isDocumentOnlyTag(tag) &&
    !isHtmlOnlyTag(tag) &&
    (isBodyOnlyTag(tag) || isHeadAndBodyTag(tag))
  )
}

export function isHeadTag(tagName: string): boolean {
  const tag = tagName.toLowerCase()

  return (
    !isDocumentOnlyTag(tag) &&
    !isHtmlOnlyTag(tag) &&
    (isHeadOnlyTag(tag) || isHeadAndBodyTag(tag))
  )
}

/**
 * Creates a Location from a known start line/column and a character offset within content.
 * Unlike `locationFromByteOffset`, this does not require the full source string, it computes
 * the position relative to a node's start position.
 */
export function locationFromContentOffset(startLine: number, startColumn: number, content: string, offset: number): Location {
  let line = startLine
  let column = startColumn

  for (let index = 0; index < offset; index++) {
    if (content[index] === "\n") {
      line++
      column = 0
    } else {
      column++
    }
  }

  return Location.from(line, column, line, column + 1)
}

/**
 * Moves a position past `text`. Columns count characters, the way Herb locations do.
 */
function positionAfter(position: Position, text: string): Position {
  let { line, column } = position

  for (const character of text.replace(/\r(?!\n)/g, "\n")) {
    if (character === "\n") {
      line++
      column = 0
    } else {
      column++
    }
  }

  return new Position(line, column)
}

/**
 * Whether `location` covers exactly the characters of `content`. Text taken from an Action View
 * helper argument or a rendered page is located at the call or element it came from instead.
 */
export function locationSpansContent(location: Location | null | undefined, content: string): boolean {
  if (!location?.start || !location.end) return false

  return isPositionEqual(positionAfter(location.start, content), location.end)
}

/**
 * Locates `length` UTF-16 units of `content`, starting at `offset`, for content that starts at `start`.
 */
export function locationFromContentRange(start: Position, content: string, offset: number, length: number): Location {
  const rangeStart = positionAfter(start, content.slice(0, offset))

  return new Location(rangeStart, positionAfter(rangeStart, content.slice(offset, offset + length)))
}

/**
 * Locates a Prism location, which counts UTF-8 bytes, in `source`.
 */
export function locationFromPrismLocation(source: string, location: PrismLocation): Location {
  const offsets = SourceOffsets.for(source)
  const start = offsets.stringIndexFromByteOffset(location.startOffset)
  const end = offsets.stringIndexFromByteOffset(location.startOffset + location.length)
  const { line, column } = offsets.positionFromStringIndex(start)

  return locationFromContentRange(new Position(line, 0), source.slice(start - column), column, end - start)
}

/**
 * Locates the tag name of an element or open tag, or the helper name when an Action View helper renders it.
 */
export function tagNameLocation(node: HTMLElementNode | HTMLOpenTagNode | ERBOpenTagNode): Location {
  return node.tag_name ? node.tag_name.location : node.location
}

/**
 * Locates the name of an attribute.
 */
export function attributeNameLocation(attribute: HTMLAttributeNode): Location {
  return attribute.name ? attribute.name.location : attribute.location
}

/**
 * Locates the value of an attribute, including its quotes, or its name when it has no value.
 */
export function attributeValueLocation(attribute: HTMLAttributeNode): Location {
  return attribute.value ? attribute.value.location : attributeNameLocation(attribute)
}

/**
 * Locates the first occurrence of `text` in a static attribute value at or after `from`, or the
 * whole value when the text cannot be mapped back to the source.
 */
export function attributeValueTextLocation(attribute: HTMLAttributeNode, text: string, from = 0): Location {
  const literal = locatedLiteralValue(attribute)
  const offset = literal ? literal.content.indexOf(text, from) : -1

  if (!literal || offset === -1) return attributeValueLocation(attribute)

  return locationFromContentRange(literal.location.start, literal.content, offset, text.length)
}

/**
 * Locates each of the whitespace-separated `tokens` in a static attribute value. Every token gets
 * the whole value when the tokens cannot be mapped back to the source one by one.
 */
export function attributeValueTokenLocations(attribute: HTMLAttributeNode, tokens: string[]): Location[] {
  const literal = locatedLiteralValue(attribute)
  const matches = literal ? [...literal.content.matchAll(/[^\t\n\f\r ]+/g)] : []
  const isMappable = matches.length === tokens.length && matches.every((match, index) => decodeAttributeValue(match[0], attribute) === tokens[index])

  if (!literal || !isMappable) return tokens.map(() => attributeValueLocation(attribute))

  let position = literal.location.start
  let offset = 0

  return matches.map(match => {
    const start = positionAfter(position, literal.content.slice(offset, match.index))

    position = positionAfter(start, match[0])
    offset = match.index + match[0].length

    return new Location(start, position)
  })
}

function locatedLiteralValue(attribute: HTMLAttributeNode): Nodes.LiteralNode | null {
  const children = attribute.value?.children ?? []
  const [literal] = children

  if (children.length !== 1 || !isLiteralNode(literal)) return null
  if (!locationSpansContent(literal.location, literal.content)) return null
  if (literal.source && !isWrittenAt(literal.source, literal.location.start, literal.content)) return null

  return literal
}

/**
 * Whether `source` holds exactly `text` at `position`. The content of a Ruby string with an escape
 * such as `\t` differs from what the template says.
 */
function isWrittenAt(source: string, position: Position, text: string): boolean {
  const index = SourceOffsets.for(source).stringIndexFromCharacterPosition(position)

  return index !== null && source.startsWith(text, index)
}

/**
 * Locates the ERB tag that opens a node, without the body and the `end` tag that belong to it.
 */
export function erbTagLocation(node: { tag_opening: Token | null, tag_closing: Token | null, location: Location }): Location {
  if (!node.tag_opening || !node.tag_closing) return node.location

  return new Location(node.tag_opening.location.start, node.tag_closing.location.end)
}

/**
 * Checks if a position (line, column) is within a node's location range.
 * @param node - The node to check
 * @param line - Line number (1-based)
 * @param column - Column number (0-based)
 * @returns true if the position is within the node's location
 */
function isPositionInNode(node: Node, line: number, column: number): boolean {
  if (!node.location) return false

  const { start, end } = node.location

  if (line < start.line) return false
  if (line === start.line && column < start.column) return false

  if (line > end.line) return false
  if (line === end.line && column >= end.column) return false

  return true
}

/**
 * Finds a node in the AST that contains a specific position.
 * Returns the deepest (most specific) node that matches the position and optional predicate.
 *
 * @param root - The root node to search from
 * @param line - Line number (1-based)
 * @param column - Column number (0-based)
 * @param predicate - Optional predicate function to filter nodes
 * @returns The matching node or null if not found
 */
export function findNodeAtPosition(root: Node, line: number, column: number, predicate?: (node: Node) => boolean): Node | null {
  let bestMatch: Node | null = null
  const visited = new Set<Node>()

  function search(node: Node): void {
    if (!node || visited.has(node)) return
    visited.add(node)

    if (isPositionInNode(node, line, column)) {
      if (!predicate || predicate(node)) {
        if (!bestMatch || isMoreSpecific(node, bestMatch)) {
          bestMatch = node
        }
      }
    }

    const nodeAny = node as any

    if (typeof nodeAny.compactChildNodes === 'function') {
      for (const child of nodeAny.compactChildNodes()) {
        search(child)
      }
    } else {
      if (nodeAny.children && Array.isArray(nodeAny.children)) {
        for (const child of nodeAny.children) {
          if (child) search(child)
        }
      }

      if (nodeAny.body && Array.isArray(nodeAny.body)) {
        for (const child of nodeAny.body) {
          if (child) search(child)
        }
      }
    }
  }

  function isMoreSpecific(nodeA: Node, nodeB: Node): boolean {
    if (!nodeA.location || !nodeB.location) return false

    const aStart = nodeA.location.start
    const aEnd = nodeA.location.end
    const bStart = nodeB.location.start
    const bEnd = nodeB.location.end

    const startsAtOrAfter = aStart.line > bStart.line || (aStart.line === bStart.line && aStart.column >= bStart.column)
    const endsAtOrBefore = aEnd.line < bEnd.line || (aEnd.line === bEnd.line && aEnd.column <= bEnd.column)

    return startsAtOrAfter && endsAtOrBefore
  }

  search(root)

  return bestMatch
}

export function findElementAttribute(node: HTMLElementNode, name: string): HTMLAttributeNode | null {
  if (isERBOpenTagNode(node.open_tag)) {
    return findAttributeByName(node.open_tag.children, name)
  }

  return getAttribute(node, name)
}

const NESTED_ATTRIBUTE_VALUE_PREFIX = "::Herb::Engine.nested_attribute_value("

/**
 * Whether an Action View helper option resolves to `nil`. Action View drops
 * these attributes when it renders the element, so rules that require an
 * attribute to be present should treat them as absent.
 */
export function isNilAttributeValue(attributeNode: HTMLAttributeNode): boolean {
  const value = attributeNode.value

  if (!value) return false
  if (value.children.length !== 1) return false

  const child = value.children[0]

  if (!isRubyLiteralNode(child)) return false

  let content = child.content.trim()

  if (content.startsWith(NESTED_ATTRIBUTE_VALUE_PREFIX) && content.endsWith(")")) {
    content = content.slice(NESTED_ATTRIBUTE_VALUE_PREFIX.length, -1).trim()
  }

  return content === "nil"
}

const NON_JS_SCRIPT_TYPES = new Set([
  "application/json",
  "application/ld+json",
  "text/template",
  "text/html",
  "text/x-template",
])

export function isJavaScriptTagElement(node: HTMLElementNode): boolean {
  const typeAttribute = findElementAttribute(node, "type")
  if (!typeAttribute) return true

  const typeValue = getStaticAttributeValue(typeAttribute)
  if (typeValue === null) return true

  return !NON_JS_SCRIPT_TYPES.has(typeValue.toLowerCase())
}
