import dedent from "dedent"
import { describe, test } from "vitest"

import { HerbDirectiveSyntaxRule } from "../../src/rules/herb-directive-syntax.js"
import { HerbStateDirectiveSyntaxRule } from "../../src/rules/herb-state-directive-syntax.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectError, assertOffenses } = createLinterTest(HerbDirectiveSyntaxRule)

const message = (key: string, expected: string) =>
  `The \`herb:${key}\` directive has to be spelled \`${expected}\`, on one line, with a single space in each gap and without trim markers.`

describe("herb-directive-syntax", () => {
  test("passes for directives in their canonical spelling", () => {
    expectNoOffenses(dedent`
      <%# herb:formatter ignore %>
      <%# herb:formatter ignore:content %>
      <%# herb:disable html-tag-name-lowercase, html-no-self-closing %>
      <%# herb:debug disable %>
      <%# herb:slots %>
      <ul>
        <% @items.each do |item| %>
          <%# herb:key item.id %>
          <li><%= item.name %></li>
        <% end %>
      </ul>
    `)
  })

  test("fails for a misspelled herb:linter ignore, which does not apply to the file", () => {
    expectError(message("linter", "<%# herb:linter ignore %>"))

    assertOffenses(`<%# herb:linter  ignore %>`)
  })

  test("passes for spacing inside the arguments", () => {
    expectNoOffenses(`<%# herb:key [item.id,  item.kind] %>`)
  })

  test("passes for comments that are not directives", () => {
    expectNoOffenses(dedent`
      <%#   A note about herb:disable   %>
      <%#locals: (name:) %>
      <!--  herb:disable  -->
    `)
  })

  test("leaves a name that runs into its arguments to herb-disable-comment-malformed", () => {
    expectNoOffenses(`<%#herb:disablehtml-tag-name-lowercase%>`)
  })

  test("leaves herb:state to herb-state-directive-syntax", () => {
    expectNoOffenses(`<%#herb:state (open: false)%>`)
  })

  test("fails without a space after the opening", () => {
    expectError(message("disable", "<%# herb:disable html-tag-name-lowercase %>"), [1, 5])

    assertOffenses(`<DIV><%#herb:disable html-tag-name-lowercase %></DIV>`)
  })

  test("fails without a space before the closing", () => {
    expectError(message("slots", "<%# herb:slots client %>"))

    assertOffenses(`<%# herb:slots client%>`)
  })

  test("fails for extra spaces in every gap", () => {
    expectError(message("formatter", "<%# herb:formatter ignore %>"), [1, 0])
    expectError(message("debug", "<%# herb:debug disable %>"), [2, 0])
    expectError(message("key", "<%# herb:key item.id %>"), [3, 0])
    expectError(message("slots", "<%# herb:slots %>"), [4, 0])

    assertOffenses(dedent`
      <%#  herb:formatter ignore %>
      <%# herb:debug   disable %>
      <%# herb:key item.id  %>
      <%# herb:slots  %>
    `)
  })

  test("fails for trim markers", () => {
    expectError(message("slots", "<%# herb:slots client %>"))
    expectError(message("debug", "<%# herb:debug disable %>"))

    assertOffenses(dedent`
      <%#- herb:slots client %>
      <%# herb:debug disable -%>
    `)
  })

  test("fails for a directive on several lines", () => {
    expectError(message("disable", "<%# herb:disable html-tag-name-lowercase %>"))

    assertOffenses(dedent`
      <%#
        herb:disable html-tag-name-lowercase
      %>
    `)
  })

  test("fails in a template with other parse errors", () => {
    expectError(message("debug", "<%# herb:debug disable %>"))

    assertOffenses(`<div><%= @name %><%#herb:debug disable %>`, { allowInvalidSyntax: true })
  })
})

describe("herb-directive-syntax next to herb-state-directive-syntax", () => {
  const { expectError, assertOffenses } = createLinterTest([HerbStateDirectiveSyntaxRule, HerbDirectiveSyntaxRule])

  test("reports a misspelled herb:state once", () => {
    expectError("The `herb:state` directive has to be spelled `<%# herb:state (open: false) %>`. Write it on one line as `<%# herb:state (...) %>`, with a single space in each gap, so the states it declares are read the same way everywhere.")

    assertOffenses(`<%#herb:state (open: false) %>`)
  })
})
