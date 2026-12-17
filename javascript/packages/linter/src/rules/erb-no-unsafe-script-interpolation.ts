import { ParserRule, BaseAutofixContext, Mutable } from "../types.js"
import { BaseRuleVisitor } from "../utils/rule-utils.js"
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

import type { UnboundLintOffense, LintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { ParseResult, HTMLElementNode, Node, ERBContentNode, ParserOptions, PrismNode } from "@herb-tools/core"
import type { Framework, TemplateEngine } from "@herb-tools/config"

interface ScriptInterpolationAutofixContext extends BaseAutofixContext {
  node: Mutable<ERBContentNode>
  opening: "<%=" | "<%=="
}

type Serialization = "none" | "json" | "script_safe"

interface OutputValue {
  serialization: Serialization
  raw: boolean
}

type EscapingModel = "unconfigured" | "output_buffer" | "output_buffer_without_active_support" | "unescaped"

const ESCAPE_JAVASCRIPT_METHOD_NAMES = new Set([
  "j",
  "escape_javascript",
])

const SERIALIZATION_RANK: Record<Serialization, number> = {
  none: 0,
  json: 1,
  script_safe: 2,
}

const UNSERIALIZED: OutputValue = { serialization: "none", raw: false }

class EscapeJavascriptCallDetector extends PrismVisitor {
  public hasEscapeJavascriptCall = false

  visitCallNode(node: PrismNode): void {
    if (ESCAPE_JAVASCRIPT_METHOD_NAMES.has(node.name)) {
      this.hasEscapeJavascriptCall = true
    }

    this.visitChildNodes(node)
  }
}

function resolveEscapingModel(framework: Framework | undefined, templateEngine: TemplateEngine | undefined): EscapingModel {
  switch (framework) {
    case "actionview": return "output_buffer"
    case "hanami": return "output_buffer_without_active_support"
    case "ruby":
    case "sinatra": return templateEngine === "herb" ? "unconfigured" : "unescaped"
    default: return "unconfigured"
  }
}

function hasScriptSafeKeyword(node: PrismNode): boolean {
  const args: PrismNode[] = node.arguments_?.arguments_ ?? []

  return args.some(argument =>
    isPrismNodeType(argument, "KeywordHashNode") &&
    (argument.elements as PrismNode[]).some(element =>
      isPrismNodeType(element, "AssocNode") &&
      isPrismNodeType(element.key, "SymbolNode") &&
      element.key.unescaped?.value === "script_safe" &&
      isPrismNodeType(element.value, "TrueNode")
    )
  )
}

function combineBranches(left: OutputValue, right: OutputValue): OutputValue {
  const serialization = SERIALIZATION_RANK[left.serialization] <= SERIALIZATION_RANK[right.serialization]
    ? left.serialization
    : right.serialization

  return { serialization, raw: left.raw && right.raw }
}

function outputValue(node: PrismNode | null | undefined): OutputValue {
  if (!node) return UNSERIALIZED

  if (isPrismNodeType(node, "ProgramNode")) {
    return outputValue(node.statements)
  }

  if (isPrismNodeType(node, "StatementsNode")) {
    return node.body.length === 1 ? outputValue(node.body[0]) : UNSERIALIZED
  }

  if (isPrismNodeType(node, "ParenthesesNode")) {
    return outputValue(node.body)
  }

  if (isPrismNodeType(node, "IfNode")) {
    return combineBranches(outputValue(node.statements), outputValue(node.subsequent))
  }

  if (isPrismNodeType(node, "ElseNode")) {
    return outputValue(node.statements)
  }

  if (!isPrismNodeType(node, "CallNode")) return UNSERIALIZED

  if (node.name === "to_json") {
    return { serialization: hasScriptSafeKeyword(node) ? "script_safe" : "json", raw: false }
  }

  if (node.name === "json_escape") {
    return { serialization: "script_safe", raw: false }
  }

  if (node.name === "html_safe" && node.receiver) {
    return { serialization: outputValue(node.receiver).serialization, raw: true }
  }

  if (node.name === "raw" && !node.receiver) {
    const args: PrismNode[] = node.arguments_?.arguments_ ?? []

    if (args.length !== 1) return UNSERIALIZED

    return { serialization: outputValue(args[0]).serialization, raw: true }
  }

  return UNSERIALIZED
}

class ERBNoUnsafeScriptInterpolationVisitor extends BaseRuleVisitor<ScriptInterpolationAutofixContext> {
  private readonly model = resolveEscapingModel(this.context.framework, this.context.templateEngine)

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
      if (isERBNode(child) && isERBOutputNode(child)) {
        this.checkOutputNode(child as ERBContentNode)
      }

      this.checkNodesForUnsafeOutput(child.compactChildNodes())
    }
  }

  private checkOutputNode(node: ERBContentNode): void {
    const value = outputValue(node.prismNode)

    if (value.serialization === "none") {
      this.reportUnserialized(node)
      return
    }

    switch (this.model) {
      case "unconfigured":
        return

      case "output_buffer":
        this.checkOutputBuffer(node, value, "`<%== value.to_json %>`")
        return

      case "output_buffer_without_active_support":
        if (this.checkOutputBuffer(node, value, "`<%== value.to_json(script_safe: true) %>`")) {
          this.checkScriptSafe(node, value, "`<%== value.to_json(script_safe: true) %>`")
        }
        return

      case "unescaped":
        if (this.checkUnescaped(node)) {
          this.checkScriptSafe(node, value, "`<%= value.to_json(script_safe: true) %>`")
        }
        return
    }
  }

  private reportUnserialized(node: ERBContentNode): void {
    const detector = new EscapeJavascriptCallDetector()

    if (node.prismNode) detector.visit(node.prismNode)

    const recommendation = this.recommendedForm()

    if (detector.hasEscapeJavascriptCall) {
      this.addOffense(
        `Avoid \`j()\` / \`escape_javascript()\` in \`<script>\` tags. It is only safe inside quoted string literals. Use ${recommendation} instead, which is safe in any position.${this.configurationHint()}`,
        node.location,
      )

      return
    }

    this.addOffense(
      `Unsafe ERB output in \`<script>\` tag. Use ${recommendation} to safely serialize values into JavaScript.${this.configurationHint()}`,
      node.location,
    )
  }

  private checkOutputBuffer(node: ERBContentNode, value: OutputValue, recommendation: string): boolean {
    if (this.isRawOpening(node) || value.raw) return true

    const framework = this.model === "output_buffer" ? "Action View" : "Hanami"

    this.addOffense(
      `\`<%= ... %>\` HTML-escapes serialized JSON in ${framework}, so it renders as \`&quot;...&quot;\` inside the \`<script>\` tag. Use ${recommendation} instead.`,
      node.location,
      this.openingAutofix(node, "<%=="),
    )

    return false
  }

  private checkUnescaped(node: ERBContentNode): boolean {
    if (!this.isRawOpening(node)) return true

    const consequence = this.context.templateEngine === "erb"
      ? "is not valid in ERB"
      : "HTML-escapes the serialized JSON in Erubi, so it renders as `&quot;...&quot;` inside the `<script>` tag"

    this.addOffense(
      `\`<%== ... %>\` ${consequence}. Use \`<%= ... %>\` to output the serialized value.${this.configurationHint()}`,
      node.location,
      this.openingAutofix(node, "<%="),
    )

    return false
  }

  private checkScriptSafe(node: ERBContentNode, value: OutputValue, recommendation: string): void {
    if (value.serialization === "script_safe") return

    this.addOffense(
      `\`.to_json\` only escapes \`</script>\` when ActiveSupport is loaded, so this value can end the \`<script>\` tag early. Use ${recommendation} or \`json_escape\` instead.${this.configurationHint()}`,
      node.location,
    )
  }

  private recommendedForm(): string {
    switch (this.model) {
      case "output_buffer": return "`<%== value.to_json %>`"
      case "output_buffer_without_active_support": return "`<%== value.to_json(script_safe: true) %>`"
      case "unescaped": return "`<%= value.to_json(script_safe: true) %>`"
      case "unconfigured": return "`.to_json`"
    }
  }

  private configurationHint(): string {
    if (this.context.framework !== undefined) return ""

    return " `framework` is not set in `.herb.yml`. Set `framework` and `template_engine` to get advice that matches how your templates escape output."
  }

  private isRawOpening(node: ERBContentNode): boolean {
    return node.tag_opening?.value === "<%=="
  }

  private openingAutofix(node: ERBContentNode, opening: "<%=" | "<%=="): ScriptInterpolationAutofixContext | undefined {
    const current = node.tag_opening?.value

    if (current !== "<%=" && current !== "<%==") return undefined

    return { node: node as Mutable<ERBContentNode>, opening }
  }
}

export class ERBNoUnsafeScriptInterpolationRule extends ParserRule<ScriptInterpolationAutofixContext> {
  static ruleName = "erb-no-unsafe-script-interpolation"
  static introducedIn = this.version("0.9.0")
  static defaultEnabledIn = this.version("0.9.0")
  static autocorrectable = true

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

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense<ScriptInterpolationAutofixContext>[] {
    const visitor = new ERBNoUnsafeScriptInterpolationVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }

  autofix(offense: LintOffense<ScriptInterpolationAutofixContext>, result: ParseResult): ParseResult | null {
    if (!offense.autofixContext) return null

    const { node, opening } = offense.autofixContext

    if (!node.tag_opening) return null

    node.tag_opening.value = opening

    return result
  }
}
