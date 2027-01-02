import { BaseRuleVisitor, DOCUMENT_STRUCTURE_TAGS, isBodyOnlyTag, isDetachedBlock, isHeadOnlyTag, tagNameLocation } from "../utils/rule-utils.js"
import {
  HTML_INTERACTIVE_CONDITIONS,
  RAW_TEXT_ELEMENTS,
  RCDATA_ELEMENTS,
  Visitor,
  decodeAttributeValue,
  elementNamespace,
  getAttribute,
  getAttributeName,
  getHTMLElement,
  getHelpersForTag,
  getStaticAttributeValue,
  getTagLocalName,
  isERBOpenTagNode,
  isERBOutputNode,
  isHTMLElementNode,
  isHTMLOpenTagNode,
  isRubyLiteralNode,
  markupContent,
} from "@herb-tools/core"

import { ParserRule } from "../types.js"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { AncestorChain } from "@herb-tools/analysis"
import type { ERBBlockNode, ERBCaseMatchNode, ERBCaseNode, ERBIfNode, ERBNode, ERBOpenTagNode, ERBUnlessNode, HTMLAttributeNode, HTMLConditionalElementNode, HTMLContentCategory, HTMLContentCondition, HTMLContentModel, HTMLElementInfo, HTMLElementNode, HTMLOpenTagNode, MarkupContent, Node, ParseResult, ParserOptions } from "@herb-tools/core"

type SurroundingContent = MarkupContent | "text"
type ConditionMatch = "always" | "never" | "unknown"

interface Container {
  tagName: string | null
  parent: Container | null
  content?: Node[]
  isMisplaced?: boolean
}

interface Placement {
  container: Container | null
  content: SurroundingContent
}

interface ContentModelCandidate {
  model: HTMLContentModel
  condition: HTMLContentCondition | null
}

interface PlacedElement extends HTMLElementInfo {
  interactiveAttribute?: string
  hasTabindex?: boolean
}

const ELEMENTS_WITH_A_NESTING_RULE = new Set(["a", "form"])
const GENERIC_TAGS = new Set(["div", "p", "span"])
const SEPARATOR_TAGS = new Set(["br", "hr"])
const NON_WRAPPING_TAGS = new Set(["caption", "template"])

function isDocumentStructureTag(tagName: string | null): boolean {
  return tagName !== null && DOCUMENT_STRUCTURE_TAGS.has(tagName)
}

function isWrittenByLinkHelper(node: HTMLElementNode | HTMLOpenTagNode): boolean {
  return isHTMLElementNode(node) && getHelpersForTag("a").some(({ source }) => source === node.element_source)
}

class AttributeSourceFinder extends Visitor {
  isFound = false

  constructor(private readonly attributeName: string) {
    super()
  }

  visitHTMLAttributeNode(node: HTMLAttributeNode): void {
    const name = getAttributeName(node)

    if (name === null || name === this.attributeName) this.isFound = true
  }

  visitRubyHTMLAttributesSplatNode(): void {
    this.isFound = true
  }

  visitERBNode(node: ERBNode): void {
    if (isERBOutputNode(node)) this.isFound = true
  }
}

function couldSetAttribute(nodes: Node[], attributeName: string): boolean {
  const finder = new AttributeSourceFinder(attributeName)
  finder.visitAll(nodes)

  return finder.isFound
}

function openTagOf(node: HTMLElementNode | HTMLOpenTagNode): HTMLOpenTagNode | ERBOpenTagNode | null {
  const openTag = isHTMLElementNode(node) ? node.open_tag : node

  return isHTMLOpenTagNode(openTag) || isERBOpenTagNode(openTag) ? openTag : null
}

function couldReplaceAttribute(openTag: HTMLOpenTagNode | ERBOpenTagNode, attribute: HTMLAttributeNode, attributeName: string): boolean {
  const position = openTag.children.indexOf(attribute)
  const replacingNodes = isERBOpenTagNode(openTag) ? openTag.children.slice(position + 1) : openTag.children.slice(0, position)

  return couldSetAttribute(replacingNodes, attributeName)
}

