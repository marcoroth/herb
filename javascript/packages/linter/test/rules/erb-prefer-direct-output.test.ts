import dedent from "dedent"
import { describe, test } from "vitest"
import { ERBPreferDirectOutputRule } from "../../src/rules/erb-prefer-direct-output.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ERBPreferDirectOutputRule)

describe("erb-prefer-direct-output", () => {
  test("passes for variable output", () => {
    assertNoOffenses('<%= variable %>')
  })

  test("passes for method call output", () => {
    assertNoOffenses('<%= some_method %>')
  })

  test("passes for method chain output", () => {
    assertNoOffenses('<%= object.method %>')
  })

  test("passes for method call with string argument", () => {
    assertNoOffenses('<%= t("hello") %>')
  })

  test("passes for integer literal output", () => {
    assertNoOffenses('<%= 42 %>')
  })

  test("passes for boolean literal output", () => {
    assertNoOffenses('<%= true %>')
  })

  test("passes for symbol literal output", () => {
    assertNoOffenses('<%= :symbol %>')
  })

  test("passes for plain text content", () => {
    assertNoOffenses('Title')
  })

  test("passes for plain text inside element", () => {
    assertNoOffenses('<div>Title</div>')
  })

  test("passes for silent ERB tag with string", () => {
    assertNoOffenses('<% "Title" %>')
  })

  test("passes for ERB output with concatenation", () => {
    assertNoOffenses('<%= "Hello" + " " + "World" %>')
  })

  test("passes for ERB output with ternary", () => {
    assertNoOffenses('<%= condition ? "yes" : "no" %>')
  })

  test("passes for ERB output with method on string", () => {
    assertNoOffenses('<%= "Title".upcase %>')
  })

  test("passes for ERB output with html_safe", () => {
    assertNoOffenses('<%= "Title".html_safe %>')
  })

  test("passes for ERB output with freeze", () => {
    assertNoOffenses('<%= "Title".freeze %>')
  })

  test("passes for empty ERB output", () => {
    assertNoOffenses('<%=  %>')
  })

  test("passes for ERB output in attribute", () => {
    assertNoOffenses('<div class="<%= css_class %>">content</div>')
  })

  test("passes for ERB output in complex template", () => {
    assertNoOffenses(dedent`
      <div class="container">
        <% if user.admin? %>
          <span class="badge"><%= user.name %></span>
        <% end %>
      </div>
    `)
  })

  test("fails for double-quoted string literal", () => {
    expectOffense(
      'Avoid outputting string literal `"Title"`. Use `Title` instead.',
    )

    assertOffenses('<%= "Title" %>')
  })

  test("fails for single-quoted string literal", () => {
    expectOffense(
      "Avoid outputting string literal `'Title'`. Use `Title` instead.",
    )

    assertOffenses("<%= 'Title' %>")
  })

  test("fails for empty string literal", () => {
    expectOffense(
      'Avoid outputting string literal `""`. Remove the empty output tag instead.',
    )

    assertOffenses('<%= "" %>')
  })

  test("fails for interpolated string with single expression", () => {
    expectOffense(
      'Avoid outputting interpolated string `"#{key}"`. Use `<%= key %>` instead.',
    )

    assertOffenses('<%= "#{key}" %>')
  })

  test("fails for interpolated string with multiple expressions", () => {
    expectOffense(
      'Avoid outputting interpolated string `"#{key} (#{participants.size})"`. Use `<%= key %> (<%= participants.size %>)` instead.',
    )

    assertOffenses('<%= "#{key} (#{participants.size})" %>')
  })

  test("fails for interpolated string with text and expression", () => {
    expectOffense(
      'Avoid outputting interpolated string `"Hello #{name}"`. Use `Hello <%= name %>` instead.',
    )

    assertOffenses('<%= "Hello #{name}" %>')
  })

  test("shows the exact rewrite for trailing text", () => {
    expectOffense(
      'Avoid outputting interpolated string `"#{i + 1}."`. Use `<%= i + 1 %>.` instead.',
    )

    assertOffenses('<%= "#{i + 1}." %>')
  })

  test("fails for raw output with string literal", () => {
    expectOffense(
      'Avoid outputting string literal `"Title"`. Use `Title` instead.',
    )

    assertOffenses('<%== "Title" %>')
  })

  test("fails for raw output with interpolated string", () => {
    expectOffense(
      'Avoid outputting interpolated string `"#{key}"`. Use `<%== key %>` instead.',
    )

    assertOffenses('<%== "#{key}" %>')
  })

  test("fails for string literal inside element", () => {
    expectOffense(
      'Avoid outputting string literal `"Title"`. Use `Title` instead.',
    )

    assertOffenses('<h1><%= "Title" %></h1>')
  })

  test("fails for string literal in attribute value", () => {
    expectOffense(
      'Avoid outputting string literal `"active"`. Use `active` instead.',
    )

    assertOffenses('<div class="<%= "active" %>">content</div>')
  })

  test("reports multiple offenses", () => {
    expectOffense(
      'Avoid outputting string literal `"Hello"`. Use `Hello` instead.',
    )
    expectOffense(
      'Avoid outputting string literal `"World"`. Use `World` instead.',
    )

    assertOffenses(dedent`
      <div>
        <%= "Hello" %>
        <%= "World" %>
      </div>
    `)
  })

  test("reports offense at correct location", () => {
    expectOffense(
      'Avoid outputting string literal `"Title"`. Use `Title` instead.',
      [2, 6],
    )

    assertOffenses(dedent`
      <div>
        <%= "Title" %>
      </div>
    `)
  })

  test("reports mixed string and interpolated string offenses", () => {
    expectOffense(
      'Avoid outputting string literal `"Title"`. Use `Title` instead.',
    )
    expectOffense(
      'Avoid outputting interpolated string `"#{key}"`. Use `<%= key %>` instead.',
    )

    assertOffenses(dedent`
      <div>
        <%= "Title" %>
        <%= "#{key}" %>
      </div>
    `)
  })

  test("fails for string literal inside control flow", () => {
    expectOffense(
      'Avoid outputting string literal `"Admin"`. Use `Admin` instead.',
    )

    assertOffenses(dedent`
      <% if user.admin? %>
        <%= "Admin" %>
      <% end %>
    `)
  })

  test("passes for string literal containing `<`", () => {
    assertNoOffenses('<p><%= "a <b> c" %></p>')
  })

  test("passes for string literal containing `&`", () => {
    assertNoOffenses('<p><%= "a & b" %></p>')
  })

  test("passes for interpolated string containing `<`", () => {
    assertNoOffenses('<p><%= "#{a} <request body> -- #{b}" %></p>')
  })

  test("passes for interpolated string containing `&`", () => {
    assertNoOffenses('<p><%= "#{a} & #{b}" %></p>')
  })

  test("passes for string literal in an unquoted attribute value", () => {
    assertNoOffenses('<div id=<%= "foo" %>>y</div>')
  })

  test("passes for interpolated string in an unquoted attribute value", () => {
    assertNoOffenses('<div id=<%= "#{a}_#{b}" %>>y</div>')
  })

  test("passes for string literal containing the enclosing double quote", () => {
    assertNoOffenses(`<div title="<%= "say \\"hi\\"" %>">y</div>`)
  })

  test("passes for string literal containing the enclosing single quote", () => {
    assertNoOffenses(`<div title='<%= "it\\'s" %>'>y</div>`)
  })

  test("fails for string literal containing a quote the enclosing attribute does not use", () => {
    expectOffense(
      `Avoid outputting string literal \`"it's"\`. Use \`it's\` instead.`,
    )

    assertOffenses(`<div title="<%= "it's" %>">y</div>`)
  })

  test("fails for string literal containing `>`", () => {
    expectOffense(
      'Avoid outputting string literal `"a > b"`. Use `a > b` instead.',
    )

    assertOffenses('<p><%= "a > b" %></p>')
  })

  test("fails for interpolated string in a quoted attribute value", () => {
    expectOffense(
      'Avoid outputting interpolated string `"#{a}_#{b}"`. Use `<%= a %>_<%= b %>` instead.',
    )

    assertOffenses('<div id="<%= "#{a}_#{b}" %>">y</div>')
  })
})
