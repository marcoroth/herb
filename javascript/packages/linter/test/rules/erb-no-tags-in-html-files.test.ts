import dedent from "dedent"
import { describe, test } from "vitest"
import { ERBNoTagsInHTMLFilesRule } from "../../src/rules/erb-no-tags-in-html-files.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectWarning, assertOffenses } = createLinterTest(ERBNoTagsInHTMLFilesRule)

function message(basename: string): string {
  return `This ERB tag is not evaluated when \`${basename}\` is served as a static file. Move the markup to an \`.html.erb\` template, or remove the ERB tags.`
}

describe("erb-no-tags-in-html-files", () => {
  test("passes for a plain .html file without ERB", () => {
    expectNoOffenses("<h1>Welcome</h1>", { fileName: "public/index.html" })
  })

  test("passes for an .html.erb template", () => {
    expectNoOffenses("<h1><%= title %></h1>", { fileName: "app/views/pages/home.html.erb" })
  })

  test("passes for a .herb template", () => {
    expectNoOffenses("<h1><%= title %></h1>", { fileName: "app/views/pages/home.herb" })
  })

  test("passes for an .html+phone.erb template", () => {
    expectNoOffenses("<h1><%= title %></h1>", { fileName: "app/views/pages/home.html+phone.erb" })
  })

  test("passes without a file name", () => {
    expectNoOffenses("<h1><%= title %></h1>")
  })

  test("passes for escaped literal tags alone", () => {
    expectNoOffenses("<pre><%%= title %></pre>", { fileName: "public/index.html" })
    expectNoOffenses("<pre><%% title %></pre>", { fileName: "public/index.html" })
  })

  test("warns on an output tag", () => {
    expectWarning(message("index.html"), { line: 1, column: 4, endLine: 1, endColumn: 16 })

    assertOffenses("<h1><%= title %></h1>", { fileName: "public/index.html" })
  })

  test("warns on a control-flow block at the opening tag only", () => {
    expectWarning(message("index.html"), { line: 1, column: 0, endLine: 1, endColumn: 13 })

    assertOffenses(dedent`
      <% if user %>
        <p>Hello</p>
      <% end %>
    `, { fileName: "public/index.html" })
  })

  test("warns on a comment tag", () => {
    expectWarning(message("index.html"), { line: 1, column: 0, endLine: 1, endColumn: 16 })

    assertOffenses("<%# a comment %><p>Hello</p>", { fileName: "public/index.html" })
  })

  test("warns on a `herb:disable` comment", () => {
    expectWarning(message("index.html"), { line: 1, column: 0, endLine: 1, endColumn: 43 })

    assertOffenses("<%# herb:disable html-tag-name-lowercase %>\n<p>Hello</p>", { fileName: "public/index.html" })
  })

  test("warns on a tag in an attribute value", () => {
    expectWarning(message("index.html"), { line: 1, column: 12, endLine: 1, endColumn: 23 })

    assertOffenses('<div class="<%= name %>"></div>', { fileName: "public/index.html" })
  })

  test("warns on a tag in a script", () => {
    expectWarning(message("index.html"), { line: 2, column: 15, endLine: 2, endColumn: 34 })

    assertOffenses(dedent`
      <script>
        const name = <%= name.to_json %>
      </script>
    `, { fileName: "public/index.html" })
  })

  test("warns on a tag in a style element and in an HTML comment", () => {
    expectWarning(message("index.html"), { line: 1, column: 19, endLine: 1, endColumn: 31 })

    assertOffenses("<style>.a { color: <%= color %>; }</style>", { fileName: "public/index.html" })

    expectWarning(message("index.html"), { line: 1, column: 5, endLine: 1, endColumn: 19 })

    assertOffenses("<!-- <%= comment %> -->", { fileName: "public/index.html" })
  })

  test("warns on trim and raw output tags", () => {
    expectWarning(message("index.html"), { line: 1, column: 0, endLine: 1, endColumn: 13 })

    assertOffenses("<%- title -%>", { fileName: "public/index.html" })

    expectWarning(message("index.html"), { line: 1, column: 0, endLine: 1, endColumn: 13 })

    assertOffenses("<%== title %>", { fileName: "public/index.html" })
  })

  test("reports only one warning when there are several tags", () => {
    expectWarning(message("index.html"), { line: 1, column: 4, endLine: 1, endColumn: 16 })

    assertOffenses(dedent`
      <h1><%= title %></h1>
      <p><%= body %></p>
      <% if footer %>
        <footer><%= footer %></footer>
      <% end %>
    `, { fileName: "public/index.html" })
  })

  test("skips an escaped literal tag and reports the next real tag", () => {
    expectWarning(message("index.html"), { line: 2, column: 3, endLine: 2, endColumn: 14 })

    assertOffenses(dedent`
      <pre><%%= literal %></pre>
      <p><%= real %></p>
    `, { fileName: "public/index.html" })
  })

  test("skips an empty escaped tag", () => {
    expectNoOffenses("<pre><%%></pre>", { fileName: "public/index.html" })
  })

  test("skips an empty escaped tag and reports the next real tag", () => {
    expectWarning(message("index.html"), { line: 2, column: 3, endLine: 2, endColumn: 14 })

    assertOffenses(dedent`
      <pre><%%></pre>
      <p><%= real %></p>
    `, { fileName: "public/index.html" })
  })

  test("warns on an empty tag", () => {
    expectWarning(message("index.html"), { line: 1, column: 0, endLine: 1, endColumn: 5 })

    assertOffenses("<% %>", { fileName: "public/index.html" })
  })

  test("uses the real basename in the message", () => {
    expectWarning(
      "This ERB tag is not evaluated when `404.html` is served as a static file. Move the markup to an `.html.erb` template, or remove the ERB tags.",
      { line: 1, column: 4, endLine: 1, endColumn: 16 },
    )

    assertOffenses("<h1><%= title %></h1>", { fileName: "public/errors/404.html" })
  })

  test("handles Windows paths", () => {
    expectWarning(message("about.html"), { line: 1, column: 4, endLine: 1, endColumn: 16 })

    assertOffenses("<h1><%= title %></h1>", { fileName: "public\\pages\\about.html" })
  })

  test("warns when the file has omitted HTML closing tags", () => {
    expectWarning(message("index.html"), { line: 1, column: 8, endLine: 1, endColumn: 20 })

    assertOffenses("<ul><li><%= title %></ul>", { context: { fileName: "public/index.html" }, allowInvalidSyntax: true })
  })

  test("warns on an unclosed ERB control-flow tag", () => {
    expectWarning(message("index.html"), { line: 1, column: 0, endLine: 1, endColumn: 13 })

    assertOffenses("<% if user %><p>Hello</p>", { context: { fileName: "public/index.html" }, allowInvalidSyntax: true })
  })
})