function isAttributeAlwaysPresent(node: HTMLElementNode | HTMLOpenTagNode, attributeName: string): boolean {
  const openTag = openTagOf(node)
  const attribute = getAttribute(node, attributeName)

  if (!openTag || !attribute) return false
  if (attributeName === "href" && isWrittenByLinkHelper(node)) return true

  const values = attribute.value?.children ?? []
  const isHelperOptionThatCouldBeNil = values.length === 1 && isRubyLiteralNode(values[0])

  if (isHelperOptionThatCouldBeNil) return false

  return !isERBOpenTagNode(openTag) || !couldReplaceAttribute(openTag, attribute, attributeName)
}

function isAttributeNeverEqualTo(node: HTMLElementNode | HTMLOpenTagNode, attributeName: string, value: string): boolean {
  const openTag = openTagOf(node)
  if (!openTag) return false

  const attribute = getAttribute(node, attributeName)

  if (!attribute) return !couldSetAttribute(openTag.children, attributeName)
  if (couldReplaceAttribute(openTag, attribute, attributeName)) return false
  if (!attribute.value) return true

  const staticValue = getStaticAttributeValue(attribute)

  return staticValue !== null && decodeAttributeValue(staticValue, attribute).toLowerCase() !== value
}

function placeElement(node: HTMLElementNode | HTMLOpenTagNode, element: HTMLElementInfo): PlacedElement {
  const hasTabindex = isAttributeAlwaysPresent(node, "tabindex")
  const condition = HTML_INTERACTIVE_CONDITIONS.get(element.name)
  if (!condition) return { ...element, hasTabindex }

  const { attribute, except } = condition
  const isInteractive = except === null ? isAttributeAlwaysPresent(node, attribute) : isAttributeNeverEqualTo(node, attribute, except)
  if (!isInteractive) return { ...element, hasTabindex }

  return {
    ...element,
    hasTabindex,
    conditionalCategories: element.conditionalCategories.filter(category => category !== "interactive"),
    interactiveAttribute: except === null ? attribute : undefined,
  }
}

function elementWithoutContentModel(name: string): HTMLElementInfo {
  return {
    name,
    description: "",
    docs: null,
    isVoid: false,
    isDeprecated: false,
    categories: [],
    conditionalCategories: [],
    content: null,
    contentConditions: [],
  }
}

function findContainer(container: Container | null, predicate: (container: Container) => boolean): Container | null {
  for (let current = container; current; current = current.parent) {
    if (predicate(current)) return current
  }

  return null
}

function actualContainer(container: Container | null): Container | null {
  if (!container) return null
  if (container.isMisplaced) return actualContainer(container.parent)

  return { ...container, parent: actualContainer(container.parent) }
}

function findConditionContainer(condition: HTMLContentCondition, { parent }: Container): Container | null {
  if (parent?.tagName && condition.parents.includes(parent.tagName)) return parent

  return findContainer(parent, ({ tagName }) => tagName !== null && condition.ancestors.includes(tagName))
}

function matchCondition(condition: HTMLContentCondition, container: Container): ConditionMatch {
  const { parent } = container

  if (findConditionContainer(condition, container)) return "always"
  if (condition.parents.length > 0 && !parent?.tagName) return "unknown"

  if (condition.ancestors.length > 0) {
    const isInsideDocument = findContainer(parent, ({ tagName }) => isDocumentStructureTag(tagName))
    const isInsideUnknownWrapper = findContainer(parent, ({ tagName }) => tagName === null)

    if (!isInsideDocument || isInsideUnknownWrapper) return "unknown"
  }

  return "never"
}

function contentModelCandidates(container: Container): ContentModelCandidate[] {
  const element = container.tagName ? getHTMLElement(container.tagName) : null
  if (!element?.content) return []

  const candidates: ContentModelCandidate[] = []

  for (const condition of element.contentConditions) {
    const match = matchCondition(condition, container)

    if (match !== "never") candidates.push({ model: condition.content, condition })
    if (match === "always") return candidates
  }

  return [...candidates, { model: element.content, condition: null }]
}

