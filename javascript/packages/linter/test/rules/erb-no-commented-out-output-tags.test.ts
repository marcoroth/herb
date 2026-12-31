import { describe, test, expect, beforeAll } from "vitest"

import { Herb } from "@herb-tools/node-wasm"
import { Linter } from "../../src/linter"
import dedent from "dedent";

import { ERBNoCommentedOutOutputTagsRule } from "../../src/rules/erb-no-commented-out-output-tags";
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ERBNoCommentedOutOutputTagsRule)

describe("erb-no-commented-out-output-tags", () => {
  test("should report a commented out output tag without whitespace", () => {
    expectOffense("`<%#=` looks like a temporarily commented ERB output tag. Remove it, or restore it to `<%=` if it's still needed.", [1, 0])

    assertOffenses(dedent`
      <%#= link_to "New watch list", new_watch_list_path %>
    `)
  })

  test("should report a commented out output tag with whitespace after the hash", () => {
    expectOffense("`<%# =` looks like a temporarily commented ERB output tag. Remove it, or restore it to `<%=` if it's still needed.", [1, 0])

    assertOffenses(dedent`
      <%# = link_to "New watch list", new_watch_list_path %>
    `)
  })

  test("should report a commented out raw output tag", () => {
    expectOffense("`<%#==` looks like a temporarily commented ERB output tag. Remove it, or restore it to `<%==` if it's still needed.", [1, 0])

    assertOffenses(dedent`
      <%#== raw_content %>
    `)
  })

  test("should report a commented out raw output tag with whitespace after the hash", () => {
    expectOffense("`<%# ==` looks like a temporarily commented ERB output tag. Remove it, or restore it to `<%==` if it's still needed.", [1, 0])

    assertOffenses(dedent`
      <%# == raw_content %>
    `)
  })

  test("should report each commented out tag separately", () => {
    expectOffense("`<%#=` looks like a temporarily commented ERB output tag. Remove it, or restore it to `<%=` if it's still needed.", [1, 0])
    expectOffense("`<%# =` looks like a temporarily commented ERB output tag. Remove it, or restore it to `<%=` if it's still needed.", [3, 0])

    assertOffenses(dedent`
      <%#= user.name %>
      <%= user.email %>
      <%# = user.address %>
    `)
  })

  test("should not report regular prose comments", () => {
    assertNoOffenses(dedent`
      <%# This is a comment %>
      <%# hello world %>
      <%# TODO: revisit this %>
    `)
  })

  test("should not report comments used as section dividers", () => {
    assertNoOffenses(dedent`
      <%# === Section === %>
      <%# ==== %>
      <%#=== Section %>
    `)
  })

  test("should not report regular ERB tags", () => {
    assertNoOffenses(dedent`
      <%= user.name %>
      <% if admin %>
        Hello, admin.
      <% end %>
      <%== raw_content %>
    `)
  })

  test("should not report empty comment tags", () => {
    assertNoOffenses(dedent`
      <%# %>
      <%#%>
    `)
  })

  test("should not report a comment where the equals sign is on a later line", () => {
    assertNoOffenses(dedent`
      <%#
        = link_to "New watch list", new_watch_list_path
      %>
    `)
  })

  test("should not report herb:disable directives", () => {
    assertNoOffenses(dedent`
      <%# herb:disable erb-no-extra-whitespace-inside-tags %>
    `)
  })

  test("reports the whole ERB tag, not just the opening", async () => {
    await Herb.load()

    const source = `<%#= @conference.name %>`
    const linter = new Linter(Herb, [ERBNoCommentedOutOutputTagsRule])
    const { location } = linter.lint(source).offenses[0]

    expect(source.slice(location.start.column, location.end.column)).toBe(source)
  })
})
