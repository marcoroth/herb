import { BaseRuleVisitor, isBodyOnlyTag, isHeadOnlyTag, tagNameLocation } from "../utils/rule-utils.js"
import { MATHML_HTML_INTEGRATION_POINT_ENCODINGS, MATHML_TEXT_INTEGRATION_POINTS, RAW_TEXT_ELEMENTS, RCDATA_ELEMENTS, SVG_HTML_INTEGRATION_POINTS, getHTMLElement, getStaticAttributeValue, getTagLocalName, isERBOutputNode, isHTMLOpenTagNode, Visitor } from "@herb-tools/core"

import { ParserRule } from "../types.js"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { AncestorChain } from "@herb-tools/analysis"
import type { ERBBlockNode, ERBCaseMatchNode, ERBCaseNode, ERBIfNode, ERBUnlessNode, HTMLConditionalElementNode, HTMLContentCategory, HTMLContentCondition, HTMLContentModel, HTMLElementInfo, HTMLElementNode, HTMLOpenTagNode, Node, ParseResult, ParserOptions } from "@herb-tools/core"

type Namespace = "html" | "svg" | "mathml"
type ConditionMatch = "always" | "never" | "unknown"

interface Container {
  tagName: string | null
  parent: Container | null
}

interface ContentModelCandidate {
  model: HTMLContentModel
  condition: HTMLContentCondition | null
}

const DOCUMENT_STRUCTURE_TAGS = new Set(["html", "head", "body"])
const UNRESTRICTED_CONTENT_TAGS = new Set(["template", "svg", "math"])
const ELEMENTS_WITH_A_NESTING_RULE = new Set(["a", "form"])

const GENERIC_CONTAINERS = new Set(["p", "span"])
const GENERIC_BLOCKS = new Set(["div", "p"])
const GENERIC_WRAPPERS = new Set(["div", "span"])
const LIST_TAGS = new Set(["ul", "ol", "menu"])
const SEPARATOR_TAGS = new Set(["br", "hr"])