function allowsElement(container: Container, element: HTMLElementInfo): boolean {
  const candidates = contentModelCandidates(container)
  if (candidates.length === 0) return true

  return candidates.some(({ model, condition }) => {
    if (model.elements.includes(element.name)) return true
    if (element.categories.some(category => model.categories.includes(category))) return true
    if (!model.transparent) return false
    if (container.parent) return allowsElement(container.parent, element)
    if (!condition || condition.ancestors.length === 0) return true

    return condition.ancestors.some(tagName => allowsElement({ tagName, parent: null }, element))
  })
}

function forbiddenCategory(model: HTMLContentModel, element: HTMLElementInfo): HTMLContentCategory | null {
  return model.forbiddenCategories.find(category => element.categories.includes(category) && !element.conditionalCategories.includes(category)) ?? null
}

function forbidsTabindex(model: HTMLContentModel, { hasTabindex }: PlacedElement): boolean {
  return hasTabindex === true && model.forbiddenCategories.includes("interactive")
}

function forbidsDescendant(container: Container, element: PlacedElement): boolean {
  const candidates = contentModelCandidates(container)

  return candidates.length > 0 && candidates.every(({ model }) =>
    model.forbiddenElements.includes(element.name) || forbiddenCategory(model, element) !== null || forbidsTabindex(model, element)
  )
}

function limitingContainer(container: Container): Container {
  const isTransparent = contentModelCandidates(container).at(-1)?.model.transparent

  return isTransparent && container.parent ? limitingContainer(container.parent) : container
}

function describeAllowedContent(model: HTMLContentModel): string {
  const allowed = [
    ...model.elements.map(tagName => `\`<${tagName}>\``),
    ...model.categories.map(category => `${category} content`),
  ]

  if (allowed.length === 0) return model.text ? "only allows text" : "doesn't allow any content"
  if (allowed.length === 1) return `only allows ${allowed[0]}`

  return `only allows ${allowed.slice(0, -1).join(", ")} and ${allowed.at(-1)}`
}

function disallowedChildMessage(container: Container, element: HTMLElementInfo): string {
  const message = `Element \`<${element.name}>\` cannot be placed inside element \`<${container.tagName}>\`.`
  const limiting = limitingContainer(container)
  const limit = contentModelCandidates(limiting).at(-1)

  if (!limit) return message

  const allowed = describeAllowedContent(limit.model)

  if (limiting !== container) {
    return `${message} Here, \`<${container.tagName}>\` allows the same content as \`<${limiting.tagName}>\`, which ${allowed}.`
  }

  const surrounding = limit.condition ? findConditionContainer(limit.condition, container) : null
  const place = surrounding ? `Inside \`<${surrounding.tagName}>\`, ` : ""

  return `${message} ${place}\`<${container.tagName}>\` ${allowed}.`
}

class ContentTagCollector extends Visitor {
  readonly children = new Set<string>()
  readonly descendants = new Set<string>()

  private depth = 0

  visitHTMLElementNode(node: HTMLElementNode): void {
    this.collect(node, node.body)
  }

  visitHTMLConditionalElementNode(node: HTMLConditionalElementNode): void {
    if (node.open_tag) this.collect(node.open_tag, node.body)
  }

  private collect(node: HTMLElementNode | HTMLOpenTagNode, body: Node[]): void {
    const tagName = getTagLocalName(node)

    if (tagName) {
      this.descendants.add(tagName)
      if (this.depth === 0) this.children.add(tagName)
      if (tagName === "template" || elementNamespace(tagName, "html") !== "html") return
    }

    this.depth++
    this.visitAll(body)
    this.depth--
  }
}

function collectContentTags(body: Node[]): ContentTagCollector {
  const collector = new ContentTagCollector()
  collector.visitAll(body)

  return collector
}

function accepts(container: Container | null, element: PlacedElement): boolean {
  if (!container) return true

  return allowsElement(container, element) && !findForbiddingContainer(container, element)
}

