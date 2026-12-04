import { PrismVisitor, isERBIfNode } from "@herb-tools/core"

import { ParserRule } from "../types.js"
import { ControlFlowTrackingVisitor } from "../utils/rule-utils.js"

import type { ERBIfNode, ERBInNode, ERBYieldNode, ParseResult, ParserOptions, PrismNodes } from "@herb-tools/core"
import type { BaseAutofixContext, FullRuleConfig, LintContext, UnboundLintOffense } from "../types.js"

interface BranchFrame {
  controlFlowId: number
  branchIndex: number
}

interface RecordedYield {
  node: ERBYieldNode
  path: BranchFrame[]
}

class BareYieldDetector extends PrismVisitor {
  found = false

  override visitYieldNode(node: PrismNodes.YieldNode): void {
    if (node.arguments_ === null) {
      this.found = true
    }

    this.visitChildNodes(node)
  }
}

class ActionViewNoDuplicateYieldVisitor extends ControlFlowTrackingVisitor<BaseAutofixContext, void, void> {
  private readonly yields: RecordedYield[] = []
  private readonly branchStack: BranchFrame[] = []
  private readonly elsifNodes = new Set<ERBIfNode>()
  private nextControlFlowId = 0

  visitERBYieldNode(node: ERBYieldNode): void {
    if (!this.isBareYield(node)) return

    const current: RecordedYield = {
      node,
      path: this.branchStack.map(frame => ({ ...frame })),
    }

    const previous = this.yields.find(recorded => !this.areMutuallyExclusive(recorded, current))

    if (previous) {
      this.addOffense(
        `\`yield\` is already called on line ${previous.node.location.start.line}. Calling it again renders the same content twice.`,
        node.location,
      )
    }

    this.yields.push(current)
  }

  visitERBIfNode(node: ERBIfNode): void {
    if (isERBIfNode(node.subsequent)) {
      this.elsifNodes.add(node.subsequent)
    }

    if (this.elsifNodes.has(node)) {
      this.startNewBranch(() => this.visitChildNodes(node))
    } else {
      super.visitERBIfNode(node)
    }
  }

  visitERBInNode(node: ERBInNode): void {
    this.startNewBranch(() => super.visitERBInNode(node))
  }

  protected onEnterControlFlow(): void {
    this.branchStack.push({ controlFlowId: this.nextControlFlowId++, branchIndex: 0 })
  }

  protected onExitControlFlow(): void {
    this.branchStack.pop()
  }

  protected onEnterBranch(): void {
    const frame = this.branchStack.at(-1)

    if (frame) {
      frame.branchIndex++
    }
  }

  protected onExitBranch(): void {}

  private isBareYield(node: ERBYieldNode): boolean {
    const prismNode = node.prismNode
    if (!prismNode) return false

    const detector = new BareYieldDetector()
    detector.visit(prismNode)

    return detector.found
  }

  private areMutuallyExclusive(a: RecordedYield, b: RecordedYield): boolean {
    return a.path.some(frameA =>
      b.path.some(frameB =>
        frameA.controlFlowId === frameB.controlFlowId && frameA.branchIndex !== frameB.branchIndex
      )
    )
  }
}

export class ActionViewNoDuplicateYieldRule extends ParserRule {
  static ruleName = "actionview-no-duplicate-yield"
  static introducedIn = this.version("unreleased")
  static defaultEnabledIn = this.version("unreleased")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error",
      frameworks: ["actionview"],
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      prism_nodes: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new ActionViewNoDuplicateYieldVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
