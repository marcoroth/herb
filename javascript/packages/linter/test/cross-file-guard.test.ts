import { beforeAll, describe, expect, test } from "vitest"

import { Herb } from "@herb-tools/node-wasm"
import { PartialIndex } from "@herb-tools/analysis"

import { Linter } from "../src/linter.js"
import { ParserRule } from "../src/types.js"
import { BaseRuleVisitor } from "../src/utils/rule-utils.js"
import { callerIndexFor } from "./helpers/partial-caller-context.js"

import type { LintContext, ParserRuleClass, UnboundLintOffense } from "../src/types.js"
import type { ParseResult } from "@herb-tools/core"

const fileName = "app/views/posts/_card.html.erb"
const partials = new PartialIndex(["app/views"], new Map())
const partialCallers = callerIndexFor({ [fileName]: [["main"]] })
const seen: unknown[] = []

class ReadsCallersRule extends ParserRule {
  static ruleName = "reads-callers"
  static introducedIn = this.version("0.1.0")

  check(_result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    seen.push(context?.partialCallers?.contextOf(fileName))

    return []
  }
}

class DeclaredReadsCallersRule extends ReadsCallersRule {
  static ruleName = "declared-reads-callers"
  static needsPartialCallerIndex = true
}

class ReadsPartialsWithCallersFlagRule extends ParserRule {
  static ruleName = "reads-partials-with-callers-flag"
  static introducedIn = this.version("0.1.0")
  static needsPartialCallerIndex = true

  check(_result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    seen.push(context?.partials?.lookup("posts/card", fileName))

    return []
  }
}

class CopyingVisitor extends BaseRuleVisitor {}

class CopiesContextRule extends ParserRule {
  static ruleName = "copies-context"
  static introducedIn = this.version("0.1.0")

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new CopyingVisitor(this.ruleName, { ...context })

    visitor.visit(result.value)
    seen.push(Boolean(context?.partials), Boolean(context?.partialCallers))

    return visitor.offenses
  }
}

function lint(ruleClass: ParserRuleClass, context: Partial<LintContext>) {
  seen.length = 0

  return () => new Linter(Herb, [ruleClass]).lint("<p>Card</p>", { fileName, ...context })
}

describe("cross-file index guard", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  test("raises when a rule reads the render graph without declaring it", () => {
    expect(lint(ReadsCallersRule, { partials, partialCallers })).toThrow(
      "Rule `reads-callers` reads `context.partialCallers` but doesn't declare `static needsPartialCallerIndex = true`."
    )
  })

  test("raises when a rule reads the partial index with only the render graph declared", () => {
    expect(lint(ReadsPartialsWithCallersFlagRule, { partials, partialCallers })).toThrow(
      "Rule `reads-partials-with-callers-flag` reads `context.partials` but doesn't declare `static needsPartialIndex = true`."
    )
  })

  test("hands the real render graph to a rule that declares it", () => {
    lint(DeclaredReadsCallersRule, { partials, partialCallers })()

    expect(seen).toEqual([partialCallers.contextOf(fileName)])
  })

  test("doesn't raise for a rule that only copies the context or checks it for an index", () => {
    lint(CopiesContextRule, { partials, partialCallers })()

    expect(seen).toEqual([true, true])
  })

  test("doesn't raise without an index", () => {
    lint(ReadsCallersRule, {})()

    expect(seen).toEqual([undefined])
  })

  test("hands no render graph to a declared rule without an index", () => {
    lint(DeclaredReadsCallersRule, {})()

    expect(seen).toEqual([undefined])
  })
})