function acceptsTag(container: Container | null, tagName: string): boolean {
  const element = getHTMLElement(tagName)

  return element !== null && accepts(container, element)
}

function isPhrasing(tagName: string): boolean {
  const element = getHTMLElement(tagName)

  return !element || element.isDeprecated || element.categories.includes("phrasing")
}

function isList(tagName: string): boolean {
  return getHTMLElement(tagName)?.content?.elements.includes("li") === true
}

function isHeading(tagName: string | null): boolean {
  return tagName !== null && getHTMLElement(tagName)?.categories.includes("heading") === true
}

function replaceContainer(container: Container, target: Container, tagName: string): Container {
  if (container === target) return { tagName, parent: target.parent }

  return { ...container, parent: container.parent && replaceContainer(container.parent, target, tagName) }
}

class ContentModelAdvisor {
  private readonly container: Container
  private readonly offenseCount: number

  constructor(
    container: Container,
    private readonly element: PlacedElement,
    private readonly node: HTMLElementNode | HTMLOpenTagNode,
    private readonly body: Node[],
    private readonly blockImprovements: Map<Node[], boolean>,
  ) {
    this.container = { ...container, parent: actualContainer(container.parent) }
    this.offenseCount = PlacementSimulator.countElementOffenses(this.container, node, body)
  }

  adviceForChild(): string {
    const limiting = limitingContainer(this.container)
    const model = contentModelCandidates(limiting).at(-1)?.model

    if (!model || model.transparent) return ""

    const advice = model.categories.includes("phrasing")
      ? this.adviseForPhrasingContent(limiting)
      : limiting === this.container ? this.adviseForRestrictedChildren(model) : null

    const closesParagraph = this.container.tagName === "p" && this.element.categories.includes("flow") && !isPhrasing(this.element.name)
    const explanation = closesParagraph ? `Browsers close the \`<p>\` when the \`<${this.element.name}>\` starts.` : null

    return [explanation, advice].filter(sentence => sentence !== null).map(sentence => ` ${sentence}`).join("")
  }

  adviceForDescendant(forbidding: Container): string {
    if (this.element.name === "a" && forbidding.tagName === "button") return this.adviceForLinkInButton(forbidding)
    if (this.element.name !== "button" || forbidding.tagName !== "a") return ""

    const canMoveOut = this.improvesInside(actualContainer(forbidding.parent))
    const canUnwrap = this.improvesWithoutElement()

    if (canMoveOut && canUnwrap) return " Move the `<button>` out of the `<a>`, or remove it and style the `<a>` like a button."
    if (canMoveOut) return " Move the `<button>` out of the `<a>`."
    if (canUnwrap) return " Remove the `<button>` and style the `<a>` like a button."

    return ""
  }

  private adviceForLinkInButton(button: Container): string {
    const canMoveOut = this.improvesInside(actualContainer(button.parent))
    const canUnwrap = this.improvesWithoutContainer(button)

    if (canMoveOut && canUnwrap) return " Move the `<a>` out of the `<button>`, or remove the `<button>` and style the `<a>` like a button."
    if (canMoveOut) return " Move the `<a>` out of the `<button>`."
    if (canUnwrap) return " Remove the `<button>` and style the `<a>` like a button."

    return ""
  }

  private improvesWithoutContainer(container: Container): boolean {
    const { parent, content } = container
    if (!content) return false

    return PlacementSimulator.countContentOffenses(actualContainer(parent), content) < PlacementSimulator.countContentOffenses(container, content)
  }

  private improvesInside(container: Container | null, replacements: ReadonlyMap<string, string> = new Map()): boolean {
    if (!acceptsTag(container, replacements.get(this.element.name) ?? this.element.name)) return false

    return PlacementSimulator.countElementOffenses(container, this.node, this.body, replacements) < this.offenseCount
  }

  private improvesWithoutElement(): boolean {
    return PlacementSimulator.countContentOffenses(this.container, this.body) < this.offenseCount
  }

