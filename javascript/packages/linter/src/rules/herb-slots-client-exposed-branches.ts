import { BaseRuleVisitor } from "../utils/rule-utils.js"
import { ParserRule } from "../types.js"
import { DOCS_BASE_URL } from "../urls.js"
import { StateScopeMap, slotsDirectiveMode } from "../utils/state-directives-utils.js"

import { Location, Visitor, getTagName } from "@herb-tools/core"
import { mentionsAnyState } from "@herb-tools/client/directives"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { ParseResult, Node, ERBBlockNode, ERBCaseNode, ERBCommentNode, ERBIfNode, ERBUnlessNode, HTMLElementNode, HTMLOpenTagNode, HTMLTextNode } from "@herb-tools/core"

const CLIENT_MODE_DOCUMENTATION_URL = `${DOCS_BASE_URL}/language/slots#what-client-mode-sends`
const RAW_TEXT_ELEMENTS = new Set(["script", "style"])

type Conditional = ERBIfNode | ERBUnlessNode | ERBCaseNode

class SlotsModeVisitor extends Visitor {
  public mode: "server" | "client" | null = null

  visitERBCommentNode(node: ERBCommentNode): void {
    this.mode ??= slotsDirectiveMode(node)
  }
}

class StaticMarkupFinder extends Visitor {
  public found = false

  visitHTMLElementNode(_node: HTMLElementNode): void {
    this.found = true
  }

  visitHTMLCommentNode(): void {
    this.found = true
  }

  visitHTMLTextNode(node: HTMLTextNode): void {
    if (node.content.trim() !== "") this.found = true
  }

  visitERBIfNode(): void {}
  visitERBUnlessNode(): void {}
  visitERBCaseNode(): void {}
}

function holdsStaticMarkup(body: Node[]): boolean {
  const finder = new StaticMarkupFinder()

  finder.visitAll(body)

  return finder.found
}

function branchBodies(node: Conditional): Node[][] {
  if (node.type === "AST_ERB_CASE_NODE") {
    const caseNode = node as ERBCaseNode
    const bodies = caseNode.conditions.map((condition) => (condition as { statements?: Node[] }).statements ?? [])

    if (caseNode.else_clause) bodies.push(caseNode.else_clause.statements)

    return bodies
  }

  if (node.type === "AST_ERB_UNLESS_NODE") {
    const unlessNode = node as ERBUnlessNode

    return unlessNode.else_clause ? [unlessNode.statements, unlessNode.else_clause.statements] : [unlessNode.statements]
  }

  const bodies: Node[][] = []
  let current: ERBIfNode["subsequent"] = node as ERBIfNode

  while (current) {
    bodies.push(current.statements)

    current = current.type === "AST_ERB_IF_NODE" ? (current as ERBIfNode).subsequent : null
  }

  return bodies
}

function conditionOf(node: Conditional): string {
  return (node.content?.value ?? "").trim().replace(/^(if|unless|case)\b/, "").trim()
}

function openingTagOf(node: Conditional): string {
  const content = (node.content?.value ?? "").trim().replace(/\s+/g, " ")

  return `${node.tag_opening?.value ?? "<%"} ${content} ${node.tag_closing?.value ?? "%>"}`
}

function openingTagLocation(node: Conditional): Location {
  const start = node.tag_opening?.location.start ?? node.location.start
  const end = node.tag_closing?.location.end ?? node.location.end

  return Location.from(start.line, start.column, end.line, end.column)
}

class SlotsClientExposedBranchesVisitor extends BaseRuleVisitor {
  private states: StateScopeMap
  private stack: (ERBBlockNode | null)[] = [null]

  constructor(ruleName: string, states: StateScopeMap, context?: Partial<LintContext>) {
    super(ruleName, context)

    this.states = states
  }

  visitERBBlockNode(node: ERBBlockNode): void {
    this.stack.push(node)

    super.visitERBBlockNode(node)

    this.stack.pop()
  }

  visitHTMLOpenTagNode(_node: HTMLOpenTagNode): void {}

  visitHTMLElementNode(node: HTMLElementNode): void {
    if (RAW_TEXT_ELEMENTS.has(getTagName(node)?.toLowerCase() ?? "")) return

    super.visitHTMLElementNode(node)
  }

  visitERBIfNode(node: ERBIfNode): void {
    this.checkConditional(node)
  }

  visitERBUnlessNode(node: ERBUnlessNode): void {
    this.checkConditional(node)
  }

  visitERBCaseNode(node: ERBCaseNode): void {
    this.checkConditional(node)
  }

  private checkConditional(node: Conditional): void {
    const bodies = branchBodies(node)
    const readsState = mentionsAnyState(conditionOf(node), this.states.namesIn(this.stack))

    if (!readsState && bodies.some(holdsStaticMarkup)) {
      this.addOffense(
        `\`${openingTagOf(node)}\` reads no \`herb:state\`, so \`herb:slots client\` sends the static markup of every branch to every visitor, whatever the condition decides. Move markup that only some visitors may see into a partial rendered from the branch, or declare \`herb:slots server\`. See ${CLIENT_MODE_DOCUMENTATION_URL}.`,
        openingTagLocation(node),
      )
    }

    for (const body of bodies) {
      this.visitAll(body)
    }
  }
}

export class HerbSlotsClientExposedBranchesRule extends ParserRule {
  static ruleName = "herb-slots-client-exposed-branches"
  static introducedIn = this.version("unreleased")
  static defaultEnabledIn = this.version("unreleased")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "info"
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const modeVisitor = new SlotsModeVisitor()

    modeVisitor.visit(result.value)

    if (modeVisitor.mode !== "client") return []

    const states = StateScopeMap.collect(result.value)
    const visitor = new SlotsClientExposedBranchesVisitor(this.ruleName, states, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
