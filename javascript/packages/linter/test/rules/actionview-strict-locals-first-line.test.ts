import dedent from "dedent"
import { describe, test } from "vitest"
import { ActionViewStrictLocalsFirstLineRule } from "../../src/rules/actionview-strict-locals-first-line.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ActionViewStrictLocalsFirstLineRule, { enabled: true })

describe("ActionViewStrictLocalsFirstLineRule", () => {
  test("allows strict locals on line 1 followed by a blank line", () => {
    assertNoOffenses(dedent`
      <%# locals: (user:) %>

      <div><%= user.name %></div>
    `, { fileName: "_partial.html.erb" })
  })

  test("allows strict locals on line 1 with no content after", () => {
    assertNoOffenses(`<%# locals: (user:) %>`, { fileName: "_partial.html.erb" })
    assertNoOffenses(`<%# locals: (user:) %>\n`, { fileName: "_partial.html.erb" })
  })

  test("flags strict locals not on the first line", () => {
    expectOffense("Strict locals declaration must be on the first line of the template.")

    assertOffenses(dedent`
      <div class="card">
        <%# locals: (user:) %>
        <%= user.name %>
      </div>
    `, { fileName: "_card.html.erb" })
  })

  test("flags strict locals after a leading blank line", () => {
    expectOffense("Strict locals declaration must be on the first line of the template.")

    assertOffenses(`\n<%# locals: (user:) %>`, { fileName: "_partial.html.erb" })
  })

  test("flags strict locals after other content", () => {
    expectOffense("Strict locals declaration must be on the first line of the template.")

    assertOffenses(dedent`
      <%# This is a comment %>
      <%# locals: (user:) %>
    `, { fileName: "_partial.html.erb" })
  })

  test("flags strict locals on line 1 without a blank line before content", () => {
    expectOffense("Add a blank line after the strict locals declaration.")

    assertOffenses(dedent`
      <%# locals: (user:) %>
      <div><%= user.name %></div>
    `, { fileName: "_partial.html.erb" })
  })

  test("flags strict locals on line 1 without a blank line before an ERB tag", () => {
    expectOffense("Add a blank line after the strict locals declaration.")

    assertOffenses(dedent`
      <%# locals: (message:) %>
      <%= message %>
    `, { fileName: "_partial.html.erb" })
  })

  test("flags a declaration that is not on the first line of a non-partial template", () => {
    expectOffense("Strict locals declaration must be on the first line of the template.")

    assertOffenses(dedent`
      <div class="card">
        <%# locals: (user:) %>
      </div>
    `, { fileName: "show.html.erb" })
  })

  test("allows a declaration on line 1 of a non-partial template", () => {
    assertNoOffenses(dedent`
      <%# locals: (user:) %>

      <div><%= user.name %></div>
    `, { fileName: "show.html.erb" })
  })

  test("flags a layout declaration that is missing the blank line after it", () => {
    expectOffense("Add a blank line after the strict locals declaration.")

    assertOffenses(dedent`
      <%# locals: (**) %>
      <html><body><%= yield %></body></html>
    `, { fileName: "app/views/layouts/application.html.erb" })
  })

  test("does not flag when no strict locals declaration", () => {
    assertNoOffenses(dedent`
      <div><%= user.name %></div>
    `, { fileName: "_partial.html.erb" })
  })

  test("checks a declaration even when the filename is not provided", () => {
    expectOffense("Strict locals declaration must be on the first line of the template.")

    assertOffenses(`\n<%# locals: (user:) %>`, { fileName: undefined })
  })

  test("allows strict locals with whitespace trimming marker on line 1 with blank line", () => {
    assertNoOffenses(dedent`
      <%# locals: (user:) -%>

      <div><%= user.name %></div>
    `, { fileName: "_partial.html.erb" })
  })

  test("flags strict locals inside an HTML element", () => {
    expectOffense("Strict locals declaration must be on the first line of the template.")

    assertOffenses(dedent`
      <div>
        <%# locals: (user:) %>
        <%= user.name %>
      </div>
    `, { fileName: "_partial.html.erb" })
  })

  test("allows a trailing herb:disable comment followed by a blank line", () => {
    assertNoOffenses(dedent`
      <%# locals: (user:) %> <%# herb:disable actionview-no-unused-strict-locals %>

      <div>Content</div>
    `, { fileName: "_partial.html.erb" })
  })

  test("allows a trailing herb:disable comment without a space before it", () => {
    assertNoOffenses(dedent`
      <%# locals: (user:) -%><%# herb:disable actionview-no-unused-strict-locals -%>

      <div>Content</div>
    `, { fileName: "_partial.html.erb" })
  })

  test("allows a trailing herb:disable comment with no content after", () => {
    assertNoOffenses(`<%# locals: (user:) %> <%# herb:disable actionview-no-unused-strict-locals %>`, { fileName: "_partial.html.erb" })
    assertNoOffenses(`<%# locals: (user:) %> <%# herb:disable actionview-no-unused-strict-locals %>\n`, { fileName: "_partial.html.erb" })
  })

  test("flags a trailing herb:disable comment without a blank line before content", () => {
    expectOffense("Add a blank line after the strict locals declaration.", [1, 0])

    assertOffenses(dedent`
      <%# locals: (user:) %> <%# herb:disable actionview-no-unused-strict-locals %>
      <div>Content</div>
    `, { fileName: "_partial.html.erb" })
  })

  test("flags a herb:disable comment on the line after the declaration", () => {
    expectOffense("Add a blank line after the strict locals declaration.")

    assertOffenses(dedent`
      <%# locals: (user:) %>
      <%# herb:disable actionview-no-unused-strict-locals %>

      <div>Content</div>
    `, { fileName: "_partial.html.erb" })
  })

  test("flags other content on the line of the declaration", () => {
    expectOffense("Add a blank line after the strict locals declaration.")

    assertOffenses(dedent`
      <%# locals: (user:) %> <%# Some helper comment %>

      <div>Content</div>
    `, { fileName: "_partial.html.erb" })
  })

  test("flags content after a trailing herb:disable comment", () => {
    expectOffense("Add a blank line after the strict locals declaration.")

    assertOffenses(dedent`
      <%# locals: (user:) %> <%# herb:disable actionview-no-unused-strict-locals %> <div>Content</div>
    `, { fileName: "_partial.html.erb" })
  })

  test("flags a text-only body without a blank line before it", () => {
    expectOffense("Add a blank line after the strict locals declaration.")

    assertOffenses(dedent`
      <%# locals: (user:) %>
      Hello
    `, { fileName: "_partial.html.erb" })
  })

  test("flags a text-only body after a trailing herb:disable comment", () => {
    expectOffense("Add a blank line after the strict locals declaration.")

    assertOffenses(`<%# locals: (user:) %> <%# herb:disable actionview-no-unused-strict-locals %>Hello`, { fileName: "_partial.html.erb" })
  })
})
