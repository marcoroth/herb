import { PrismVisitor, SourceOffsets } from "@herb-tools/core"
import { ParserRule } from "../types.js"

import { strictLocalsDefaultsOf } from "../utils/strict-locals-utils.js"

import type { ParseResult, ParserOptions, PrismNode } from "@herb-tools/core"
import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"

const REASON = "since every request and thread in the process shares the same global variable"
const ERROR_VARIABLES = new Set(["$!", "$@"])
const PROCESS_ID_VARIABLE = "$$"
const METHOD_LOCAL_VARIABLES = new Set(["$~", "$_"])

interface GlobalVariableReference {
  name: string
  write: boolean
  startOffset: number
  length: number
}

class GlobalVariableCollector extends PrismVisitor {
  readonly references: GlobalVariableReference[] = []

  visitGlobalVariableReadNode(node: PrismNode): void {
    this.collect(node, node.location, false)
  }

  visitGlobalVariableTargetNode(node: PrismNode): void {
    this.collect(node, node.location, true)
  }

  visitGlobalVariableWriteNode(node: PrismNode): void {
    this.collectWrite(node)
  }

  visitGlobalVariableOrWriteNode(node: PrismNode): void {
    this.collectWrite(node)
  }

  visitGlobalVariableAndWriteNode(node: PrismNode): void {
    this.collectWrite(node)
  }

  visitGlobalVariableOperatorWriteNode(node: PrismNode): void {
    this.collectWrite(node)
  }

  private collectWrite(node: PrismNode): void {
    this.collect(node, node.nameLoc, true)
    this.visitChildNodes(node)
  }

  private collect(node: PrismNode, location: { startOffset: number, length: number }, write: boolean): void {
    if (METHOD_LOCAL_VARIABLES.has(node.name)) return

    this.references.push({ name: node.name, write, startOffset: location.startOffset, length: location.length })
  }
}

function referencesIn(program: PrismNode, baseOffset = 0): GlobalVariableReference[] {
  const collector = new GlobalVariableCollector()

  collector.visit(program)

  return collector.references.map(reference => ({ ...reference, startOffset: baseOffset + reference.startOffset }))
}

export class ERBNoGlobalVariablesRule extends ParserRule {
  static ruleName = "erb-no-global-variables"
  static introducedIn = this.version("unreleased")
  static defaultEnabledIn = this.version("unreleased")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error",
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      strict_locals: true,
      prism_program: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const source = result.value.source
    const program = result.value.prismNode

    if (!program || !source) return []

    const offsets = new SourceOffsets(source)
    const references = referencesIn(program)

    if (context?.herb) {
      for (const { program: defaultProgram, startOffset } of strictLocalsDefaultsOf(result.value, context.herb, offsets)) {
        references.push(...referencesIn(defaultProgram, startOffset))
      }
    }

    return references.map(({ name, write, startOffset, length }) =>
      this.createOffense(this.messageFor(name, write), offsets.locationFromByteOffset(startOffset, length))
    )
  }

  private messageFor(name: string, write: boolean): string {
    if (write) {
      return `Avoid assigning the global variable \`${name}\` in templates. Use a local variable instead, ${REASON}.`
    }

    if (ERROR_VARIABLES.has(name)) {
      return `Avoid reading \`${name}\` in templates. Handle the error in the controller or a helper instead, since its details can expose internals of the application to visitors.`
    }

    if (name === PROCESS_ID_VARIABLE) {
      return `Avoid reading \`${name}\` in templates. Pass the value into the template or expose it through a helper instead, since it exposes the process ID of the server.`
    }

    return `Avoid reading the global variable \`${name}\` in templates. Pass the value into the template or expose it through a helper instead, ${REASON}.`
  }
}
