import dedent from "dedent"
import { describe, test, beforeAll, expect } from "vitest"

import { Herb } from "@herb-tools/node-wasm"
import { Linter } from "../../src/linter.js"

import { HerbDisableCommentMalformedRule } from "../../src/rules/herb-disable-comment-malformed.js"
import { HerbDisableCommentMissingRulesRule } from "../../src/rules/herb-disable-comment-missing-rules.js"
import { HerbDisableCommentNoDuplicateRulesRule } from "../../src/rules/herb-disable-comment-no-duplicate-rules.js"
import { HerbDisableCommentNoRedundantAllRule } from "../../src/rules/herb-disable-comment-no-redundant-all.js"
import { HerbDisableCommentUnnecessaryRule } from "../../src/rules/herb-disable-comment-unnecessary.js"
import { HerbDisableCommentValidRuleNameRule } from "../../src/rules/herb-disable-comment-valid-rule-name.js"
import { HTMLNoTitleAttributeRule } from "../../src/rules/html-no-title-attribute.js"

import type { RuleClass } from "../../src/types.js"

const positions: [string, (comment: string) => string][] = [
  ["between attributes", comment => `<div\n  class="a" ${comment}\n>T</div>`],
  ["before the first attribute", comment => `<div ${comment} class="a">T</div>`],
  ["inside a void element", comment => `<input ${comment}>`],
  ["inside a quoted attribute value", comment => `<div class="a ${comment}">T</div>`],
  ["inside an attribute value next to an output tag", comment => `<div class="<%= a %> ${comment}">T</div>`],
  ["inside an attribute name", comment => `<div data-${comment}a="b">T</div>`],
  ["inside a conditional in an open tag", comment => `<div <% if a %>${comment} class="a"<% end %>>T</div>`],
  ["inside an HTML comment", comment => `<!-- ${comment} -->`],
  ["inside a pattern matching branch", comment => `<% case a %>\n<% in 1 %>\n  ${comment}\n<% end %>`],
]

function lint(rule: RuleClass, source: string) {
  const { offenses } = new Linter(Herb, [rule, HTMLNoTitleAttributeRule]).lint(source)

  return offenses.map(({ rule, message, location }) => {
    const { start, end } = location
    const line = source.split("\n")[start.line - 1]

    return { rule, message, source: start.line === end.line ? line.slice(start.column, end.column) : null }
  })
}

describe("herb:disable comments inside markup", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  describe.each(positions)("%s", (_name, template) => {
    test("herb-disable-comment-unnecessary", () => {
      const comment = "<%# herb:disable html-no-title-attribute %>"

      expect(lint(HerbDisableCommentUnnecessaryRule, template(comment))).toEqual([{
        rule: "herb-disable-comment-unnecessary",
        message: "No offenses from `html-no-title-attribute` on this line. Remove the `herb:disable` comment.",
        source: comment,
      }])
    })

    test("herb-disable-comment-valid-rule-name", () => {
      expect(lint(HerbDisableCommentValidRuleNameRule, template("<%# herb:disable html-no-title-attributes %>"))).toEqual([{
        rule: "herb-disable-comment-valid-rule-name",
        message: "Unknown rule `html-no-title-attributes`. Did you mean `html-no-title-attribute`?",
        source: "html-no-title-attributes",
      }])
    })

    test("herb-disable-comment-malformed", () => {
      const comment = "<%# herb:disablehtml-no-title-attribute %>"

      expect(lint(HerbDisableCommentMalformedRule, template(comment))).toEqual([{
        rule: "herb-disable-comment-malformed",
        message: "`herb:disable` comment is missing a space after `herb:disable`. Add a space before the rule names.",
        source: comment,
      }])
    })

    test("herb-disable-comment-missing-rules", () => {
      const comment = "<%# herb:disable %>"

      expect(lint(HerbDisableCommentMissingRulesRule, template(comment))).toEqual([{
        rule: "herb-disable-comment-missing-rules",
        message: "`herb:disable` comment is missing rule names. Specify `all` or list specific rules to disable.",
        source: comment,
      }])
    })

    test("herb-disable-comment-no-duplicate-rules", () => {
      const comment = "<%# herb:disable html-no-title-attribute, html-no-title-attribute %>"

      expect(lint(HerbDisableCommentNoDuplicateRulesRule, template(comment))).toEqual([{
        rule: "herb-disable-comment-no-duplicate-rules",
        message: "Duplicate rule `html-no-title-attribute` in `herb:disable` comment. Remove the duplicate.",
        source: "html-no-title-attribute",
      }])
    })

    test("herb-disable-comment-no-redundant-all", () => {
      const comment = "<%# herb:disable all, html-no-title-attribute %>"

      expect(lint(HerbDisableCommentNoRedundantAllRule, template(comment))).toEqual([{
        rule: "herb-disable-comment-no-redundant-all",
        message: "Using `all` with specific rules is redundant. Use `herb:disable all` by itself or list only specific rules.",
        source: "all",
      }])
    })
  })

  test("reports nothing when the comment between attributes disables an offense", () => {
    expect(lint(HerbDisableCommentUnnecessaryRule, dedent`
      <div
        title="a" <%# herb:disable html-no-title-attribute %>
      >T</div>
    `)).toEqual([])
  })

  test("reports nothing when the comment inside an attribute value disables an offense", () => {
    expect(lint(HerbDisableCommentUnnecessaryRule, dedent`
      <div title="a <%# herb:disable html-no-title-attribute %>">T</div>
    `)).toEqual([])
  })
})
