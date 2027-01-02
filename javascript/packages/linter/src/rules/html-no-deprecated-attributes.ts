import { DEFAULT_LINTER_PARSER_OPTIONS, ParserRule, BaseAutofixContext, Mutable } from "../types.js"
import { ElementStackVisitor, attributeNameLocation, findNodeByLocation, isDetachedBlock } from "../utils/rule-utils.js"

import {
  MATHML_HTML_INTEGRATION_POINT_ENCODINGS,
  MATHML_IN_TEXT_ELEMENTS,
  MATHML_TEXT_INTEGRATION_POINTS,
  PrismVisitor,
  SVG_HTML_INTEGRATION_POINTS,
  SourceOffsets,
  Visitor,
  createLiteral,
  findParentArray,
  getAttributeName,
  getAttributeReplacement,
  getAttributeValueAsId,
  getDecodedStaticAttributeValue,
  getHTMLAttribute,
  getHTMLElement,
  getMathMLAttribute,
  getMathMLElement,
  getRenamedAttribute,
  getSVGAttribute,
  getSVGElement,
  getStaticAttributeValue,
  hasAttributeValue,
  hasStaticAttributeValue,
  isERBBlockNode,
  isERBContentNode,
  isERBOpenTagNode,
  isERBOutputNode,
  isHTMLAttributeNode,
  isHTMLOpenTagNode,
  isPrismNodeType,
  isPureWhitespaceNode,
} from "@herb-tools/core"

import type { UnboundLintOffense, LintOffense, LintContext, FullRuleConfig } from "../types.js"
import type {
  DocumentNode,
  ERBBlockNode,
  ERBContentNode,
  ERBOpenTagNode,
  HTMLAttributeNode,
  HTMLConditionalElementNode,
  HTMLConditionalOpenTagNode,
  HTMLElementNode,
  HTMLOpenTagNode,
  Node,
  ParseResult,
  ParserOptions,
  PrismNode,
  PrismNodes,
  RubyHTMLAttributesSplatNode,
} from "@herb-tools/core"

interface AttributeAutofixContext extends BaseAutofixContext {
  node: Mutable<HTMLAttributeNode>
  replacement: string
}

interface HelperOptionAutofixContext extends BaseAutofixContext {
  node: Mutable<ERBContentNode | ERBBlockNode>
  optionKey: string
  replacement: string
  distanceFromEnd: number
}

type DeprecatedAttributeAutofixContext = AttributeAutofixContext | HelperOptionAutofixContext

const VOCABULARIES = ["html", "svg", "mathml"] as const

type Vocabulary = typeof VOCABULARIES[number]

/**
 * The content of an element like `<mtext>` is HTML, except for a few elements that are still MathML.
 */
type ContentVocabulary = Vocabulary | "mathml_text"

type OpenTagNode = HTMLOpenTagNode | ERBOpenTagNode

/**
 * An element has several encodings if its open tag depends on a condition.
 */
interface EnclosingElement {
  tagName: string
  encodings: (string | null)[]
}

const ELEMENT_LOOKUPS = {
  html: getHTMLElement,
  svg: getSVGElement,
  mathml: getMathMLElement,
}

const ATTRIBUTE_LOOKUPS = {
  html: getHTMLAttribute,
  svg: getSVGAttribute,
  mathml: getMathMLAttribute,
}

function elementVocabulary(tagName: string, surrounding: ContentVocabulary): Vocabulary {
  if (surrounding === "svg" || tagName === "svg") return "svg"
  if (surrounding === "mathml" || tagName === "math") return "mathml"
  if (surrounding === "mathml_text" && MATHML_IN_TEXT_ELEMENTS.has(tagName)) return "mathml"

  return "html"
}

function contentVocabulary(tagName: string, encoding: string | null, own: Vocabulary): ContentVocabulary {
  if (own === "svg" && SVG_HTML_INTEGRATION_POINTS.has(tagName)) return "html"
  if (own !== "mathml") return own
  if (MATHML_TEXT_INTEGRATION_POINTS.has(tagName)) return "mathml_text"

  const encodings = MATHML_HTML_INTEGRATION_POINT_ENCODINGS.get(tagName)

  return encoding !== null && encodings?.includes(encoding.toLowerCase()) ? "html" : own
}

function vocabulariesInside(elements: EnclosingElement[]): ContentVocabulary[] {
  return elements.reduce<ContentVocabulary[]>((surroundings, { tagName, encodings }) =>
    surroundings.flatMap(surrounding =>
      encodings.map(encoding => contentVocabulary(tagName, encoding, elementVocabulary(tagName, surrounding)))), ["html"])
}

function enclosingElement(openTag: OpenTagNode): EnclosingElement {
  return {
    tagName: openTag.tag_name?.value.toLowerCase() ?? "",
    encodings: [getStaticAttributeValue(openTag, "encoding")],
  }
}

