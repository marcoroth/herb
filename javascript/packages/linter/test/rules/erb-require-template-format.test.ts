import dedent from "dedent"
import { describe, test } from "vitest"
import { ERBRequireTemplateFormatRule } from "../../src/rules/erb-require-template-format.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ERBRequireTemplateFormatRule)

describe("erb-require-template-format", () => {
  test("passes for an html template", () => {
    assertNoOffenses("<h1>Home</h1>", { fileName: "app/views/pages/home.html.erb" })
  })

  test("passes for an html partial", () => {
    assertNoOffenses("<h1>Card</h1>", { fileName: "app/views/cards/_card.html.erb" })
  })

  test("passes for an html herb template", () => {
    assertNoOffenses("<h1>Home</h1>", { fileName: "app/views/pages/home.html.herb" })
  })

  test("passes for a herb template without a format, since `.herb` implies HTML", () => {
    assertNoOffenses("<h1>Home</h1>", { fileName: "app/views/pages/home.herb" })
    assertNoOffenses("<h1>Card</h1>", { fileName: "app/views/cards/_card.herb" })
  })

  test("passes for other formats", () => {
    assertNoOffenses("<turbo-stream></turbo-stream>", { fileName: "app/views/pages/home.turbo_stream.erb" })
    assertNoOffenses("Hello", { fileName: "app/views/user_mailer/welcome.text.erb" })
    assertNoOffenses("<rss></rss>", { fileName: "app/views/posts/index.rss.erb" })
    assertNoOffenses("console.log(1)", { fileName: "app/views/posts/index.js.erb" })
    assertNoOffenses("# Hello", { fileName: "app/views/user_mailer/welcome.md.erb" })
    assertNoOffenses("{}", { fileName: "app/views/posts/index.jsonapi.erb" })
  })

  test("passes for templates of other file types", () => {
    assertNoOffenses("class <%= class_name %>; end", { fileName: "lib/generators/model/templates/model.rb.erb" })
    assertNoOffenses("worker_processes 2", { fileName: "config/deploy/shared/puma.rb.erb" })
    assertNoOffenses("server {}", { fileName: "config/nginx.conf.erb" })
  })

  test("passes for a template with a format and a variant", () => {
    assertNoOffenses("<h1>Home</h1>", { fileName: "app/views/pages/home.html+phone.erb" })
  })

  test("passes for a template with a locale and a format", () => {
    assertNoOffenses("<h1>Home</h1>", { fileName: "app/views/pages/home.de.html.erb" })
  })

  test("passes for files that are not ERB or Herb templates", () => {
    assertNoOffenses("<h1>Home</h1>", { fileName: "public/index.html" })
    assertNoOffenses("<h1>Home</h1>", { fileName: "app/views/pages/home.rhtml" })
  })

  test("passes for a dotfile template", () => {
    assertNoOffenses("SECRET=<%= secret %>", { fileName: ".env.erb" })
  })

  test("passes without a file name", () => {
    assertNoOffenses("<h1>Home</h1>")
  })

  test("fails for a template without a format", () => {
    expectOffense("Template `home.erb` has no format in its file name, so Herb and the framework rendering it cannot tell what it outputs. Rename it to `home.html.erb`, or name the format it renders.", { line: 1, column: 0 })

    assertOffenses("<h1>Home</h1>", { fileName: "app/views/pages/home.erb" })
  })

  test("fails for a partial without a format", () => {
    expectOffense("Template `_card.erb` has no format in its file name, so Herb and the framework rendering it cannot tell what it outputs. Rename it to `_card.html.erb`, or name the format it renders.")

    assertOffenses("<h1>Card</h1>", { fileName: "app/views/cards/_card.erb" })
  })

  test("fails for a template with a variant but no format", () => {
    expectOffense("Template `home+phone.erb` has no format in its file name, so Herb and the framework rendering it cannot tell what it outputs. Rename it to `home.html+phone.erb`, or name the format it renders.")

    assertOffenses("<h1>Home</h1>", { fileName: "app/views/pages/home+phone.erb" })
  })

  test("fails for a template outside of a Rails view directory", () => {
    expectOffense("Template `index.erb` has no format in its file name, so Herb and the framework rendering it cannot tell what it outputs. Rename it to `index.html.erb`, or name the format it renders.")

    assertOffenses("<h1>Home</h1>", { fileName: "views/index.erb" })
  })

  test("fails regardless of the configured framework", () => {
    expectOffense("Template `index.erb` has no format in its file name, so Herb and the framework rendering it cannot tell what it outputs. Rename it to `index.html.erb`, or name the format it renders.")

    assertOffenses("<h1>Home</h1>", { fileName: "views/index.erb", framework: "ruby" })
  })

  test("handles Windows paths", () => {
    expectOffense("Template `home.erb` has no format in its file name, so Herb and the framework rendering it cannot tell what it outputs. Rename it to `home.html.erb`, or name the format it renders.")

    assertOffenses("<h1>Home</h1>", { fileName: "app\\views\\pages\\home.erb" })
  })

  test("reports once for a template with several lines", () => {
    expectOffense("Template `show.erb` has no format in its file name, so Herb and the framework rendering it cannot tell what it outputs. Rename it to `show.html.erb`, or name the format it renders.", { line: 1, column: 0 })

    assertOffenses(dedent`
      <% if @user.admin? %>
        <span>Admin</span>
      <% end %>
    `, { fileName: "app/views/users/show.erb" })
  })

  test("reports for an empty template", () => {
    expectOffense("Template `empty.erb` has no format in its file name, so Herb and the framework rendering it cannot tell what it outputs. Rename it to `empty.html.erb`, or name the format it renders.")

    assertOffenses("", { fileName: "app/views/pages/empty.erb" })
  })

  test("does not report while the template does not parse", () => {
    assertNoOffenses("<div>", { fileName: "app/views/pages/broken.erb", allowInvalidSyntax: true })
  })
})
