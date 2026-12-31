import dedent from "dedent"
import { describe, test } from "vitest"
import { HerbSlotsSingleDirectiveRule } from "../../src/rules/herb-slots-single-directive.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(HerbSlotsSingleDirectiveRule)

describe("herb-slots-single-directive", () => {
  test("allows a single client directive", () => {
    assertNoOffenses(dedent`
      <%# herb:slots client %>
      <div><%= @title %></div>
    `)
  })

  test("allows a single server directive", () => {
    assertNoOffenses(dedent`
      <%# herb:slots server %>
      <div><%= @title %></div>
    `)
  })

  test("allows a template without any directive", () => {
    assertNoOffenses(dedent`
      <div><%= @title %></div>
    `)
  })

  test("flags a second directive, naming the one that wins", () => {
    expectOffense("This template already declares `herb:slots client` on line 1, and the engine reads only the first directive, so this one does nothing. Remove it, and put the mode the template should use on the first directive.")

    assertOffenses(dedent`
      <%# herb:slots client %>
      <div><%= @title %></div>
      <%# herb:slots server %>
    `)
  })

  test("flags a duplicate even when both name the same mode", () => {
    expectOffense("This template already declares `herb:slots server` on line 1, and the engine reads only the first directive, so this one does nothing. Remove it, and put the mode the template should use on the first directive.")

    assertOffenses(dedent`
      <%# herb:slots server %>
      <%# herb:slots server %>
      <div><%= @title %></div>
    `)
  })

  test("flags every directive after the first", () => {
    expectOffense("This template already declares `herb:slots client` on line 1, and the engine reads only the first directive, so this one does nothing. Remove it, and put the mode the template should use on the first directive.")
    expectOffense("This template already declares `herb:slots client` on line 1, and the engine reads only the first directive, so this one does nothing. Remove it, and put the mode the template should use on the first directive.")

    assertOffenses(dedent`
      <%# herb:slots client %>
      <%# herb:slots server %>
      <%# herb:slots client %>
      <div><%= @title %></div>
    `)
  })
})
