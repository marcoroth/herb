import dedent from "dedent"
import { describe, test } from "vitest"
import { HerbRegionValidDirectiveRule } from "../../src/rules/herb-region-valid-directive.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(HerbRegionValidDirectiveRule)

describe("herb-region-valid-directive", () => {
  test("allows a keyed directive in a template with slots", () => {
    assertNoOffenses(dedent`
      <%# herb:slots client %>
      <%# herb:region post %>
      <div><%= post.title %></div>
    `)
  })

  test("allows a key made of several parts", () => {
    assertNoOffenses(dedent`
      <%# herb:slots %>
      <%# herb:region [post, :reactions] %>
      <div><%= post.title %></div>
    `)
  })

  test("allows directives that trim whitespace", () => {
    assertNoOffenses(dedent`
      <%#- herb:slots -%>
      <%#- herb:region post -%>
      <div><%= post.title %></div>
    `)
  })

  test("flags a directive that trims whitespace without a key", () => {
    expectOffense("`herb:region` needs a key, the expression that names this render of the partial, for example `<%# herb:region post %>`. Without one the regions keep their render-order numbers.")

    assertOffenses(dedent`
      <%# herb:slots %>
      <%#- herb:region -%>
      <div><%= post.title %></div>
    `)
  })

  test("allows a template without the directive", () => {
    assertNoOffenses(dedent`
      <%# herb:slots %>
      <div><%= post.title %></div>
    `)
  })

  test("leaves an ordinary comment alone", () => {
    assertNoOffenses(dedent`
      <%# herb:regional notes %>
      <div><%= post.title %></div>
    `)
  })

  test("flags a directive without a key", () => {
    expectOffense("`herb:region` needs a key, the expression that names this render of the partial, for example `<%# herb:region post %>`. Without one the regions keep their render-order numbers.")

    assertOffenses(dedent`
      <%# herb:slots %>
      <%# herb:region %>
      <div><%= post.title %></div>
    `)
  })

  test("flags a directive inside an element", () => {
    expectOffense("`herb:region` only takes effect at the top level of a template, outside every element and block. Move it to the top of the template.")

    assertOffenses(dedent`
      <%# herb:slots %>
      <div>
        <%# herb:region post %>
        <%= post.title %>
      </div>
    `)
  })

  test("flags a directive inside a block", () => {
    expectOffense("`herb:region` only takes effect at the top level of a template, outside every element and block. Move it to the top of the template.")

    assertOffenses(dedent`
      <%# herb:slots %>
      <% if post %>
        <%# herb:region post %>
      <% end %>
    `)
  })

  test("flags every directive after the first, naming the one that wins", () => {
    expectOffense("This template already declares `herb:region post` on line 2, and the engine reads only the first directive, so this one does nothing. Remove it.")
    expectOffense("This template already declares `herb:region post` on line 2, and the engine reads only the first directive, so this one does nothing. Remove it.")

    assertOffenses(dedent`
      <%# herb:slots %>
      <%# herb:region post %>
      <%# herb:region comment %>
      <%# herb:region post %>
      <div><%= post.title %></div>
    `)
  })

  test("allows a directive in a template without `herb:slots`", () => {
    assertNoOffenses(dedent`
      <%# herb:region post %>
      <div><%= post.title %></div>
    `)
  })
})
