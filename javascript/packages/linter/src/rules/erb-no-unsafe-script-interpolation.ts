import { ParserRule } from "../types.js"
import { BaseRuleVisitor, isJavaScriptTagBlock, javaScriptTagBlockContent } from "../utils/rule-utils.js"
import { JavaScriptStringTracker } from "../utils/javascript-string-tracker.js"
import { PrismVisitor } from "@herb-tools/core"

import {
  getTagLocalName,
  getAttribute,
  getStaticAttributeValue,
  isERBNode,
  isERBOutputNode,
  isHTMLOpenTagNode,
  isHTMLTextNode,
  isLiteralNode,
  isPrismNodeType,
} from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { ParseResult, HTMLElementNode, ERBBlockNode, Node, ERBContentNode, ParserOptions, PrismNode } from "@herb-tools/core"

const SERIALIZE_METHOD_NAMES = new Set([
  "to_json",
  "json_escape",
])

const ESCAPE_JAVASCRIPT_METHOD_NAMES = new Set([
  "j",
  "escape_javascript",
])

const TO_JSON_METHOD_NAMES = new Set([
  "to_json",
])

class MethodCallDetector extends PrismVisitor {
  public hasCall = false

  constructor(private readonly methodNames: Set<string>) {
    super()
  }

  visitCallNode(node: PrismNode): void {
    if (this.methodNames.has(node.name)) {
      this.hasCall = true
    }

    this.visitChildNodes(node)
  }
}

function hasMethodCall(node: PrismNode | null | undefined, methodNames: Set<string>): boolean {
  const detector = new MethodCallDetector(methodNames)

  if (node) detector.visit(node)

  return detector.hasCall
}

function isSerializedOutput(node: PrismNode | null | undefined): boolean {
  if (!node) return false

  if (isPrismNodeType(node, "ProgramNode")) {
    return isSerializedOutput(node.statements)
  }

  if (isPrismNodeType(node, "StatementsNode")) {
    return node.body.length === 1 && isSerializedOutput(node.body[0])
  }

  if (isPrismNodeType(node, "ParenthesesNode")) {
    return isSerializedOutput(node.body)
  }

  if (isPrismNodeType(node, "IfNode")) {
    return isSerializedOutput(node.statements) && isSerializedOutput(node.subsequent)
  }

  if (isPrismNodeType(node, "ElseNode")) {
    return isSerializedOutput(node.statements)
  }

  if (!isPrismNodeType(node, "CallNode")) return false

  if (SERIALIZE_METHOD_NAMES.has(node.name)) return true

  if (node.name === "html_safe" && node.receiver) {
    return isSerializedOutput(node.receiver)
  }

  if (node.name === "raw" && !node.receiver) {
    const args: PrismNode[] = node.arguments_?.arguments_ ?? []

    return args.length === 1 && isSerializedOutput(args[0])
  }

  return false
}

class ERBNoUnsafeScriptInterpolationVisitor extends BaseRuleVisitor {
  private checkedNodes = new Set<ERBContentNode>()

  visitHTMLElementNode(node: HTMLElementNode): void {
    if (!isHTMLOpenTagNode(node.open_tag)) {
      super.visitHTMLElementNode(node)
      return
    }

    if (getTagLocalName(node.open_tag) === "script") {
      this.checkScriptElement(node)
    }

    super.visitHTMLElementNode(node)
  }

  visitERBBlockNode(node: ERBBlockNode): void {
    if (isJavaScriptTagBlock(node)) {
      this.checkNodesForUnsafeOutput(javaScriptTagBlockContent(node))
    }

    super.visitERBBlockNode(node)
  }

  private checkScriptElement(node: HTMLElementNode): void {
    if (!isHTMLOpenTagNode(node.open_tag)) return

    const typeAttribute = getAttribute(node.open_tag, "type")
    const typeValue = typeAttribute ? getStaticAttributeValue(typeAttribute) : null

    if (typeValue === "text/html") return
    if (!node.body || node.body.length === 0) return

    this.checkNodesForUnsafeOutput(node.body)
  }

  private checkNodesForUnsafeOutput(nodes: Node[], javaScript = new JavaScriptStringTracker()): void {
    for (const child of nodes) {
      if (isLiteralNode(child) || isHTMLTextNode(child)) {
        javaScript.push(child.content)
      }

      if (isERBNode(child) && isERBOutputNode(child)) {
        this.checkOutputNode(child as ERBContentNode, javaScript.insideString)
        javaScript.pushValue()
      }

      this.checkNodesForUnsafeOutput(child.compactChildNodes(), javaScript)
    }
  }

  private checkOutputNode(node: ERBContentNode, insideString: boolean): void {
    if (this.checkedNodes.has(node)) return

    this.checkedNodes.add(node)

    const prismNode = node.prismNode

    if (isSerializedOutput(prismNode)) {
      if (insideString && hasMethodCall(prismNode, TO_JSON_METHOD_NAMES)) {
        this.addOffense(
          "Avoid `.to_json` inside a JavaScript string or template literal. It returns a complete JavaScript value and is only safe outside of quotes.",
          node.location,
        )
      }

      return
    }

    if (hasMethodCall(prismNode, ESCAPE_JAVASCRIPT_METHOD_NAMES)) {
      this.addOffense(
        "Avoid `j()` / `escape_javascript()` in `<script>` tags. It is only safe inside quoted string literals. Use `.to_json` instead, which is safe in any position outside of quotes.",
        node.location,
      )

      return
    }

    this.addOffense(
      "Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.",
      node.location,
    )
  }
}

export class ERBNoUnsafeScriptInterpolationRule extends ParserRule {
  static ruleName = "erb-no-unsafe-script-interpolation"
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
    const visitor = new ERBNoUnsafeScriptInterpolationVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
