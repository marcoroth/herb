import { BaseRuleVisitor, attributeNameLocation, attributeValueLocation, tagNameLocation } from "../utils/rule-utils.js"
import { ParserRule } from "../types.js"
import { slotsDirectiveMode } from "../utils/state-directives-utils.js"
import { forEachAttribute, getAttributeName, getStaticAttributeValueContent, getTagName, hasDynamicOutput, getAttributeValueNodes, isHTMLElementNode, isBuiltInComponent, isComponentTagName, componentAttribute, COMPONENT_DEFINITIONS, DEFERRED_COMPONENTS } from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { ParseResult, ParserOptions, ERBCommentNode, ERBContentNode, HTMLElementNode, HTMLAttributeNode, Node, BuiltInComponent } from "@herb-tools/core"
import type * as Nodes from "@herb-tools/core"

const WHOLE_NUMBER = /^\d+$/

function componentName(node: Node): string | null {
  if (!isHTMLElementNode(node)) return null

  const name = getTagName(node)

  if (!isComponentTagName(name)) return null

  return name
}

class SlotsDirectiveChecker extends BaseRuleVisitor {
  public declaresSlots = false

  visitERBCommentNode(node: ERBCommentNode): void {
    if (slotsDirectiveMode(node) !== null) {
      this.declaresSlots = true
    }
  }
}

class SlotsValidComponentsVisitor extends BaseRuleVisitor {
  private elementStack: (string | null)[] = []
  private iterationDepth = 0

  visitERBIterationBlockNode(node: Nodes.ERBIterationBlockNode): void {
    this.iterationDepth += 1
    super.visitERBIterationBlockNode(node)
    this.iterationDepth -= 1
  }

  visitHTMLElementNode(node: HTMLElementNode): void {
    const name = componentName(node)

    if (!name) {
      this.elementStack.push(null)
      super.visitHTMLElementNode(node)
      this.elementStack.pop()

      return
    }

    this.checkComponent(node, name)

    this.elementStack.push(name)
    super.visitHTMLElementNode(node)
    this.elementStack.pop()
  }

  private parentComponent(): string | null {
    return this.elementStack[this.elementStack.length - 1] ?? null
  }

  private checkComponent(node: HTMLElementNode, name: string): void {
    if (!isBuiltInComponent(name)) {
      this.addOffense(
        `\`<${name}>\` is not a component Herb knows.`,
        tagNameLocation(node),
      )

      return
    }

    if (name === "Fallback") {
      this.checkFallback(node)

      return
    }

    this.checkAttributes(node, name)
    this.checkFallbacks(node, name)

    if (name === "Fragment" && this.parentComponent() === "Fallback") {
      this.addOffense(
        "A `<Fragment>` sits inside a `<Fallback>`, which renders once and stays static, so nothing inside it can stay live.",
        tagNameLocation(node),
      )
    }

    if (DEFERRED_COMPONENTS.has(name) && this.iterationDepth > 0) {
      this.addOffense(
        `A \`<${name}>\` sits inside a collection, and a deferred block cannot stand per item yet.`,
        tagNameLocation(node),
      )
    }
  }

  private checkFallback(node: HTMLElementNode): void {
    const inside = this.parentComponent()

    if (inside === null || inside === "Fallback") {
      this.addOffense(
        "`<Fallback>` sits outside a `<Fragment>`, so there is nothing for it to stand in for.",
        tagNameLocation(node),
      )
    }

    const [attribute] = this.attributesOf(node)

    if (attribute) {
      this.addOffense(
        "`<Fallback>` takes no attributes yet.",
        attributeNameLocation(attribute),
      )
    }
  }

  private checkAttributes(node: HTMLElementNode, name: BuiltInComponent): void {
    const allowed = COMPONENT_DEFINITIONS[name].attributes.map((attribute) => attribute.name)
    const attributes = this.attributesOf(node)

    const unsupported = attributes.find((attribute) => !allowed.includes(getAttributeName(attribute) ?? ""))

    if (unsupported) {
      this.addOffense(
        `\`<${name}>\` only takes ${allowed.map((attribute) => `\`${attribute}\``).join(" and ")}.`,
        attributeNameLocation(unsupported),
      )
    }

    for (const attribute of attributes) {
      const attributeName = getAttributeName(attribute)

      if (!attributeName || !allowed.includes(attributeName)) continue
      if (getAttributeValueNodes(attribute).some((valueNode) => hasDynamicOutput([valueNode]))) continue

      const value = getStaticAttributeValueContent(attribute) ?? ""

      if (componentAttribute(name, attributeName)?.type === "milliseconds" && !WHOLE_NUMBER.test(value.trim())) {
        this.addOffense(
          `\`${attributeName}\` on a \`<${name}>\` takes a whole number of milliseconds.`,
          attributeValueLocation(attribute),
        )
      }

      if (name === "Fragment" && attributeName === "on" && value.split(/[,\s]+/).filter((state) => state !== "").length === 0) {
        this.addOffense(
          "`on` names the states that mask this `<Fragment>`, and it names none.",
          attributeValueLocation(attribute),
        )
      }
    }
  }

  private checkFallbacks(node: HTMLElementNode, name: string): void {
    const fallbacks = node.body.filter(isHTMLElementNode).filter((child) => componentName(child) === "Fallback")

    if (fallbacks.length > 1) {
      this.addOffense(
        `A \`<${name}>\` holds ${fallbacks.length} \`<Fallback>\` elements, and it can only stand one in.`,
        tagNameLocation(fallbacks[1]),
      )
    }

    if (name === "Fragment" && fallbacks.length === 0) {
      this.addOffense(
        "`<Fragment>` holds no `<Fallback>`, so it wraps nothing and compiles away.",
        tagNameLocation(node),
        undefined,
        "warning",
      )
    }
  }

  private attributesOf(node: HTMLElementNode): HTMLAttributeNode[] {
    const attributes: HTMLAttributeNode[] = []

    if (node.open_tag) {
      forEachAttribute(node.open_tag, (attribute) => attributes.push(attribute))
    }

    return attributes
  }
}

export class HerbSlotsValidComponentsRule extends ParserRule {
  static ruleName = "herb-slots-valid-components"
  static introducedIn = this.version("0.11.0")
  static defaultEnabledIn = this.version("0.11.0")

  get parserOptions(): Partial<ParserOptions> {
    return {
      iteration_nodes: true
    }
  }

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error"
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const directive = new SlotsDirectiveChecker(this.ruleName, context)

    directive.visit(result.value)

    if (!directive.declaresSlots) return []

    const visitor = new SlotsValidComponentsVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