/**
 * Collects the attributes of an open tag, including the ones that depend on a condition.
 */
class AttributeCollector extends Visitor {
  readonly attributes: HTMLAttributeNode[] = []
  hasUnknownAttributes = false

  visitHTMLAttributeNode(node: HTMLAttributeNode): void {
    if (getAttributeName(node) === null) {
      this.hasUnknownAttributes = true
    } else {
      this.attributes.push(node)
    }
  }

  visitERBContentNode(node: ERBContentNode): void {
    if (isERBOutputNode(node)) this.hasUnknownAttributes = true
  }

  visitRubyHTMLAttributesSplatNode(_node: RubyHTMLAttributesSplatNode): void {
    this.hasUnknownAttributes = true
  }
}

type HelperOptionKey = PrismNodes.SymbolNode | PrismNodes.StringNode

interface HelperOption {
  node: PrismNodes.AssocNode
  key: HelperOptionKey
  siblings: PrismNode[]
}

/**
 * Finds the option of a helper call whose name starts at a byte offset.
 */
class HelperOptionFinder extends PrismVisitor {
  option: HelperOption | null = null

  constructor(private readonly nameOffset: number) {
    super()
  }

  visitHashNode(node: PrismNodes.HashNode): void {
    this.findOption(node.elements)
    super.visitHashNode(node)
  }

  visitKeywordHashNode(node: PrismNodes.KeywordHashNode): void {
    this.findOption(node.elements)
    super.visitKeywordHashNode(node)
  }

  private findOption(elements: PrismNode[]): void {
    for (const node of elements) {
      const key = optionKey(node)

      if (key && isPrismNodeType(node, "AssocNode") && key.contentLoc.startOffset === this.nameOffset) {
        this.option = { node, key, siblings: elements.filter(element => element !== node) }
      }
    }
  }
}

function optionKey(element: PrismNode): HelperOptionKey | null {
  if (!isPrismNodeType(element, "AssocNode")) return null

  const { key } = element

  return isPrismNodeType(key, "SymbolNode") || isPrismNodeType(key, "StringNode") ? key : null
}

function renameOptionKey({ node, key }: HelperOption, name: string): string {
  if (!node.operatorLoc) return `${name}:`

  return isPrismNodeType(key, "SymbolNode") ? `:${name}` : `"${name}"`
}

/**
 * Renaming an option is only safe if none of the other ones can have the new name.
 */
function canHaveName(element: PrismNode, name: string): boolean {
  const key = optionKey(element)

  return !key || key.unescaped.value.toLowerCase() === name
}

/**
 * Attributes from `tag.attributes` have the separator of a Ruby hash.
 */
function isWrittenInHTML(attribute: HTMLAttributeNode): boolean {
  return !attribute.equals || attribute.equals.value.trim() === "="
}

/**
 * Removes an attribute and the whitespace before it, unless that separates the attributes around it.
 */
function removeAttribute(siblings: Node[], index: number): void {
  const isSeparated = index === siblings.length - 1 || isPureWhitespaceNode(siblings[index + 1])
  let start = index

  while (isSeparated && start > 0 && isPureWhitespaceNode(siblings[start - 1])) start--

  siblings.splice(start, index - start + 1)
}

class NoDeprecatedAttributesVisitor extends ElementStackVisitor<DeprecatedAttributeAutofixContext> {
  private openTag: { node: OpenTagNode, tagName: string, vocabularies: Vocabulary[] } | null = null
  private enclosingElements: EnclosingElement[] = []
  private content: Node[] = []
  private conditionalEncodings: (string | null)[] | null = null
  private parsedPlainDocument: DocumentNode | null = null

  constructor(ruleName: string, private readonly source: string, context?: Partial<LintContext>) {
    super(ruleName, context)
  }

  visitHTMLElementNode(node: HTMLElementNode): void {
    const surrounding = this.enclosingElements

    this.content = node.body
    super.visitHTMLElementNode(node)
    this.enclosingElements = surrounding
  }

  /**
   * The opening conditional can hold the open tags of several elements, which are nested in each other.
   */
  visitHTMLConditionalElementNode(node: HTMLConditionalElementNode): void {
    const surrounding = this.enclosingElements

    this.content = node.body

    for (const statement of node.open_conditional?.statements ?? []) {
      this.visit(statement)

      if (isHTMLOpenTagNode(statement)) this.enclosingElements = [...this.enclosingElements, enclosingElement(statement)]
    }

    this.enclosingElements = node.open_tag ? [...surrounding, enclosingElement(node.open_tag)] : surrounding
    this.visitAll(node.body)

    this.enclosingElements = surrounding
  }