  private adviseForPhrasingContent(limiting: Container): string | null {
    const { tagName, parent } = limiting
    const { name } = this.element
    const isHeadingElement = isHeading(name)

    if (tagName === "button" && isHeadingElement && this.canSwapWithHeading(limiting)) {
      return `To keep the heading, put the \`<button>\` inside the \`<${name}>\`.`
    }

    const changes = [this.changeContainer(limiting), this.changeElement()].filter(change => change !== null)
    const canMoveOut = (tagName === "p" || isHeading(tagName)) && !GENERIC_TAGS.has(name) && this.improvesInside(parent)

    if (canMoveOut) {
      const change = changes.length > 0 ? `, or change ${changes.join(", or ")}` : ""

      return `Move the \`<${name}>\` out of the \`<${tagName}>\`${change}.`
    }

    return changes.length > 0 ? `Change ${changes.join(", or ")}.` : null
  }

  private canSwapWithHeading(button: Container): boolean {
    const heading = { tagName: this.element.name, parent: button.parent }

    if (!accepts(button.parent, this.element) || !acceptsTag(heading, "button")) return false

    return this.improvesWithoutElement()
  }

  private changeContainer(limiting: Container): string | null {
    const { tagName, parent } = limiting

    if (!tagName || !GENERIC_TAGS.has(tagName) || !acceptsTag(parent, "div")) return null
    if (!accepts(replaceContainer(this.container, limiting, "div"), this.element)) return null
    if (!this.improvesAsBlock(limiting)) return null

    return `the outer \`<${tagName}>\` to a \`<div>\``
  }

  private improvesAsBlock(container: Container): boolean {
    const { parent, content } = container
    if (!content) return false

    const knownImprovement = this.blockImprovements.get(content)
    if (knownImprovement !== undefined) return knownImprovement

    const isImprovement = PlacementSimulator.countContentOffenses({ tagName: "div", parent }, content) < PlacementSimulator.countContentOffenses(container, content)
    this.blockImprovements.set(content, isImprovement)

    return isImprovement
  }

  private changeElement(): string | null {
    const { name } = this.element

    if (!GENERIC_TAGS.has(name)) return null

    const blocks = [...collectContentTags(this.body).descendants].filter(tagName => !isPhrasing(tagName))

    if (!blocks.every(tagName => GENERIC_TAGS.has(tagName))) return null
    if (!this.improvesInside(this.container, new Map([name, ...blocks].map(tagName => [tagName, "span"])))) return null
    if (blocks.length === 0) return `the inner \`<${name}>\` to a \`<span>\``

    return `the inner \`<${name}>\` and every ${blocks.map(tagName => `\`<${tagName}>\``).join(" and ")} inside it to a \`<span>\``
  }

  private adviseForRestrictedChildren(model: HTMLContentModel): string | null {
    const { tagName: containerName } = this.container
    if (!containerName || isDocumentStructureTag(containerName)) return null

    if (isList(containerName)) {
      if (isList(this.element.name)) return this.adviseForNestedList()
      if (SEPARATOR_TAGS.has(this.element.name)) return `Use CSS to separate the items instead of \`<${this.element.name}>\`.`
      if (isHeading(this.element.name)) return this.improvesInside(this.container.parent) ? `Move the \`<${this.element.name}>\` out of the \`<${containerName}>\`.` : null
    }

    const { children } = collectContentTags(this.body)
    const allowedChild = model.elements.find(tagName => children.has(tagName))

    return allowedChild ? this.adviseForWrapper(containerName, allowedChild) : this.adviseToWrap(model)
  }

  private adviseForNestedList(): string | null {
    if (!this.improvesInside({ tagName: "li", parent: this.container })) return null

    return `Move the nested \`<${this.element.name}>\` into the \`<li>\` it belongs to.`
  }

  private adviseForWrapper(containerName: string, allowedChild: string): string | null {
    const { name } = this.element

    if (!this.improvesWithoutElement()) return null
    if (GENERIC_TAGS.has(name)) return `Remove the inner \`<${name}>\`, so that each \`<${allowedChild}>\` is directly inside the outer \`<${containerName}>\`.`
    if (name === "a" && accepts({ tagName: allowedChild, parent: this.container }, this.element)) return `Put the \`<a>\` inside the \`<${allowedChild}>\` instead of around it.`

    return null
  }

  private adviseToWrap(model: HTMLContentModel): string | null {
    const wrappers = model.elements.filter(tagName =>
      !NON_WRAPPING_TAGS.has(tagName) && acceptsTag(this.container, tagName) && this.improvesInside({ tagName, parent: this.container })
    )

    if (wrappers.length === 0 || wrappers.length > 2) return null
    if (wrappers[0] === "tr") return "Add a `<tr>` around the cells of the row."

    const options = wrappers.map(tagName => `${tagName === "li" ? "an" : "a"} \`<${tagName}>\``)

    return `Put the \`<${this.element.name}>\` inside ${options.join(" or ")}.`
  }
}

