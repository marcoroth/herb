import dedent from "dedent"
import { describe, test } from "vitest"
import { HerbRegionValidDirectiveRule } from "../../src/rules/herb-region-valid-directive.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectError, assertOffenses } = createLinterTest(HerbRegionValidDirectiveRule)

const MISSING_KEY = "`herb:region` needs a key, the expression that names this render of the partial, for example `<%# herb:region post %>`. Without one the regions keep their render-order numbers."
const NOT_TOP_LEVEL = "`herb:region` only takes effect at the top level of a template, outside every element and block. Move it to the top of the template."
const MISSING_SLOTS = "`herb:region` keys the regions of a template with slots, but this template never opts into slots, so the directive does nothing. Add `<%# herb:slots client %>` or `<%# herb:slots server %>`, or remove the directive."

const duplicate = (key: string, line: number) => `This template already declares \`herb:region ${key}\` on line ${line}, and the engine reads only the first directive, so this one does nothing. Remove it.`

describe("herb-region-valid-directive", () => {
  test("allows a keyed directive in a template with slots", () => {
    expectNoOffenses(dedent`
      <%# herb:slots client %>
      <%# herb:region post %>
      <div><%= post.title %></div>
    `)
  })

  test("allows a key made of several parts", () => {
    expectNoOffenses(dedent`
      <%# herb:slots %>
      <%# herb:region [post, :reactions] %>
      <div><%= post.title %></div>
    `)
  })

  test("allows directives that trim whitespace", () => {
    expectNoOffenses(dedent`
      <%#- herb:slots -%>
      <%#- herb:region post -%>
      <div><%= post.title %></div>
    `)
  })

  test("flags a directive that trims whitespace without a key", () => {
    expectError(MISSING_KEY)

    assertOffenses(dedent`
      <%# herb:slots %>
      <%#- herb:region -%>
      <div><%= post.title %></div>
    `)
  })

  test("allows a template without the directive", () => {
    expectNoOffenses(dedent`
      <%# herb:slots %>
      <div><%= post.title %></div>
    `)
  })

  test("leaves an ordinary comment alone", () => {
    expectNoOffenses(dedent`
      <%# herb:regional notes %>
      <div><%= post.title %></div>
    `)
  })

  test("flags a directive without a key", () => {
    expectError(MISSING_KEY)

    assertOffenses(dedent`
      <%# herb:slots %>
      <%# herb:region %>
      <div><%= post.title %></div>
    `)
  })

  test("flags a directive inside an element", () => {
    expectError(NOT_TOP_LEVEL)

    assertOffenses(dedent`
      <%# herb:slots %>
      <div>
        <%# herb:region post %>
        <%= post.title %>
      </div>
    `)
  })

  test("flags a directive inside a block", () => {
    expectError(NOT_TOP_LEVEL)

    assertOffenses(dedent`
      <%# herb:slots %>
      <% if post %>
        <%# herb:region post %>
      <% end %>
    `)
  })

  test("flags every directive after the first, naming the one that wins", () => {
    expectError(duplicate("post", 2))
    expectError(duplicate("post", 2))

    assertOffenses(dedent`
      <%# herb:slots %>
      <%# herb:region post %>
      <%# herb:region comment %>
      <%# herb:region post %>
      <div><%= post.title %></div>
    `)
  })

  test("flags a directive in a template without slots", () => {
    expectError(MISSING_SLOTS)

    assertOffenses(dedent`
      <%# herb:region post %>
      <div><%= post.title %></div>
    `)
  })
})