  visitHTMLConditionalOpenTagNode(node: HTMLConditionalOpenTagNode): void {
    const encodings: (string | null)[] = []

    this.conditionalEncodings = encodings
    super.visitHTMLConditionalOpenTagNode(node)
    this.conditionalEncodings = null

    const tagName = node.tag_name?.value.toLowerCase() ?? ""

    this.enclosingElements = [...this.enclosingElements, { tagName, encodings: [...new Set(encodings)] }]
  }

  /**
   * The elements around a block like `content_for` aren't the ones its contents render in.
   */
  visitERBBlockNode(node: ERBBlockNode): void {
    const surrounding = this.enclosingElements

    if (isDetachedBlock(node)) this.enclosingElements = []
    super.visitERBBlockNode(node)
    this.enclosingElements = surrounding
  }

  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    this.enterOpenTag(node, () => super.visitHTMLOpenTagNode(node))
  }

  visitERBOpenTagNode(node: ERBOpenTagNode): void {
    this.enterOpenTag(node, () => super.visitERBOpenTagNode(node))
  }

  visitHTMLAttributeNode(node: HTMLAttributeNode): void {
    this.checkAttribute(node)
    super.visitHTMLAttributeNode(node)
  }

  private enterOpenTag(node: OpenTagNode, visitChildren: () => void): void {
    const tagName = node.tag_name?.value
    const vocabularies = tagName ? this.vocabulariesOf(tagName.toLowerCase()) : []

    this.openTag = tagName && !vocabularies.some(vocabulary => ELEMENT_LOOKUPS[vocabulary](tagName)?.isDeprecated) ? { node, tagName, vocabularies } : null
    visitChildren()
    this.openTag = null

    if (this.currentElement?.open_tag === node) this.enclosingElements = [...this.enclosingElements, enclosingElement(node)]
    this.conditionalEncodings?.push(...enclosingElement(node).encodings)
  }

  /**
   * The vocabularies an element can belong to. There are several if the places that render this file disagree.
   */
  private vocabulariesOf(tagName: string): Vocabulary[] {
    const resolve = (callers: EnclosingElement[]) => vocabulariesInside([...callers, ...this.enclosingElements]).map(surrounding => elementVocabulary(tagName, surrounding))
    const localDepth = this.ancestorTagNames.length

    const rendered = VOCABULARIES.filter(vocabulary => {
      const { verdict } = this.placementAcrossCallers((ancestors, attributes) => {
        const callers = ancestors
          .slice(0, ancestors.length - localDepth)
          .map((ancestor, index) => ({ tagName: ancestor, encodings: [attributes[index].encoding ?? null] }))

        return resolve(callers).includes(vocabulary)
      })

      return verdict === "always" || verdict === "mixed"
    })

    return rendered.length > 0 ? rendered : [...new Set(resolve([]))]
  }

  private checkAttribute(node: HTMLAttributeNode): void {
    if (!this.openTag) return

    const { node: openTag, tagName, vocabularies } = this.openTag
    const attributeName = getAttributeName(node, false)
    if (!attributeName) return

    const attributes = vocabularies.map(vocabulary => ATTRIBUTE_LOOKUPS[vocabulary](tagName, attributeName))
    if (!attributes.every(attribute => attribute?.isDeprecated)) return
    if (vocabularies.includes("html") && this.isScopedStyle(tagName, attributeName)) return

    const replacements = new Set(attributes.map(attribute => attribute && getAttributeReplacement(openTag, attribute, node, this.content)))
    const replacement = replacements.size === 1 ? [...replacements][0] : null

    this.addOffense(
      [`The \`${attributeName}\` attribute is deprecated on \`<${tagName}>\`.`, replacement].filter(Boolean).join(" "),
      attributeNameLocation(node),
      this.autofixContextFor(openTag, tagName, node),
      undefined,
      ["deprecated"],
    )
  }

  private autofixContextFor(openTag: OpenTagNode, tagName: string, node: HTMLAttributeNode): DeprecatedAttributeAutofixContext | undefined {
    const attributeName = getAttributeName(node)
    const replacement = attributeName && getRenamedAttribute(tagName, attributeName)
    if (!replacement) return undefined

    const collector = new AttributeCollector()
    collector.visitAll(openTag.children)
    if (collector.hasUnknownAttributes) return undefined

    const others = collector.attributes.filter(attribute => attribute !== node)
    if (others.some(attribute => getAttributeName(attribute) === attributeName)) return undefined

    const related = others.filter(attribute => {
      const name = getAttributeName(attribute)!

      return name === replacement || getRenamedAttribute(tagName, name) === replacement
    })

    if (replacement === "id") {
      const value = getAttributeValueAsId(node)

      if (value === null) return undefined
      if (related.some(attribute => getDecodedStaticAttributeValue(attribute) !== value)) return undefined
    }

    if (isERBOpenTagNode(openTag)) {
      return related.length === 0 ? this.helperOptionAutofixContextFor(openTag, node, replacement) : undefined
    }

    if (!isWrittenInHTML(node)) return undefined
    if (related.length > 0 && ![node, ...related].every(attribute => isWrittenInHTML(attribute) && openTag.children.includes(attribute))) return undefined

    const removesRubyCode = related.length > 0 && hasAttributeValue(node) && !hasStaticAttributeValue(node)

    return { node, replacement, unsafe: replacement === "id" || removesRubyCode }
  }

  /**
   * Action View leaves out `allowfullscreen` if its value is falsy, but not the prefixed attributes.
   */
  private helperOptionAutofixContextFor(openTag: ERBOpenTagNode, attribute: HTMLAttributeNode, replacement: string): HelperOptionAutofixContext | undefined {
    if (replacement === "allowfullscreen" && [null, "false"].includes(getStaticAttributeValue(attribute))) return undefined

    const document = this.plainDocument
    const program = document?.prismNode
    if (!document || !program) return undefined

    const element = this.currentElement
    const location = element?.open_tag === openTag ? element.location : openTag.location
    const node = findNodeByLocation(document, location, candidate => isERBContentNode(candidate) || isERBBlockNode(candidate)) as ERBContentNode | ERBBlockNode | null
    if (!node?.content) return undefined

    const offsets = SourceOffsets.for(this.source)
    const nameIndex = offsets.stringIndexFromCharacterPosition(attributeNameLocation(attribute).start)
    const contentIndex = offsets.stringIndexFromCharacterPosition(node.content.location.start)
    if (nameIndex === null || contentIndex === null) return undefined

    const finder = new HelperOptionFinder(offsets.byteOffsetFromStringIndex(nameIndex))
    finder.visit(program)

    const { option } = finder
    if (!option || option.siblings.some(sibling => canHaveName(sibling, replacement))) return undefined

    const { startOffset, length } = option.key.location
    const start = offsets.stringIndexFromByteOffset(startOffset) - contentIndex
    const end = offsets.stringIndexFromByteOffset(startOffset + length) - contentIndex
    const content = node.content.value

    return {
      node,
      optionKey: content.slice(start, end),
      replacement: renameOptionKey(option, replacement),
      distanceFromEnd: content.trimEnd().length - start,
      unsafe: replacement === "id",
    }
  }

  private get plainDocument(): DocumentNode | null {
    this.parsedPlainDocument ??= this.context.herb?.parse(this.source, { ...DEFAULT_LINTER_PARSER_OPTIONS, prism_program: true }).value ?? null

    return this.parsedPlainDocument
  }

  private isScopedStyle(tagName: string, attributeName: string): boolean {
    return tagName.toLowerCase() === "style" && attributeName.toLowerCase() === "scoped"
  }
}