function forbiddenDescendant(container: Container, element: PlacedElement): { attribute?: string, content: string } {
  const { name, interactiveAttribute } = element
  const model = contentModelCandidates(container).at(-1)?.model
  const category = model ? forbiddenCategory(model, element) : null

  if (category) return { attribute: category === "interactive" ? interactiveAttribute : undefined, content: `${category} content` }
  if (!model || model.forbiddenElements.includes(name)) return { content: `\`<${name}>\` elements` }

  return { attribute: "tabindex", content: "elements with a `tabindex` attribute" }
}

function forbiddenDescendantMessage(container: Container, element: PlacedElement): string {
  const { attribute, content: reason } = forbiddenDescendant(container, element)
  const tag = attribute ? `${element.name} ${attribute}` : element.name

  return `Element \`<${tag}>\` cannot be placed inside element \`<${container.tagName}>\`. \`<${container.tagName}>\` cannot contain ${reason} at any depth.`
}

function findForbiddingContainer(container: Container | null, element: PlacedElement): Container | null {
  return findContainer(container, container => forbidsDescendant(container, element) && !isReportedByOtherRule(container, element))
}

function isReportedByOtherRule(container: Container, element: HTMLElementInfo): boolean {
  return container.tagName === element.name && ELEMENTS_WITH_A_NESTING_RULE.has(element.name)
}

function isTextOnly(tagName: string): boolean {
  return RAW_TEXT_ELEMENTS.has(tagName) || RCDATA_ELEMENTS.has(tagName)
}

function isForeignContent(content: SurroundingContent): boolean {
  return content === "svg" || content === "mathml"
}

function placementFromChain({ tags, attributes }: AncestorChain): Placement {
  let container: Container | null = null
  let content: MarkupContent = "html"

  for (const [index, tagName] of tags.entries()) {
    const namespace = elementNamespace(tagName, content)
    const isHTML = namespace === "html"

    if (isHTML && isTextOnly(tagName)) return { container: null, content: "text" }

    container = isHTML && tagName === "template" ? null : { tagName: isHTML ? tagName : null, parent: container }
    content = markupContent(tagName, namespace, attributes?.[index].encoding)
  }

  return { container, content }
}

class ValidContentModelVisitor extends BaseRuleVisitor {
  private readonly chains = this.sourceFile ? this.context.partialCallers?.contextOf(this.sourceFile).chains ?? [] : []
  private readonly placements = this.chains.map(placementFromChain)
  private readonly reportedNodes = new Set<Node>()
  private surroundingContent: SurroundingContent = "html"
  private container: Container | null = null
  private content: SurroundingContent = "html"
  private isDetached = false
  private isInsideConditional = false
  private readonly blockImprovements = new Map<Node[], boolean>()

  visitInEverySurrounding(node: Node): void {
    const surroundings = new Set(this.placements.map(({ content }) => content))

    for (const content of surroundings.size > 0 ? surroundings : ["html"] as const) {
      this.surroundingContent = content
      this.content = content
      this.blockImprovements.clear()
      this.visit(node)
    }
  }

