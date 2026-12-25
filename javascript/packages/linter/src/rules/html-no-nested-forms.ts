import { ElementStackVisitor, erbTagLocation, tagNameLocation, locationFromPrismLocation } from "../utils/rule-utils.js"
import { getHelpersForTag, getTagLocalName, isERBBlockNode, isERBOutputNode, isPrismNodeType, PrismVisitor } from "@herb-tools/core"
import { ParserRule } from "../types.js"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { HTMLElementNode, ERBBlockNode, ERBContentNode, ParseResult, ParserOptions, PrismNode, PrismNodes, Location } from "@herb-tools/core"

const FORM_HELPERS = new Set(getHelpersForTag("form").filter(helper => !helper.supported).flatMap(helper => [helper.name, ...helper.aliases]))

class FormHelperCallCollector extends PrismVisitor {
  public call: PrismNodes.CallNode | null = null

  constructor(private readonly ignoredBlock: PrismNode | null = null) {
    super()
  }

  visitBlockNode(node: PrismNodes.BlockNode): void {
    if (node === this.ignoredBlock) return

    this.visitChildNodes(node)
  }

  visitCallNode(node: PrismNode): void {
    if (this.call) return

    if (!node.receiver && FORM_HELPERS.has(node.name)) {
      this.call = node
      return
    }

    this.visitChildNodes(node)
  }
}

class NestedFormVisitor extends ElementStackVisitor {
  private formDepth = 0

  visitHTMLElementNode(node: HTMLElementNode): void {
    if (getTagLocalName(node) !== "form") {
      super.visitHTMLElementNode(node)
      return
    }

    if (this.formDepth > 0) {
      this.addOffense(
        "Nested `<form>` elements are not allowed. Move the inner `<form>` outside of the enclosing `<form>`, or associate its controls using the `form` attribute.",
        tagNameLocation(node),
      )
    } else {
      const verdict = this.isRenderedInsideElement("form")

      if (verdict === "always") {
        this.addOffenseWithCallChain(
          "Nested `<form>` elements are not allowed. Every call site renders this file inside a `<form>`, so associate its controls using the `form` attribute instead.",
          tagNameLocation(node),
        )
      } else if (verdict === "mixed") {
        this.addOffenseWithCallChain(
          "Nested `<form>` elements are not allowed. At least one call site renders this file inside a `<form>`.",
          tagNameLocation(node),
          this.renderedChainInside("form"),
        )
      }
    }

    this.formDepth++
    super.visitHTMLElementNode(node)
    this.formDepth--
  }

  // TODO: remove once we support transforming all the Action View form helpers
  visitERBBlockNode(node: ERBBlockNode): void {
    const call = this.formHelperCall(node)

    if (!call) {
      super.visitERBBlockNode(node)
      return
    }

    this.checkNestedHelper(call.name, this.helperLocation(node, call))

    this.formDepth++
    super.visitERBBlockNode(node)
    this.formDepth--
  }

  // TODO: remove once we support transforming all the Action View form helpers
  visitERBContentNode(node: ERBContentNode): void {
    const call = this.formHelperCall(node)

    if (call) {
      this.checkNestedHelper(call.name, this.helperLocation(node, call))
    }

    super.visitERBContentNode(node)
  }

  private checkNestedHelper(helperName: string, location: Location): void {
    if (this.formDepth > 0) {
      this.addOffense(
        `\`${helperName}\` renders its own \`<form>\` element and cannot be nested inside another \`<form>\`. Move it outside of the enclosing \`<form>\`.`,
        location,
      )

      return
    }

    const verdict = this.isRenderedInsideElement("form")

    if (verdict === "always") {
      this.addOffenseWithCallChain(
        `\`${helperName}\` renders its own \`<form>\` element and cannot be nested inside another \`<form>\`. Every call site renders this file inside a \`<form>\`.`,
        location,
      )
    } else if (verdict === "mixed") {
      this.addOffenseWithCallChain(
        `\`${helperName}\` renders its own \`<form>\` element and cannot be nested inside another \`<form>\`. At least one call site renders this file inside a \`<form>\`.`,
        location,
        this.renderedChainInside("form"),
      )
    }
  }

  private formHelperCall(node: ERBBlockNode | ERBContentNode): PrismNodes.CallNode | null {
    if (!isERBOutputNode(node)) return null

    const prismNode = node.prismNode
    if (!prismNode) return null

    const ignoredBlock = isERBBlockNode(node) && isPrismNodeType(prismNode.block, "BlockNode") ? prismNode.block : null
    const collector = new FormHelperCallCollector(ignoredBlock)
    collector.visit(prismNode)

    return collector.call
  }

  private helperLocation(node: ERBBlockNode | ERBContentNode, call: PrismNodes.CallNode): Location {
    const { source } = node
    const { messageLoc } = call

    if (!source || !messageLoc) return erbTagLocation(node)

    return locationFromPrismLocation(source, messageLoc)
  }
}

export class HTMLNoNestedFormsRule extends ParserRule {
  static ruleName = "html-no-nested-forms"
  static needsPartialCallerIndex = true
  static introducedIn = this.version("0.11.0")
  static defaultEnabledIn = this.version("0.11.0")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error",
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      action_view_helpers: true,
      prism_nodes: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new NestedFormVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
