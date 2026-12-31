import { ParserRule } from "../types.js"
import { ElementStackVisitor, isJavaScriptTagBlock } from "../utils/rule-utils.js"
import { isStoredBlockCall, openedBlockCall } from "../utils/prism-rule-utils.js"
import { PrismVisitor, isERBBlockNode, isERBOutputNode, isPrismNodeType, locationFromByteOffset } from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { ParseResult, ParserOptions, ERBBlockNode, ERBContentNode, ERBEndNode, PrismNode, Location } from "@herb-tools/core"

const RAW_TEXT_ELEMENTS = new Set([
  "title",
  "textarea",
  "script",
  "style",
  "xmp",
  "iframe",
  "noembed",
  "noframes",
  "listing",
  "plaintext",
])

function isHTMLSafeOnStringLiteral(node: PrismNode): boolean {
  return isPrismNodeType(node.receiver, "StringNode")
}

function isInsideTag(call: PrismNode, tag: ERBContentNode | ERBBlockNode | ERBEndNode | null): boolean {
  if (!tag?.tag_opening || !tag.tag_closing) return false

  const offset = call.messageLoc.startOffset

  return offset >= tag.tag_opening.range.to && offset < tag.tag_closing.range.from
}

class UnsafeRawCallCollector extends PrismVisitor {
  public readonly rawCalls: PrismNode[] = []
  public readonly htmlSafeCalls: PrismNode[] = []

  override visit(node: PrismNode): void {
    if (!node) return

    super.visit(node)
  }

  visitCallNode(node: PrismNode): void {
    if (node.name === "raw" && !node.receiver) {
      this.rawCalls.push(node)
    }

    if (node.name === "html_safe" && !isHTMLSafeOnStringLiteral(node)) {
      this.htmlSafeCalls.push(node)
    }

    this.visitChildNodes(node)
  }
}

class ERBNoUnsafeRawVisitor extends ElementStackVisitor {
  private isInsideJavaScriptTag = false

  visitERBBlockNode(node: ERBBlockNode): void {
    const wasInsideJavaScriptTag = this.isInsideJavaScriptTag

    this.checkOutput(node)

    if (isJavaScriptTagBlock(node)) {
      this.isInsideJavaScriptTag = true
    } else if (this.isInsideJavaScriptTag && isStoredBlockCall(openedBlockCall(node), isERBOutputNode(node))) {
      this.isInsideJavaScriptTag = false
    }

    super.visitERBBlockNode(node)

    this.isInsideJavaScriptTag = wasInsideJavaScriptTag
  }

  visitERBContentNode(node: ERBContentNode): void {
    this.checkOutput(node)
  }

  private checkOutput(node: ERBContentNode | ERBBlockNode): void {
    if (this.isInsideJavaScriptTag) return
    if (this.isInsideElementAcrossCallers(...RAW_TEXT_ELEMENTS) === "always") return
    if (!isERBOutputNode(node)) return

    const prismNode = node.prismNode
    const source = node.source
    if (!prismNode || !source) return

    const collector = new UnsafeRawCallCollector()
    collector.visit(prismNode)

    // The Prism node of a block also covers the tags in its body, which are visited on their own.
    const ownTags = isERBBlockNode(node) ? [node, node.end_node] : [node]
    const isInOwnTags = (call: PrismNode) => ownTags.some(tag => isInsideTag(call, tag))

    for (const call of collector.rawCalls.filter(isInOwnTags)) {
      this.addOffense(
        "Avoid `raw()` in ERB output. It bypasses HTML escaping and can cause cross-site scripting (XSS) vulnerabilities.",
        this.callLocation(source, call, node.location),
      )
    }

    for (const call of collector.htmlSafeCalls.filter(isInOwnTags)) {
      this.addOffense(
        "Avoid `.html_safe` in ERB output. It bypasses HTML escaping and can cause cross-site scripting (XSS) vulnerabilities.",
        this.htmlSafeLocation(source, call, node.location),
      )
    }
  }

  private callLocation(source: string, node: PrismNode, fallback: Location): Location {
    const location = node.location
    if (!location) return fallback

    return locationFromByteOffset(source, location.startOffset, location.length)
  }

  private htmlSafeLocation(source: string, node: PrismNode, fallback: Location): Location {
    const operatorLocation = node.callOperatorLoc
    const messageLocation = node.messageLoc

    if (operatorLocation && messageLocation) {
      const startOffset = operatorLocation.startOffset
      const length = messageLocation.startOffset + messageLocation.length - startOffset

      return locationFromByteOffset(source, startOffset, length)
    }

    if (messageLocation) {
      return locationFromByteOffset(source, messageLocation.startOffset, messageLocation.length)
    }

    return this.callLocation(source, node, fallback)
  }
}

export class ERBNoUnsafeRawRule extends ParserRule {
  static ruleName = "erb-no-unsafe-raw"
  static needsPartialCallerIndex = true
  static introducedIn = this.version("0.9.0")
  static defaultEnabledIn = this.version("0.9.0")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error"
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      prism_nodes: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new ERBNoUnsafeRawVisitor(this.ruleName, context)
    visitor.visit(result.value)
    return visitor.offenses
  }
}