function findContainer(container: Container | null, predicate: (container: Container) => boolean): Container | null {
  for (let current = container; current; current = current.parent) {
    if (predicate(current)) return current
  }

  return null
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
    const isInsideDocument = findContainer(parent, ({ tagName }) => tagName !== null && DOCUMENT_STRUCTURE_TAGS.has(tagName))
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

function forbidsDescendant(container: Container, element: HTMLElementInfo): boolean {
  const candidates = contentModelCandidates(container)

  return candidates.length > 0 && candidates.every(({ model }) =>
    model.forbiddenElements.includes(element.name) || forbiddenCategory(model, element) !== null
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
      if (UNRESTRICTED_CONTENT_TAGS.has(tagName)) return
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

function allowsTag(container: Container | null, tagName: string): boolean {
  const element = getHTMLElement(tagName)

  return element !== null && (container === null || allowsElement(container, element))
}

function isPhrasing(tagName: string): boolean {
  const element = getHTMLElement(tagName)

  return !element || element.isDeprecated || element.categories.includes("phrasing")
}

function suggestChangingContainer(container: Container, element: HTMLElementInfo): string | null {
  const { tagName, parent } = container

  if (!tagName || !GENERIC_CONTAINERS.has(tagName)) return null
  if (!allowsTag(parent, "div") || !allowsElement({ tagName: "div", parent }, element)) return null

  return `the outer \`<${tagName}>\` to a \`<div>\``
}

function suggestChangingElement(container: Container, element: HTMLElementInfo, body: Node[]): string | null {
  if (!GENERIC_BLOCKS.has(element.name) || !allowsTag(container, "span")) return null

  const blocks = [...collectContentTags(body).descendants].filter(tagName => !isPhrasing(tagName))

  if (!blocks.every(tagName => GENERIC_BLOCKS.has(tagName))) return null
  if (blocks.length === 0) return `the inner \`<${element.name}>\` to a \`<span>\``

  return `the inner \`<${element.name}>\` and every ${blocks.map(tagName => `\`<${tagName}>\``).join(" and ")} inside it to a \`<span>\``
}

function suggestForList(listTagName: string, element: HTMLElementInfo): string | null {
  if (LIST_TAGS.has(element.name)) return `Move the nested \`<${element.name}>\` into the \`<li>\` it belongs to.`
  if (SEPARATOR_TAGS.has(element.name)) return `Use CSS to separate the items instead of \`<${element.name}>\`.`
  if (element.categories.includes("heading")) return `Move the \`<${element.name}>\` out of the \`<${listTagName}>\`.`

  return null
}

function suggestForRestrictedChildren(container: Container, element: HTMLElementInfo, model: HTMLContentModel, body: Node[]): string | null {
  const { tagName: containerName } = container
  if (!containerName || DOCUMENT_STRUCTURE_TAGS.has(containerName)) return null

  const listSuggestion = LIST_TAGS.has(containerName) ? suggestForList(containerName, element) : null
  if (listSuggestion) return listSuggestion

  const { children } = collectContentTags(body)
  const allowedChild = model.elements.find(tagName => children.has(tagName))

  if (allowedChild) {
    if (GENERIC_WRAPPERS.has(element.name)) return `Remove the inner \`<${element.name}>\`, so that each \`<${allowedChild}>\` is directly inside the outer \`<${containerName}>\`.`
    if (element.name === "a") return `Put the \`<a>\` inside the \`<${allowedChild}>\` instead of around it.`

    return null
  }

  const wrappers = model.elements.filter(tagName => tagName !== "caption" && allowsElement({ tagName, parent: container }, element))

  if (wrappers.length === 0 || wrappers.length > 2) return null
  if (wrappers[0] === "tr") return "Add a `<tr>` around the cells of the row."

  const options = wrappers.map(tagName => `${tagName === "li" ? "an" : "a"} \`<${tagName}>\``)

  return `Put the \`<${element.name}>\` inside ${options.join(" or ")}.`
}

function suggestForPhrasingContent(container: Container, element: HTMLElementInfo, body: Node[]): string | null {
  const { tagName, parent } = container
  const changes = [suggestChangingContainer(container, element), suggestChangingElement(container, element, body)].filter(change => change !== null)
  const canMoveOut = (tagName === "p" || (tagName !== null && getHTMLElement(tagName)?.categories.includes("heading"))) && allowsTag(parent, element.name)

  if (tagName === "button" && element.categories.includes("heading") && allowsTag(parent, element.name)) {
    return `To keep the heading, put the \`<button>\` inside the \`<${element.name}>\`.`
  }

  if (canMoveOut && !GENERIC_BLOCKS.has(element.name)) {
    const change = changes.length > 0 ? `, or change ${changes.join(", or ")}` : ""

    return `Move the \`<${element.name}>\` out of the \`<${tagName}>\`${change}.`
  }

  return changes.length > 0 ? `Change ${changes.join(", or ")}.` : null
}

function suggestion(container: Container, element: HTMLElementInfo, body: Node[]): string {
  const limiting = limitingContainer(container)
  const model = contentModelCandidates(limiting).at(-1)?.model

  if (!model || model.transparent) return ""

  const advice = model.categories.includes("phrasing")
    ? suggestForPhrasingContent(limiting, element, body)
    : limiting === container ? suggestForRestrictedChildren(container, element, model, body) : null

  const closesParagraph = container.tagName === "p" && element.categories.includes("flow") && !isPhrasing(element.name)
  const explanation = closesParagraph ? `Browsers close the \`<p>\` when the \`<${element.name}>\` starts.` : null

  return [explanation, advice].filter(sentence => sentence !== null).map(sentence => ` ${sentence}`).join("")
}

function forbiddenDescendantMessage(container: Container, element: HTMLElementInfo): string {
  const model = contentModelCandidates(container).at(-1)?.model
  const category = model ? forbiddenCategory(model, element) : null
  const reason = category ? `${category} content` : `\`<${element.name}>\` elements`

  return `Element \`<${element.name}>\` cannot be placed inside element \`<${container.tagName}>\`. \`<${container.tagName}>\` cannot contain ${reason} at any depth.`
}

function findForbiddingContainer(container: Container | null, element: HTMLElementInfo): Container | null {
  return findContainer(container, container => forbidsDescendant(container, element) && !isReportedByOtherRule(container, element))
}

function isReportedByOtherRule(container: Container, element: HTMLElementInfo): boolean {
  return container.tagName === element.name && ELEMENTS_WITH_A_NESTING_RULE.has(element.name)
}

function namespaceOf(tagName: string | null, surrounding: Namespace): Namespace {
  if (surrounding === "svg") return "svg"
  if (tagName === "svg") return "svg"
  if (tagName === "math") return "mathml"

  return surrounding
}

function contentNamespaceOf(tagName: string | null, namespace: Namespace, encodingAttribute?: string | null): Namespace {
  if (!tagName) return namespace
  if (namespace === "svg") return SVG_HTML_INTEGRATION_POINTS.has(tagName) ? "html" : "svg"
  if (namespace === "html") return "html"
  if (MATHML_TEXT_INTEGRATION_POINTS.has(tagName)) return "html"

  const encoding = encodingAttribute?.toLowerCase()
  const isHTMLIntegrationPoint = encoding !== undefined && MATHML_HTML_INTEGRATION_POINT_ENCODINGS.get(tagName)?.includes(encoding)

  return isHTMLIntegrationPoint ? "html" : "mathml"
}

function isTextOnly(tagName: string): boolean {
  return RAW_TEXT_ELEMENTS.has(tagName) || RCDATA_ELEMENTS.has(tagName)
}

function containerFromChain({ tags }: AncestorChain): Container | null {
  let container: Container | null = null
  let surroundingNamespace: Namespace = "html"

  for (const tagName of tags) {
    const namespace = namespaceOf(tagName, surroundingNamespace)
    const isHTML = namespace === "html"

    if (isHTML && isTextOnly(tagName)) return null

    container = isHTML && tagName === "template" ? null : { tagName: isHTML ? tagName : null, parent: container }
    surroundingNamespace = contentNamespaceOf(tagName, namespace)
  }

  return surroundingNamespace === "html" ? container : null
}

class ValidContentModelVisitor extends BaseRuleVisitor {
  private container: Container | null = null
  private namespace: Namespace = "html"
  private isDetached = false
  private isInsideConditional = false

  visitHTMLElementNode(node: HTMLElementNode): void {
    this.visitElement(node, node.body)
  }

  visitHTMLConditionalElementNode(node: HTMLConditionalElementNode): void {
    if (node.open_tag) this.visitElement(node.open_tag, node.body)
  }

  visitERBBlockNode(node: ERBBlockNode): void {
    const container = isERBOutputNode(node) ? { tagName: null, parent: this.container } : null

    this.within(container, this.namespace, () => super.visitERBBlockNode(node))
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

  private visitElement(node: HTMLElementNode | HTMLOpenTagNode, body: Node[]): void {
    const tagName = getTagLocalName(node)
    const namespace = namespaceOf(tagName, this.namespace)
    const isHTML = namespace === "html"
    const isMisplaced = (isHTML || namespace !== this.namespace) && !this.checkElement(node, tagName, body)

    if (isHTML && tagName && isTextOnly(tagName)) return

    const isSeparateFragment = isHTML && tagName === "template"
    const parent = isMisplaced ? { tagName: null, parent: this.container } : this.container
    const container = isSeparateFragment ? null : { tagName: isHTML ? tagName : null, parent }

    this.within(container, contentNamespaceOf(tagName, namespace, getStaticAttributeValue(node, "encoding")), () => this.visitAll(body))
  }

  private within(container: Container | null, namespace: Namespace, visitContent: () => void): void {
    const { container: previousContainer, namespace: previousNamespace, isDetached: wasDetached } = this

    this.container = container
    this.namespace = namespace
    this.isDetached = wasDetached || container === null
    visitContent()
    this.container = previousContainer
    this.namespace = previousNamespace
    this.isDetached = wasDetached
  }

  private checkElement(node: HTMLElementNode | HTMLOpenTagNode, tagName: string | null, body: Node[]): boolean {
    const element = tagName ? getHTMLElement(tagName) : null

    if (!element || element.isDeprecated) return true
    if (isHeadOnlyTag(element.name)) return true
    if (isBodyOnlyTag(element.name) && findContainer(this.container, container => container.tagName === "head")) return true

    if (this.container && !allowsElement(this.container, element)) {
      this.addOffense(`${disallowedChildMessage(this.container, element)}${suggestion(this.container, element, body)}`, tagNameLocation(node))
      return false
    }

    const forbiddingContainer = findForbiddingContainer(this.container, element)

    if (forbiddingContainer) {
      const isButtonInsideLink = element.name === "button" && forbiddingContainer.tagName === "a"
      const advice = isButtonInsideLink ? " Move the `<button>` out of the `<a>`, or remove it and style the `<a>` like a button." : ""

      this.addOffense(`${forbiddenDescendantMessage(forbiddingContainer, element)}${advice}`, tagNameLocation(node))
    } else {
      this.checkCallSites(node, element)
    }

    return true
  }

  private checkCallSites(node: HTMLElementNode | HTMLOpenTagNode, element: HTMLElementInfo): void {
    if (this.isDetached || !this.sourceFile) return

    const chains = this.context.partialCallers?.contextOf(this.sourceFile).chains ?? []
    const forbiddingContainers = chains.map(chain => findForbiddingContainer(containerFromChain(chain), element))
    const isConditional = this.isInsideConditional || isHTMLOpenTagNode(node)

    if (isConditional && forbiddingContainers.includes(null)) return

    for (const [index, chain] of chains.entries()) {
      const forbiddingContainer = forbiddingContainers[index]
      if (!forbiddingContainer) continue

      const { tagName } = forbiddingContainer
      const isInsideAtEveryCallSite = chains.every(({ tags }) => tagName !== null && tags.includes(tagName))
      const callSites = isInsideAtEveryCallSite ? "Every call site renders" : "At least one call site renders"

      this.addOffenseWithChain(`${forbiddenDescendantMessage(forbiddingContainer, element)} ${callSites} this file inside \`<${tagName}>\`.`, tagNameLocation(node), chain)
      return
    }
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

    visitor.visit(result.value)

    return visitor.offenses
  }
}
