import { ParserRule } from "../types.js"
import { BaseRuleVisitor } from "../utils/rule-utils.js"
import { isTagBuilderCall } from "../utils/action-view-utils.js"
import { PrismVisitor } from "@herb-tools/core"

import {
  getTagLocalName,
  getAttribute,
  getStaticAttributeValue,
  isERBNode,
  isERBOutputNode,
  isHTMLOpenTagNode,
  isPrismNodeType,
} from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { ParseResult, HTMLElementNode, Node, ERBContentNode, ERBBlockNode, ParserOptions, PrismNode, Location } from "@herb-tools/core"

const SERIALIZE_METHOD_NAMES = new Set([
  "to_json",
  "json_escape",
])

const ESCAPE_JAVASCRIPT_METHOD_NAMES = new Set([
  "j",
  "escape_javascript",
])

class EscapeJavascriptCallDetector extends PrismVisitor {
  public hasEscapeJavascriptCall = false

  visitCallNode(node: PrismNode): void {
    if (ESCAPE_JAVASCRIPT_METHOD_NAMES.has(node.name)) {
      this.hasEscapeJavascriptCall = true
    }

    this.visitChildNodes(node)
  }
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

interface ScriptHelperCall {
  content: PrismNode | null
  type: string | null
}

function unwrapSingleStatement(node: PrismNode | null | undefined): PrismNode | null {
  if (!node) return null

  if (isPrismNodeType(node, "ProgramNode")) {
    return unwrapSingleStatement(node.statements)
  }

  if (isPrismNodeType(node, "StatementsNode")) {
    return node.body.length === 1 ? unwrapSingleStatement(node.body[0]) : null
  }

  if (isPrismNodeType(node, "ParenthesesNode")) {
    return unwrapSingleStatement(node.body)
  }

  return node
}

function staticStringValue(node: PrismNode | null | undefined): string | null {
  if (isPrismNodeType(node, "SymbolNode") || isPrismNodeType(node, "StringNode")) {
    return node.unescaped?.value ?? null
  }

  return null
}

function typeOption(hash: PrismNode | undefined): string | null {
  if (!hash) return null

  let type: string | null = null

  for (const element of hash.elements ?? []) {
    if (isPrismNodeType(element, "AssocSplatNode")) {
      type = null
    } else if (isPrismNodeType(element, "AssocNode") && staticStringValue(element.key) === "type") {
      type = staticStringValue(element.value)
    }
  }

  return type
}

function scriptHelperCall(prismNode: PrismNode | null | undefined): ScriptHelperCall | null {
  const call = unwrapSingleStatement(prismNode)

  if (!isPrismNodeType(call, "CallNode")) return null

  const args: PrismNode[] = call.arguments_?.arguments_ ?? []
  const hasBlock = isPrismNodeType(call.block, "BlockNode")
  const isOptions = (argument: PrismNode) => isPrismNodeType(argument, "KeywordHashNode") || (hasBlock && isPrismNodeType(argument, "HashNode"))
  const positional = args.filter(argument => !isOptions(argument))
  const type = typeOption(args.find(isOptions))

  if (isTagBuilderCall(call)) {
    return call.name === "script" ? { content: positional[0] ?? null, type } : null
  }

  if (call.receiver) return null

  if (call.name === "javascript_tag") {
    return { content: positional[0] ?? null, type }
  }

  if (call.name === "content_tag" && staticStringValue(positional[0]) === "script") {
    return { content: positional[1] ?? null, type }
  }

  return null
}

function isSafeHelperContent(content: PrismNode): boolean {
  const node = unwrapSingleStatement(content)

  if (isPrismNodeType(node, "StringNode")) return true

  if (isPrismNodeType(node, "InterpolatedStringNode")) {
    return node.parts.every((part: PrismNode) =>
      isPrismNodeType(part, "StringNode") ||
      (isPrismNodeType(part, "EmbeddedStatementsNode") && isSerializedOutput(part.statements))
    )
  }

  return isSerializedOutput(node)
}

class ERBNoUnsafeScriptInterpolationVisitor extends BaseRuleVisitor {
  private checkedOutputNodes = new Set<Node>()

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

  visitERBContentNode(node: ERBContentNode): void {
    if (isERBOutputNode(node) && this.markChecked(node)) {
      const helper = scriptHelperCall(node.prismNode)

      if (helper?.content && helper.type !== "text/html" && !isSafeHelperContent(helper.content)) {
        this.reportUnsafeOutput(helper.content, node.location)
      }
    }

    super.visitERBContentNode(node)
  }

  visitERBBlockNode(node: ERBBlockNode): void {
    if (isERBOutputNode(node)) {
      const helper = scriptHelperCall(node.prismNode)

      if (helper && helper.type !== "text/html") {
        this.checkNodesForUnsafeOutput(node.compactChildNodes())
      }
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

  private checkNodesForUnsafeOutput(nodes: Node[]): void {
    for (const child of nodes) {
      if (isERBNode(child) && isERBOutputNode(child) && this.markChecked(child)) {
        this.checkOutputNode(child as ERBContentNode)
      }

      this.checkNodesForUnsafeOutput(child.compactChildNodes())
    }
  }

  private markChecked(node: Node): boolean {
    if (this.checkedOutputNodes.has(node)) return false

    this.checkedOutputNodes.add(node)

    return true
  }

  private checkOutputNode(node: ERBContentNode): void {
    const prismNode = node.prismNode

    if (isSerializedOutput(prismNode)) return

    this.reportUnsafeOutput(prismNode, node.location)
  }

  private reportUnsafeOutput(prismNode: PrismNode | null | undefined, location: Location): void {
    const detector = new EscapeJavascriptCallDetector()

    if (prismNode) detector.visit(prismNode)

    if (detector.hasEscapeJavascriptCall) {
      this.addOffense(
        "Avoid `j()` / `escape_javascript()` in `<script>` tags. It is only safe inside quoted string literals. Use `.to_json` instead, which is safe in any position.",
        location,
      )

      return
    }

    this.addOffense(
      "Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.",
      location,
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
