import dedent from "dedent"
import { describe, test } from "vitest"
import { ERBCommentSyntax } from "../../src/rules/erb-comment-syntax.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectError, assertOffenses } = createLinterTest(ERBCommentSyntax)

describe("ERBCommentSyntax", () => {
  test("when the ERB comment syntax is correct", () => {
    expectNoOffenses(dedent`
      <%# good comment %>
    `)
  })

  test("when the ERB multi-line comment syntax is correct", () => {
    expectNoOffenses(dedent`
      <%
        # good comment
      %>
    `)
  })

  test("when the ERB multi-line comment syntax is correct with multiple comment lines", () => {
    expectNoOffenses(dedent`
      <%
        # good comment
        # good comment
      %>
    `)
  })

  test("shouldn't flag strict locals declaration since erb-strict-locals-comment-syntax covers it", () => {
    expectNoOffenses(dedent`
      <% # locals: () %>
      <% # locals: (user:) %>
      <% # locals: (user: "default") %>
      <% # locals: (user: "default", **attributes) %>
    `)
  })

  test("when code follows a strict locals declaration", () => {
    expectError("Move the comment in `<% #` into its own `<%#` tag. Changing the tag to `<%#` would also comment out the code after the comment.")

    assertOffenses(dedent`
      <% # locals: (user:)
        name = user.name %>
    `)
  })

  test("shouldn't flag escaped ERB tags since they output literal text", () => {
    expectNoOffenses(dedent`
      <%% # shown as text %>
      <%% # shown as text
        x = 1 %>
    `)
  })

  test("when the ERB comment syntax is incorrect", () => {
    expectError("Use `<%#` instead of `<% #`. Ruby comments immediately after ERB tags can cause parsing issues.")

    assertOffenses(dedent`
      <% # bad comment %>
    `)
  })

  test("when the ERB comment syntax is incorrect multiple times in one file", () => {
    expectError("Use `<%#` instead of `<% #`. Ruby comments immediately after ERB tags can cause parsing issues.")
    expectError("Use `<%#` instead of `<%= #`. Ruby comments immediately after ERB tags can cause parsing issues.")

    assertOffenses(dedent`
      <% # first bad comment %>
      <%= # second bad comment %>
    `)
  })

  test("when herb:disable is used with incorrect ERB syntax", () => {
    expectError("Use `<%#` instead of `<% #` for `herb:disable` directives. Herb directives only work with ERB comment syntax (`<%# ... %>`).")

    assertOffenses(dedent`
      <DIV></DIV><% # herb:disable html-tag-name-lowercase %>
    `)
  })

  test("when herb:disable all is used with incorrect ERB syntax", () => {
    expectError("Use `<%#` instead of `<% #` for `herb:disable` directives. Herb directives only work with ERB comment syntax (`<%# ... %>`).")

    assertOffenses(dedent`
      <DIV></DIV><% # herb:disable all %>
    `)
  })

  test("when herb:disable is used with incorrect ERB output syntax", () => {
    expectError("Use `<%#` instead of `<%= #` for `herb:disable` directives. Herb directives only work with ERB comment syntax (`<%# ... %>`).")

    assertOffenses(dedent`
      <DIV></DIV><%= # herb:disable html-tag-name-lowercase %>
    `)
  })

  test("when herb:disable has extra whitespace with incorrect syntax", () => {
    expectError("Use `<%#` instead of `<% #` for `herb:disable` directives. Herb directives only work with ERB comment syntax (`<%# ... %>`).")

    assertOffenses(dedent`
      <DIV></DIV><%  #  herb:disable html-tag-name-lowercase %>
    `)
  })

  test("when ERB escaped output tag is used with incorrect syntax", () => {
    expectError("Use `<%#` instead of `<%== #`. Ruby comments immediately after ERB tags can cause parsing issues.")

    assertOffenses(dedent`
      <%== # escaped output comment %>
    `)
  })

  test("when ERB tag has multiple spaces before #", () => {
    expectError("Use `<%#` instead of `<%= #`. Ruby comments immediately after ERB tags can cause parsing issues.")

    assertOffenses(dedent`
      <%=   # comment with multiple spaces %>
    `)
  })

  test("when ERB trim tag is used with incorrect syntax", () => {
    expectError("Use `<%#` instead of `<%- #`. Ruby comments immediately after ERB tags can cause parsing issues.")

    assertOffenses(dedent`
      <%-  # trim tag comment %>
    `)
  })

  test("when ERB tag has many spaces before #", () => {
    expectError("Use `<%#` instead of `<% #`. Ruby comments immediately after ERB tags can cause parsing issues.")

    assertOffenses(dedent`
      <%    # comment with many spaces %>
    `)
  })

  test("does not report a comment on a later line of a multi-line tag", () => {
    expectNoOffenses(dedent`
      <% 
        # Get the dashboard class name
        name = page.resource_name
      %>
    `)
  })

  test("when code follows the comment in a tag alone on its line", () => {
    expectError("Move the comment in `<% #` into its own `<%#` tag. Changing the tag to `<%#` would also comment out the code after the comment.")
    expectError("Move the comment in `<%= #` into its own `<%#` tag. Changing the tag to `<%#` would also comment out the code after the comment.")

    assertOffenses(dedent`
      <% # set up the name
        name = user.name %>
      <%= # show the name
        user.name %>
    `)
  })

  test("when code follows the comment in a tag that shares its line", () => {
    expectError("Move the comment in `<% #` into its own `<%#` tag. Changing the tag to `<%#` would also comment out the code after the comment.")

    assertOffenses(dedent`
      <p>Hi <% # set up the name
        name = user.name %><%= name %></p>
    `)
  })

  test("when code follows the comment in a tag with trim markers", () => {
    expectError("Move the comment in `<%- #` into its own `<%#` tag. Changing the tag to `<%#` would also comment out the code after the comment.")
    expectError("Move the comment in `<% #` into its own `<%#` tag. Changing the tag to `<%#` would also comment out the code after the comment.")

    assertOffenses(dedent`
      <%- # set up the name
        name = user.name %>
      <% # set up the title
        title = user.title -%>
    `)
  })

  test("when a comment line is mixed into the code", () => {
    expectError("Move the comment in `<% #` into its own `<%#` tag. Changing the tag to `<%#` would also comment out the code after the comment.")

    assertOffenses(dedent`
      <% # set up the name
        name = user.name
        # and the title
        title = user.title
      %>
    `)
  })

  test("when code follows a herb:disable comment", () => {
    expectError("Move the comment in `<% #` into its own `<%#` tag. Changing the tag to `<%#` would also comment out the code after the comment.")

    assertOffenses(dedent`
      <% # herb:disable erb-no-output-control-flow
        name = user.name %>
    `)
  })
})