  visitHTMLElementNode(node: HTMLElementNode): void {
    this.visitElement(node, node.body)
  }

  visitHTMLConditionalElementNode(node: HTMLConditionalElementNode): void {
    if (node.open_tag) this.visitElement(node.open_tag, node.body)
  }

  visitERBBlockNode(node: ERBBlockNode): void {
    const isDetached = isDetachedBlock(node)
    const container = isERBOutputNode(node) && !isDetached ? { tagName: null, parent: this.container } : null
    const content = isDetached ? "html" : this.content

    this.within(container, content, () => super.visitERBBlockNode(node))
  }

  visitERBIfNode(node: ERBIfNode): void {
    this.withinConditional(() => super.visitERBIfNode(node))
  }

  visitERBUnlessNode(node: ERBUnlessNode): void {
    this.withinConditional(() => super.visitERBUnlessNode(node))
  }

  visitERBCaseNode(node: ERBCaseNode): void {
    this.withinConditional(() => super.visitERBCaseNode(node))
  }

  visitERBCaseMatchNode(node: ERBCaseMatchNode): void {
    this.withinConditional(() => super.visitERBCaseMatchNode(node))
  }

  private withinConditional(visitContent: () => void): void {
    const wasInsideConditional = this.isInsideConditional

    this.isInsideConditional = true
    visitContent()
    this.isInsideConditional = wasInsideConditional
  }

  protected tagNameOf(node: HTMLElementNode | HTMLOpenTagNode): string | null {
    return getTagLocalName(node)
  }

  protected adviceForChild(container: Container, element: PlacedElement, node: HTMLElementNode | HTMLOpenTagNode, body: Node[]): string {
    return new ContentModelAdvisor(container, element, node, body, this.blockImprovements).adviceForChild()
  }

  protected adviceForDescendant(forbidding: Container, element: PlacedElement, node: HTMLElementNode | HTMLOpenTagNode, body: Node[]): string {
    return this.container ? new ContentModelAdvisor(this.container, element, node, body, this.blockImprovements).adviceForDescendant(forbidding) : ""
  }

  protected visitElement(node: HTMLElementNode | HTMLOpenTagNode, body: Node[]): void {
    const { content } = this

    if (content === "text") {
      this.visitAll(body)
      return
    }

    const tagName = this.tagNameOf(node)
    const namespace = elementNamespace(tagName, content)
    const isHTML = namespace === "html"
    const isMisplaced = (isHTML || namespace !== content) && !this.checkElement(node, tagName, body)

    if (!isHTML && namespace === content) this.checkTabindex(node, tagName, body)

    if (isHTML && tagName && isTextOnly(tagName)) return

    const isSeparateFragment = isHTML && tagName === "template"
    const parent = isMisplaced ? { tagName: null, parent: this.container, isMisplaced: true } : this.container
    const container = isSeparateFragment ? null : { tagName: isHTML ? tagName : null, parent, content: body }

    this.within(container, markupContent(tagName, namespace, getStaticAttributeValue(node, "encoding")), () => this.visitAll(body))
  }

  protected within(container: Container | null, content: SurroundingContent, visitContent: () => void): void {
    const { container: previousContainer, content: previousContent, isDetached: wasDetached } = this

    this.container = container
    this.content = content
    this.isDetached = wasDetached || container === null
    visitContent()
    this.container = previousContainer
    this.content = previousContent
    this.isDetached = wasDetached
  }

  private report(node: HTMLElementNode | HTMLOpenTagNode, message: string, chain: AncestorChain | null = null): void {
    if (this.reportedNodes.has(node)) return

    this.reportedNodes.add(node)
    this.addOffenseWithChain(message, tagNameLocation(node), chain)
  }

