import dedent from "dedent"

import { beforeAll, describe, expect, test } from "vitest"
import { Config } from "@herb-tools/config"
import { Herb } from "@herb-tools/node-wasm"

import { Linter } from "../src/linter.js"
import { rules } from "../src/rules.js"
import { currentRuleNamesFor, rulesConfigWithCurrentNames } from "../src/renamed-rules.js"
import { RETIRED_RULES } from "../src/retired-rules.js"
import { HerbDisableCommentOutOfDateRule } from "../src/rules/herb-disable-comment-out-of-date.js"
import { HerbDisableCommentUnnecessaryRule } from "../src/rules/herb-disable-comment-unnecessary.js"
import { HerbDisableCommentValidRuleNameRule } from "../src/rules/herb-disable-comment-valid-rule-name.js"
import { HTMLNoSelfClosingRule } from "../src/rules/html-no-self-closing.js"
import { HTMLTagNameLowercaseRule } from "../src/rules/html-tag-name-lowercase.js"

import type { RuleConfig } from "@herb-tools/config"
import type { LintContext, RuleClass } from "../src/types.js"

class RenamedRule extends HTMLTagNameLowercaseRule {
  static ruleName = "html-current-name"
  static formerNames = ["html-former-name", "html-first-name"]
}

const META_RULES: RuleClass[] = [
  HerbDisableCommentValidRuleNameRule,
  HerbDisableCommentUnnecessaryRule,
  HerbDisableCommentOutOfDateRule,
]

function configFor(rulesConfig: Record<string, RuleConfig>): Config {
  return Config.fromObject({ linter: { rules: rulesConfig } }, { projectPath: "/project" })
}

function summarize(linter: Linter, source: string, context: Partial<LintContext> = {}) {
  return linter.lint(source, { fileName: "app/views/test.html.erb", ...context }).offenses.map(offense => `${offense.severity} ${offense.rule}: ${offense.message}`)
}

