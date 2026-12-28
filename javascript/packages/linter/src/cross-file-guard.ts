import type { LintContext, RuleClass } from "./types.js"

type GuardedField = "partials" | "partialCallers"

const FLAGS: Record<GuardedField, "needsPartialIndex" | "needsPartialCallerIndex"> = {
  partials: "needsPartialIndex",
  partialCallers: "needsPartialCallerIndex",
}

const guards = new WeakMap<object, Map<string, object>>()

function guard<T extends object>(index: T, ruleName: string, field: GuardedField): T {
  let byRule = guards.get(index)

  if (!byRule) {
    byRule = new Map()
    guards.set(index, byRule)
  }

  const existing = byRule.get(ruleName)

  if (existing) return existing as T

  const raise = (): never => {
    throw new Error(`Rule \`${ruleName}\` reads \`context.${field}\` but doesn't declare \`static ${FLAGS[field]} = true\`.`)
  }

  const proxy = new Proxy(index, {
    get: raise,
    set: raise,
    has: raise,
    ownKeys: raise,
    getOwnPropertyDescriptor: raise,
  })

  byRule.set(ruleName, proxy)

  return proxy
}

/**
 * The context a rule runs with: the partial index and render graph are only
 * readable by rules that declare `needsPartialIndex` or `needsPartialCallerIndex`.
 *
 * Other rules get a stand-in that throws on any read. The stand-in is still
 * truthy and survives `{ ...context }`, so a rule that forgot its declaration
 * fails as soon as it uses the index, not when its visitor copies the context.
 */
export function contextForRule<T extends Partial<LintContext> | undefined>(ruleClass: RuleClass, context: T): T {
  if (!context) return context

  const guardPartials = context.partials !== undefined && ruleClass.needsPartialIndex !== true
  const guardCallers = context.partialCallers !== undefined && ruleClass.needsPartialCallerIndex !== true

  if (!guardPartials && !guardCallers) return context

  return {
    ...context,
    ...(guardPartials ? { partials: guard(context.partials!, ruleClass.ruleName, "partials") } : {}),
    ...(guardCallers ? { partialCallers: guard(context.partialCallers!, ruleClass.ruleName, "partialCallers") } : {}),
  }
}
