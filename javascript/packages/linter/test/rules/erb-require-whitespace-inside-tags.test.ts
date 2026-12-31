import { describe, test } from "vitest"
import dedent from "dedent";

import { ERBRequireWhitespaceRule } from "../../src/rules/erb-require-whitespace-inside-tags";
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectError, expectInfo, assertOffenses } = createLinterTest(ERBRequireWhitespaceRule)

describe("erb-require-whitespace-inside-tags", () => {

  test("should not report for correct whitespace in ERB tags", () => {
    const html = dedent`
      <% if admin %>
        Hello, admin.
      <% end %>
    `

    assertNoOffenses(html)
  })

  test("should require a space after <% and before %> in ERB tags", () => {
    const html = dedent`
      <%if true%>
      <% end %>
    `

    expectError("Add whitespace after `<%`.")
    expectError("Add whitespace before `%>`.")
    assertOffenses(html)
  })

  test("should require a space after <%= and before %> in ERB output tags", () => {
    const html = dedent`
      <%=user.name%>
      <%= user.name %>
    `

    expectError("Add whitespace after `<%=`.")
    expectError("Add whitespace before `%>`.")
    assertOffenses(html)
  })

  test("should report errors for only missing opening whitespace", () => {
    const html = dedent`
      <%if user %>
        Hello, user.
      <% end %>
    `

    expectError("Add whitespace after `<%`.")
    assertOffenses(html)
  })

  test("should report errors for only missing closing whitespace", () => {
    const html = dedent`
      <% if admin%>
        Hello, admin.
      <% end %>
    `

    expectError("Add whitespace before `%>`.")
    assertOffenses(html)
  })

  test("should report multiple errors for multiple offenses", () => {
    const html = dedent`
      <%=user.name%>
      <%if admin%>
        Hello, admin.
      <%end%>
    `

    expectError("Add whitespace after `<%=`.")
    expectError("Add whitespace before `%>`.")
    expectError("Add whitespace after `<%`.")
    expectError("Add whitespace before `%>`.")
    expectError("Add whitespace after `<%`.")
    expectError("Add whitespace before `%>`.")
    assertOffenses(html)
  })

  test("should not report for non-ERB content", () => {
    const html = dedent`
      <div>Hello</div>
      <p>World</p>
    `

    assertNoOffenses(html)
  })

  test("should handle mixed correct and incorrect ERB tags", () => {
    const html = dedent`
      <%= user.name %>
      <%=user.email%>
      <% if admin %>
        <h1>Hello, admin.</h1>
      <%end%>
    `

    expectError("Add whitespace after `<%=`.")
    expectError("Add whitespace before `%>`.")
    expectError("Add whitespace after `<%`.")
    expectError("Add whitespace before `%>`.")
    assertOffenses(html)
  })

  test("should handle empty erb tags", () => {
    const html = dedent`
      <% %>
      <%= %>
      <% if true %> <% end %>
      <%

      %>
    `

    assertNoOffenses(html)
  })

  test("should require whitespace after # in ERB comment tags", () => {
    const html = dedent`
      <%# This is a comment %>
      <%#This is a comment without spaces%>
      <%# %>
    `

    expectError("Add whitespace after `<%#`.")
    expectError("Add whitespace before `%>`.")
    assertOffenses(html)
  })

  test("should not report ERB comment tags with equals signs", () => {
    const html = dedent`
      <%#= link_to "New watch list", new_watch_list_path, class: "btn btn-ghost" %>
    `

    assertNoOffenses(html)
  })

  test("should report ERB comment tags with equals sign and no space after", () => {
    const html = dedent`
      <%#=link_to "New watch list", new_watch_list_path, class: "btn btn-ghost"%>
    `

    expectInfo("Add whitespace after `<%#=`. This looks like a temporarily commented ERB tag.")
    expectError("Add whitespace before `%>`.")
    assertOffenses(html)
  })

  test("should not report ERB comment tags with equals followed by space", () => {
    const html = dedent`
      <%# = link_to "New watch list", new_watch_list_path, class: "btn btn-ghost" %>
    `

    assertNoOffenses(html)
  })

  test("should not report ERB comment tags that look like section dividers", () => {
    const html = dedent`
      <%# === Section === %>
    `

    assertNoOffenses(html)
  })

  test("should not report ERB comment tags with double equals followed by space", () => {
    const html = dedent`
      <%#== raw_content %>
    `

    assertNoOffenses(html)
  })

  test("should report ERB comment tags with double equals and no space after", () => {
    const html = dedent`
      <%#==raw_content %>
    `

    expectInfo("Add whitespace after `<%#==`. This looks like a temporarily commented ERB tag.")
    assertOffenses(html)
  })

  test("should handle multi-line ERB comment tags", () => {
    const html = dedent`
      <%#
        This is a multi-line comment
        with multiple lines
      %>

      <%#=
        link_to "New watch list",
        new_watch_list_path,
        class: "btn btn-ghost"
      %>
    `

    assertNoOffenses(html)
  })

  test("allows escaped comment tag without whitespace after the opening", () => {
    assertNoOffenses(dedent`
      <%%# locals: (user:) %>
      <p><%%= user.name %></p>
    `)
  })
})