  private checkElement(node: HTMLElementNode | HTMLOpenTagNode, tagName: string | null, body: Node[]): boolean {
    const knownElement = tagName ? getHTMLElement(tagName) : null

    if (!knownElement || knownElement.isDeprecated) {
      this.checkTabindex(node, tagName, body)
      return true
    }

    const element = placeElement(node, knownElement)

    if (isHeadOnlyTag(element.name)) return true
    if (isBodyOnlyTag(element.name) && findContainer(this.container, container => container.tagName === "head")) return true

    if (this.container && !allowsElement(this.container, element)) {
      this.report(node, `${disallowedChildMessage(this.container, element)}${this.adviceForChild(this.container, element, node, body)}`)
      return false
    }

    this.checkAncestors(node, element, body)

    return true
  }

  private checkTabindex(node: HTMLElementNode | HTMLOpenTagNode, tagName: string | null, body: Node[]): void {
    if (!tagName || !isAttributeAlwaysPresent(node, "tabindex")) return

    this.checkAncestors(node, { ...elementWithoutContentModel(tagName), hasTabindex: true }, body)
  }

  private checkAncestors(node: HTMLElementNode | HTMLOpenTagNode, element: PlacedElement, body: Node[]): void {
    const forbiddingContainer = findForbiddingContainer(this.container, element)

    if (forbiddingContainer) {
      this.report(node, `${forbiddenDescendantMessage(forbiddingContainer, element)}${this.adviceForDescendant(forbiddingContainer, element, node, body)}`)
    } else {
      this.checkCallSites(node, element)
    }
  }

  private checkCallSites(node: HTMLElementNode | HTMLOpenTagNode, element: PlacedElement): void {
    if (this.isDetached) return

    const containers = this.placements.map(({ container, content }) =>
      content !== this.surroundingContent && isForeignContent(content) ? null : container
    )
    const forbiddingContainers = containers.map(container => findForbiddingContainer(container, element))
    const isConditional = this.isInsideConditional || isHTMLOpenTagNode(node)

    if (isConditional && forbiddingContainers.includes(null)) return

    for (const [index, chain] of this.chains.entries()) {
      const forbiddingContainer = forbiddingContainers[index]
      if (!forbiddingContainer) continue

      const { tagName } = forbiddingContainer
      const isInsideAtEveryCallSite = containers.every(container => findContainer(container, container => container.tagName === tagName))
      const callSites = isInsideAtEveryCallSite ? "Every call site renders" : "At least one call site renders"

      this.report(node, `${forbiddenDescendantMessage(forbiddingContainer, element)} ${callSites} this file inside \`<${tagName}>\`.`, chain)
      return
    }
  }
}

class PlacementSimulator extends ValidContentModelVisitor {
  private replacements: ReadonlyMap<string, string> = new Map()

  static countElementOffenses(container: Container | null, node: HTMLElementNode | HTMLOpenTagNode, body: Node[], replacements: ReadonlyMap<string, string> = new Map()): number {
    const simulator = new PlacementSimulator(HTMLValidContentModelRule.ruleName)

    simulator.replacements = replacements
    simulator.within(container, "html", () => simulator.visitElement(node, body))

    return simulator.offenses.length
  }

  static countContentOffenses(container: Container | null, body: Node[]): number {
    const simulator = new PlacementSimulator(HTMLValidContentModelRule.ruleName)

    simulator.within(container, "html", () => simulator.visitAll(body))

    return simulator.offenses.length
  }

  protected tagNameOf(node: HTMLElementNode | HTMLOpenTagNode): string | null {
    const tagName = super.tagNameOf(node)

    return tagName ? this.replacements.get(tagName) ?? tagName : null
  }

  protected adviceForChild(): string {
    return ""
  }

  protected adviceForDescendant(): string {
    return ""
  }
}

export class HTMLValidContentModelRule extends ParserRule {
  static ruleName = "html-valid-content-model"
  static needsPartialCallerIndex = true
  static introducedIn = this.version("unreleased")
  static defaultEnabledIn = this.version("unreleased")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error",
      exclude: ["**/*.xml", "**/*.xml.erb"],
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      action_view_helpers: true,
      iteration_nodes: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new ValidContentModelVisitor(this.ruleName, context)

    visitor.visitInEverySurrounding(result.value)

    return visitor.offenses
  }
}
