import { BaseRuleVisitor, isBodyOnlyTag, isHeadOnlyTag, tagNameLocation } from "../utils/rule-utils.js"
import { MATHML_HTML_INTEGRATION_POINT_ENCODINGS, MATHML_TEXT_INTEGRATION_POINTS, RAW_TEXT_ELEMENTS, RCDATA_ELEMENTS, SVG_HTML_INTEGRATION_POINTS, getHTMLElement, getStaticAttributeValue, getTagLocalName, isERBOutputNode, isHTMLOpenTagNode } from "@herb-tools/core"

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

function forbiddenDescendantMessage(container: Container, element: HTMLElementInfo): string {
  const model = contentModelCandidates(container).at(-1)?.model
  const category = model ? forbiddenCategory(model, element) : null
  const reason = category ? `${category} content` : `\`<${element.name}>\` elements`

  return `Element \`<${element.name}>\` cannot be placed inside element \`<${container.tagName}>\`. \`<${container.tagName}>\` cannot contain ${reason} at any depth.`
}

function containerFromChain(chain: AncestorChain): Container | null {
  if (chain.tags.some(tagName => UNRESTRICTED_CONTENT_TAGS.has(tagName))) return null

  return chain.tags.reduce<Container | null>((parent, tagName) => ({ tagName, parent }), null)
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

function contentNamespaceOf(node: HTMLElementNode | HTMLOpenTagNode, tagName: string | null, namespace: Namespace): Namespace {
  if (!tagName) return namespace
  if (namespace === "svg") return SVG_HTML_INTEGRATION_POINTS.has(tagName) ? "html" : "svg"
  if (namespace === "html") return "html"
  if (MATHML_TEXT_INTEGRATION_POINTS.has(tagName)) return "html"

  const encoding = getStaticAttributeValue(node, "encoding")?.toLowerCase()
  const isHTMLIntegrationPoint = encoding !== undefined && MATHML_HTML_INTEGRATION_POINT_ENCODINGS.get(tagName)?.includes(encoding)

  return isHTMLIntegrationPoint ? "html" : "mathml"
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
    const isMisplaced = (isHTML || namespace !== this.namespace) && !this.checkElement(node, tagName)

    if (isHTML && tagName && (RAW_TEXT_ELEMENTS.has(tagName) || RCDATA_ELEMENTS.has(tagName))) return

    const isSeparateFragment = isHTML && tagName === "template"
    const parent = isMisplaced ? { tagName: null, parent: this.container } : this.container
    const container = isSeparateFragment ? null : { tagName: isHTML ? tagName : null, parent }

    this.within(container, contentNamespaceOf(node, tagName, namespace), () => this.visitAll(body))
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

  private checkElement(node: HTMLElementNode | HTMLOpenTagNode, tagName: string | null): boolean {
    const element = tagName ? getHTMLElement(tagName) : null

    if (!element || element.isDeprecated) return true
    if (isHeadOnlyTag(element.name)) return true
    if (isBodyOnlyTag(element.name) && findContainer(this.container, container => container.tagName === "head")) return true

    if (this.container && !allowsElement(this.container, element)) {
      this.addOffense(disallowedChildMessage(this.container, element), tagNameLocation(node))
      return false
    }

    const forbiddingContainer = findForbiddingContainer(this.container, element)

    if (forbiddingContainer) {
      this.addOffense(forbiddenDescendantMessage(forbiddingContainer, element), tagNameLocation(node))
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
