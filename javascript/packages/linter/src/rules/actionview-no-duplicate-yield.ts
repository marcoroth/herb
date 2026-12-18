import { PrismVisitor, isERBIfNode } from "@herb-tools/core"

import { ParserRule } from "../types.js"
import { ControlFlowTrackingVisitor, ControlFlowType } from "../utils/rule-utils.js"

import type { ERBBeginNode, ERBElseNode, ERBIfNode, ERBInNode, ERBUnlessNode, ERBYieldNode, Node, ParseResult, ParserOptions, PrismNode, PrismNodes } from "@herb-tools/core"
import type { BaseAutofixContext, FullRuleConfig, LintContext, UnboundLintOffense } from "../types.js"

interface BranchFrame {
  controlFlowId: number
  branchIndex: number
  isLoop: boolean
}

interface RecordedYield {
  node: Node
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
  private readonly elsifNodes = new Map<ERBIfNode, PrismNode | null>()
  private readonly beginElseNodes = new Set<ERBElseNode>()
  private nextControlFlowId = 0

  visitERBYieldNode(node: ERBYieldNode): void {
    if (this.containsBareYield(node.prismNode)) {
      this.recordYield(node)
    }
  }

  visitERBIfNode(node: ERBIfNode): void {
    const isElsif = this.elsifNodes.has(node)
    const prismNode = (isElsif ? this.elsifNodes.get(node) : node.prismNode) as PrismNodes.IfNode | null | undefined

    if (isERBIfNode(node.subsequent)) {
      this.elsifNodes.set(node.subsequent, prismNode?.subsequent ?? null)
    }

    if (isElsif) {
      this.startNewBranch(() => {
        this.checkPredicate(node, prismNode)
        this.handleControlFlowNode(node, ControlFlowType.CONDITIONAL, () => this.visitChildNodes(node))
      })
    } else {
      this.checkPredicate(node, prismNode)
      super.visitERBIfNode(node)
    }
  }

  visitERBUnlessNode(node: ERBUnlessNode): void {
    this.checkPredicate(node, node.prismNode as PrismNodes.UnlessNode | null)
    super.visitERBUnlessNode(node)
  }

  visitERBInNode(node: ERBInNode): void {
    this.startNewBranch(() => super.visitERBInNode(node))
  }

  visitERBBeginNode(node: ERBBeginNode): void {
    if (node.else_clause) {
      this.beginElseNodes.add(node.else_clause)
    }

    super.visitERBBeginNode(node)
  }

  visitERBElseNode(node: ERBElseNode): void {
    if (this.beginElseNodes.has(node)) {
      this.visitChildNodes(node)
    } else {
      super.visitERBElseNode(node)
    }
  }

  private checkPredicate(node: Node, prismNode: PrismNodes.IfNode | PrismNodes.UnlessNode | null | undefined): void {
    if (this.containsBareYield(prismNode?.predicate ?? null)) {
      this.recordYield(node)
    }
  }

  private recordYield(node: Node): void {
    const current: RecordedYield = {
      node,
      path: this.branchStack.map(frame => ({ ...frame })),
    }

    const previous = this.yields.find(recorded => !this.areMutuallyExclusive(recorded, current))

    if (this.branchStack.some(frame => frame.isLoop)) {
      this.addOffense(
        "`yield` is called inside a loop. It renders the same content on every iteration.",
        node.location,
      )
    } else if (previous) {
      this.addOffense(
        `\`yield\` is already called on line ${previous.node.location.start.line}. Calling it again renders the same content twice.`,
        node.location,
      )
    }

    this.yields.push(current)
  }

  protected onEnterControlFlow(controlFlowType: ControlFlowType): void {
    this.branchStack.push({
      controlFlowId: this.nextControlFlowId++,
      branchIndex: 0,
      isLoop: controlFlowType === ControlFlowType.LOOP,
    })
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

  private containsBareYield(prismNode: PrismNode | null): boolean {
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
      iteration_nodes: true,
      prism_nodes: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new ActionViewNoDuplicateYieldVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
