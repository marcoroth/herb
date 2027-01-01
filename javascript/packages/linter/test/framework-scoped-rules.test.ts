import dedent from "dedent"
import { describe, test, expect, beforeAll } from "vitest"

import { Herb } from "@herb-tools/node-wasm"
import { Config } from "@herb-tools/config"

import { Linter } from "../src/linter.js"
import { rules } from "../src/rules.js"

import type { HerbConfigOptions, RuleConfig } from "@herb-tools/config"

import { ActionViewNoSilentRenderRule } from "../src/rules/actionview-no-silent-render.js"
import { HTMLNoUnescapedEntitiesRule } from "../src/rules/html-no-unescaped-entities.js"

const SILENT_RENDER = `<% render "shared/error" %>`

function lint(context?: Record<string, any>, config?: Config) {
  const linter = new Linter(Herb, [ActionViewNoSilentRenderRule], config)

  return linter.lint(SILENT_RENDER, context).offenses
}

describe("framework-scoped rules", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  const actionViewRules = rules.filter(ruleClass => ruleClass.ruleName.startsWith("actionview-"))

  test("every actionview rule is scoped to Action View", () => {
    expect(actionViewRules.length).toBeGreaterThan(0)

    for (const ruleClass of actionViewRules) {
      expect(
        new ruleClass().defaultConfig?.frameworks,
        `${ruleClass.ruleName} must declare 'frameworks: ["actionview"]' in its defaultConfig, otherwise it reports on projects that aren't on Action View`
      ).toEqual(["actionview"])
    }
  })

  test("reports when the framework is Action View", () => {
    expect(lint({ framework: "actionview" })).toHaveLength(1)
  })

  test("stays quiet when no framework is configured", () => {
    expect(lint()).toHaveLength(0)
  })

  test("stays quiet on another framework", () => {
    expect(lint({ framework: "hanami" })).toHaveLength(0)
  })

  test("picks up the framework from the config when the context doesn't name one", () => {
    const config = Config.fromObject({ framework: "actionview" })

    expect(lint(undefined, config)).toHaveLength(1)
  })

  test("parses Action View helpers when only the config names Action View", () => {
    const source = dedent`
      <%= javascript_tag do %>
        if (a && b) {}
      <% end %>
    `

    const fromContext = new Linter(Herb, [HTMLNoUnescapedEntitiesRule]).lint(source, { framework: "actionview" })
    const fromConfig = new Linter(Herb, [HTMLNoUnescapedEntitiesRule], Config.fromObject({ framework: "actionview" })).lint(source)

    expect(fromContext.offenses).toHaveLength(0)
    expect(fromConfig.offenses).toHaveLength(0)
  })

  test("a rule that leaves frameworks open runs on every framework", () => {
    const linter = new Linter(Herb)

    expect(linter.lint(`<DIV></DIV>`, { framework: "hanami" }).offenses.some(offense => offense.rule === "html-tag-name-lowercase")).toBe(true)
  })

  test("runs anyway when the rule was asked for by name", () => {
    const linter = Linter.from(Herb, undefined, undefined, { only: ["actionview-no-silent-render"] })

    expect(linter.lint(SILENT_RENDER).offenses).toHaveLength(1)
  })

  test("runs anyway under --all-rules", () => {
    const linter = Linter.from(Herb, undefined, undefined, { all: true })

    expect(linter.lint(SILENT_RENDER).offenses.some(offense => offense.rule === "actionview-no-silent-render")).toBe(true)
  })

  test("frameworks can be widened from the config", () => {
    const config = Config.fromObject({
      linter: {
        rules: {
          "actionview-no-silent-render": {
            frameworks: ["ruby", "actionview"]
          }
        }
      }
    })

    expect(lint({ framework: "ruby" }, config)).toHaveLength(1)
  })

  function configFor(ruleConfig: RuleConfig, options: HerbConfigOptions = {}) {
    return Config.fromObject({
      ...options,
      linter: { rules: { "actionview-no-silent-render": ruleConfig } }
    })
  }

  test("runs on another framework when the rule is explicitly enabled", () => {
    expect(lint(undefined, configFor({ enabled: true }))).toHaveLength(1)
    expect(lint(undefined, configFor({ enabled: true }, { framework: "ruby" }))).toHaveLength(1)
    expect(lint({ framework: "hanami" }, configFor({ enabled: true }))).toHaveLength(1)
  })

  test("an explicitly enabled rule still respects `only`", () => {
    const config = configFor({ enabled: true, only: ["lib/generators/**/*"] }, { framework: "ruby" })

    expect(lint({ fileName: "lib/generators/views/login.html.erb" }, config)).toHaveLength(1)
    expect(lint({ fileName: "templates/login.html.erb" }, config)).toHaveLength(0)
  })

  test("an explicit `frameworks` wins over `enabled: true`", () => {
    const config = configFor({ enabled: true, frameworks: ["actionview"] })

    expect(lint({ framework: "ruby" }, config)).toHaveLength(0)
    expect(lint({ framework: "actionview" }, config)).toHaveLength(1)
  })

  test("configuring a rule without `enabled: true` keeps it scoped to its frameworks", () => {
    expect(lint({ framework: "ruby" }, configFor({ severity: "warning" }))).toHaveLength(0)
    expect(lint({ framework: "ruby" }, configFor({ only: ["**/*"] }))).toHaveLength(0)
  })

  test("enabling every rule through `all` keeps rules scoped to their frameworks", () => {
    const config = Config.fromObject({ linter: { rules: { all: { enabled: true } } } })

    expect(lint({ framework: "ruby" }, config)).toHaveLength(0)
  })
})

describe("Action View helper parsing", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  const TAG_PROXY = `<tr id="<%= tag.ubid %>"></tr>`

  function rulesFor(context?: Record<string, any>) {
    return new Linter(Herb).lint(TAG_PROXY, context).offenses.map(offense => offense.rule)
  }

  test("does not read `tag.*` as an element outside Action View", () => {
    expect(rulesFor({ framework: "ruby" })).toEqual([])
    expect(rulesFor({ framework: "sinatra" })).toEqual([])
  })

  test("reads `tag.*` as an element for an Action View project", () => {
    expect(rulesFor({ framework: "actionview" })).toContain("html-no-unknown-tag")
  })

  test("reads framework from the global config", () => {
    const config = Config.fromObject({ framework: "actionview" })
    const linter = Linter.from(Herb, config)

    const source = dedent`
      <style scoped>
        .logo { color: red; }
      </style>

      <%= link_to "Home", "/", class: "logo" %>
    `

    expect(linter.lint(source).offenses).toEqual([])
  })
})