export class HTMLNoDeprecatedAttributesRule extends ParserRule<DeprecatedAttributeAutofixContext> {
  static autocorrectable = true
  static autofixRequiresContext = true
  static ruleName = "html-no-deprecated-attributes"
  static needsPartialCallerIndex = true
  static introducedIn = this.version("unreleased")
  static defaultEnabledIn = this.version("unreleased")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error",
      exclude: ["**/*mailer*/**/*", "**/layouts/*mail*"],
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      action_view_helpers: true,
      prism_nodes: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense<DeprecatedAttributeAutofixContext>[] {
    const visitor = new NoDeprecatedAttributesVisitor(this.ruleName, result.source, context)

    visitor.visit(result.value)

    return visitor.offenses
  }

  autofix(offense: LintOffense<DeprecatedAttributeAutofixContext>, result: ParseResult): ParseResult | null {
    if (!offense.autofixContext) return null

    if ("optionKey" in offense.autofixContext) return this.renameHelperOption(offense.autofixContext, result)

    return this.replaceAttribute(offense.autofixContext, result)
  }

  private replaceAttribute({ node, replacement }: AttributeAutofixContext, result: ParseResult): ParseResult | null {
    const attribute = node as unknown as HTMLAttributeNode
    const parent = findParentArray(result.value, attribute)
    if (!parent) return null

    if (parent.array.some(sibling => isHTMLAttributeNode(sibling) && getAttributeName(sibling) === replacement)) {
      removeAttribute(parent.array, parent.index)

      return result
    }

    if (!node.name) return null

    node.name.children = [createLiteral(replacement)]

    return result
  }

  private renameHelperOption({ node, optionKey, replacement, distanceFromEnd }: HelperOptionAutofixContext, result: ParseResult): ParseResult | null {
    if (!node.content) return null

    const content = node.content.value
    const start = content.trimEnd().length - distanceFromEnd
    if (!content.startsWith(optionKey, start)) return null

    node.content.value = content.slice(0, start) + replacement + content.slice(start + optionKey.length)

    return result
  }
}