describe("renamed rules", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  describe("names", () => {
    const formerNames = rules.flatMap(ruleClass => ruleClass.formerNames ?? [])
    const ruleNames = new Set(rules.map(ruleClass => ruleClass.ruleName))

    test("no former name is the name of another rule", () => {
      expect(formerNames.filter(name => ruleNames.has(name) || RETIRED_RULES.has(name))).toEqual([])
    })

    test("no former name belongs to two rules", () => {
      expect(formerNames).toEqual([...new Set(formerNames)])
    })

    test("retired rules aren't rules anymore, and their replacements are", () => {
      expect([...RETIRED_RULES.keys()].filter(name => ruleNames.has(name))).toEqual([])
      expect([...RETIRED_RULES.values()].filter(name => !ruleNames.has(name))).toEqual([])
    })

    test("finds the current name of a built-in rule", () => {
      expect(currentRuleNamesFor(rules).get("erb-requires-trailing-newline")).toBe("erb-require-trailing-newline")
    })

    test("leaves out a former name that another rule uses", () => {
      class CustomRule extends HTMLNoSelfClosingRule {
        static ruleName = "html-former-name"
      }

      expect([...currentRuleNamesFor([RenamedRule, CustomRule])]).toEqual([["html-first-name", "html-current-name"]])
    })
  })

  describe("configuration", () => {
    const source = `<DIV></DIV>`

    function offensesWith(ruleConfig: RuleConfig, context?: Partial<LintContext>) {
      const offenses = (name: string) => summarize(Linter.from(Herb, configFor({ all: { enabled: false }, [name]: ruleConfig }), [RenamedRule]), source, context)

      const former = offenses("html-former-name")

      expect(former).toEqual(offenses("html-current-name"))

      return former.length
    }

    test("keeps every option of a former name", () => {
      expect(offensesWith({ enabled: true })).toBe(2)
      expect(offensesWith({ enabled: true, severity: "hint" })).toBe(2)
      expect(offensesWith({ enabled: false })).toBe(0)
      expect(offensesWith({ enabled: true, exclude: ["app/views/**/*"] })).toBe(0)
      expect(offensesWith({ enabled: true, only: ["app/components/**/*"] })).toBe(0)
      expect(offensesWith({ enabled: true, frameworks: ["hanami"] })).toBe(0)
      expect(offensesWith({ enabled: true, environments: ["browser"] })).toBe(0)
    })

    test("prefers the current name", () => {
      const disabled = { enabled: false }
      const warning = { enabled: true, severity: "warning" as const }
      const currentNames = currentRuleNamesFor([RenamedRule])

      expect(rulesConfigWithCurrentNames({ "html-former-name": disabled, "html-current-name": warning }, currentNames)).toEqual({ "html-current-name": warning })
      expect(rulesConfigWithCurrentNames({ "html-current-name": warning, "html-former-name": disabled }, currentNames)).toEqual({ "html-current-name": warning })
    })

    test("doesn't change the config that was passed in", () => {
      const config = configFor({ "html-former-name": { enabled: false } })

      Linter.from(Herb, config, [RenamedRule])

      expect(config.linter?.rules).toEqual({ "html-former-name": { enabled: false } })
    })

    test("runs a rule requested by its former name", () => {
      const linter = Linter.from(Herb, undefined, [RenamedRule], { only: ["html-former-name"] })

      expect(linter.rules).toEqual([RenamedRule])
    })
  })

  describe("herb:disable comments", () => {
    const renamed = "warning herb-disable-comment-valid-rule-name: Rule `html-former-name` was renamed to `html-current-name`."

    function lint(source: string, context?: Partial<LintContext>) {
      return summarize(new Linter(Herb, [RenamedRule, HTMLNoSelfClosingRule, ...META_RULES]), source, context)
    }

    test("suppresses offenses by a former name", () => {
      expect(lint(`<DIV></DIV> <%# herb:disable html-former-name %>`)).toEqual([renamed])
    })

    test("suppresses a number of offenses by a former name", () => {
      expect(lint(dedent`
        <%# herb:disable html-former-name 2 %>
        <DIV></DIV>
      `)).toEqual([renamed])

      expect(lint(dedent`
        <%# herb:disable html-former-name all %>
        <DIV></DIV>
      `)).toEqual([renamed])
    })

    test("prefers the count of the current name", () => {
      const offense = "error html-current-name: Opening tag name `<DIV>` should be lowercase. Use `<div>` instead."
      const closingOffense = "error html-current-name: Closing tag name `</DIV>` should be lowercase. Use `</div>` instead."

      expect(lint(dedent`
        <%# herb:disable html-former-name 0, html-current-name all %>
        <DIV></DIV>
      `)).toEqual([renamed])

      expect(lint(dedent`
        <%# herb:disable html-former-name 0 %>
        <%# herb:disable html-current-name 2 %>
        <DIV></DIV>
      `)).toEqual([renamed])

      expect(lint(dedent`
        <%# herb:disable html-current-name 0, html-former-name all %>
        <DIV></DIV>
      `)).toEqual([offense, closingOffense, renamed, "warning herb-disable-comment-out-of-date: `herb:disable` entry for `html-current-name` expects 0 offenses but found 2. Update the count to 2."])
    })

    test("reports an outdated count by the name in the comment", () => {
      expect(lint(dedent`
        <%# herb:disable html-former-name 3 %>
        <div></div>
      `)).toEqual([
        renamed,
        "warning herb-disable-comment-out-of-date: `herb:disable` entry for `html-former-name` expects 3 offenses but the file has none. Remove the count (or the entry).",
      ])
    })

    test("reports an unnecessary former name", () => {
      expect(lint(`<div></div> <%# herb:disable html-former-name %>`)).toEqual([
        renamed,
        "warning herb-disable-comment-unnecessary: No offenses from `html-former-name` on this line. Remove the `herb:disable` comment.",
      ])
    })

    test("only reports the unnecessary name next to a former name that is needed", () => {
      expect(lint(`<DIV></DIV> <%# herb:disable html-former-name, html-no-self-closing %>`)).toEqual([
        renamed,
        "warning herb-disable-comment-unnecessary: No offenses from `html-no-self-closing` on this line. Remove it from the `herb:disable` comment.",
      ])
    })

    test("updates the count of a former name", () => {
      const linter = new Linter(Herb, [RenamedRule, ...META_RULES])

      expect(linter.updateCounters(dedent`
        <%# herb:disable html-former-name 5 %>
        <DIV></DIV>
      `, { fileName: "test.html.erb" })).toEqual({
        source: dedent`
          <%# herb:disable html-former-name 2 %>
          <DIV></DIV>
        `,
        inserted: 0,
        rewritten: 1,
        deleted: 0,
      })
    })

    test("updates the count of the current name when both names have one", () => {
      const linter = new Linter(Herb, [RenamedRule, ...META_RULES])

      expect(linter.updateCounters(dedent`
        <%# herb:disable html-former-name 5 %>
        <%# herb:disable html-current-name 3 %>
        <DIV></DIV>
      `, { fileName: "test.html.erb" })).toEqual({
        source: dedent`
          <%# herb:disable html-former-name 5 %>
          <%# herb:disable html-current-name 2 %>
          <DIV></DIV>
        `,
        inserted: 0,
        rewritten: 1,
        deleted: 0,
      })
    })
  })
})
