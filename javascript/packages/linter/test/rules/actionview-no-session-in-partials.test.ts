import dedent from "dedent"
import { describe, test } from "vitest"
import { ActionViewNoSessionInPartialsRule } from "../../src/rules/actionview-no-session-in-partials.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectError, assertOffenses } = createLinterTest(ActionViewNoSessionInPartialsRule)

const READ_REASON = "since `session` is empty when the partial is rendered from a job or a broadcast."
const WRITE_ADVICE = "Change it in the controller instead, since rendering a partial should not change `session` for the requests that follow."
const USE_MESSAGE = `Avoid using \`session\` in partials. Pass the values the partial needs in as locals, ${READ_REASON} Make any changes to \`session\` in the controller.`
const LOCAL_ADVICE = "If `session` is a local that the caller passes in, declare it as a strict local."

describe("actionview-no-session-in-partials", () => {
  test("flags a symbol lookup and names the local", () => {
    expectError(`Avoid reading \`session[:theme]\` in partials. Pass \`theme\` in as a local instead, ${READ_REASON}`, { line: 1, column: 4, endLine: 1, endColumn: 19 })

    assertOffenses("<%= session[:theme] %>", { fileName: "_theme.html.erb" })
  })

  test("flags a string lookup followed by safe navigation", () => {
    expectError(`Avoid reading \`session["user"]\` in partials. Pass \`user\` in as a local instead, ${READ_REASON}`, [1, 4])

    assertOffenses(`<%= session["user"]&.email %>`, { fileName: "_user.html.erb" })
  })

  test("flags the whole session passed as an argument", () => {
    expectError(`${USE_MESSAGE} ${LOCAL_ADVICE}`, [1, 27])

    assertOffenses(`<% if course.grants?(user, session) %><p>Edit</p><% end %>`, { fileName: "_course.html.erb" })
  })

  test("flags the shorthand hash syntax", () => {
    expectError(`${USE_MESSAGE} ${LOCAL_ADVICE}`, { line: 1, column: 20, endLine: 1, endColumn: 27 })

    assertOffenses('<%= render("items", session:) %>', { fileName: "_menu.html.erb" })
  })

  test("flags any method called on the session", () => {
    for (const line of [1, 2, 3, 4]) {
      expectError(`${USE_MESSAGE} ${LOCAL_ADVICE}`, [line, 3])
    }

    assertOffenses(dedent`
      <% session.id %>
      <% session.delete(:seen) %>
      <% session.clear %>
      <% session[key] %>
    `, { fileName: "_debug.html.erb" })
  })

  test("flags an assignment", () => {
    expectError(`Avoid changing \`session[:seen]\` in partials. ${WRITE_ADVICE}`, { line: 1, column: 3, endLine: 1, endColumn: 17 })

    assertOffenses("<% session[:seen] = true %>", { fileName: "_banner.html.erb" })
  })

  test("flags conditional and operator assignments", () => {
    expectError(`Avoid changing \`session[:seen]\` in partials. ${WRITE_ADVICE}`, [1, 3])
    expectError(`Avoid changing \`session[:seen]\` in partials. ${WRITE_ADVICE}`, [2, 3])
    expectError(`Avoid changing \`session[:count]\` in partials. ${WRITE_ADVICE}`, [3, 3])

    assertOffenses(dedent`
      <% session[:seen] ||= true %>
      <% session[:seen] &&= false %>
      <% session[:count] += 1 %>
    `, { fileName: "_banner.html.erb" })
  })

  test("flags a multiple assignment", () => {
    expectError(`Avoid changing \`session[:a]\` in partials. ${WRITE_ADVICE}`, [1, 3])

    assertOffenses("<% session[:a], other = values %>", { fileName: "_banner.html.erb" })
  })

  test("flags a strict locals default after a supplementary character", () => {
    expectError(`Avoid defaulting \`theme\` to \`session[:theme]\` in partials. Make \`theme\` a required local and pass it from the caller, ${READ_REASON}`, [1, 33])

    assertOffenses(dedent`
      <%# locals: (title: "😀", theme: session[:theme]) %>

      <%= title %> <%= theme %>
    `, { fileName: "_theme.html.erb" })
  })

  test("flags changes to a value inside of the session as a read of that value", () => {
    expectError(`Avoid reading \`session[:settings]\` in partials. Pass \`settings\` in as a local instead, ${READ_REASON}`, [1, 3])
    expectError(`Avoid reading \`session[:cart]\` in partials. Pass \`cart\` in as a local instead, ${READ_REASON}`, [2, 3])

    assertOffenses(dedent`
      <% session[:settings][:theme] = "dark" %>
      <% session[:cart] << item %>
    `, { fileName: "_cart.html.erb" })
  })

  test("flags self.session when a local is named session", () => {
    expectError(`Avoid reading \`self.session[:theme]\` in partials. Pass \`theme\` in as a local instead, ${READ_REASON}`, [3, 4])

    assertOffenses(dedent`
      <%# locals: (session:) %>

      <%= self.session[:theme] %>
      <%= session.title %>
    `, { fileName: "_talk.html.erb" })
  })

  test("does not flag strict locals, local variables and block arguments named session", () => {
    expectNoOffenses(dedent`
      <%# locals: (session:) %>

      <%= session[:title] %>
    `, { fileName: "_talk.html.erb" })

    expectNoOffenses(dedent`
      <% session = sessions.first %>
      <%= session[:title] %>
    `, { fileName: "_talk.html.erb" })

    expectNoOffenses(dedent`
      <% sessions.each do |session| %>
        <%= session[:title] %>
      <% end %>
    `, { fileName: "_talk.html.erb" })
  })

  test("flags a session that is not declared as a local", () => {
    expectError(`${USE_MESSAGE} ${LOCAL_ADVICE}`, [1, 20])
    expectError(`${USE_MESSAGE} ${LOCAL_ADVICE}`, [2, 6])

    assertOffenses(dedent`
      <div id="<%= dom_id(session) %>">
        <%= session.starts_at %>
      </div>
    `, { fileName: "_talk.html.erb" })
  })

  test("does not flag the implicit local of a partial named session", () => {
    expectNoOffenses("<%= dom_id(session) %>", { fileName: "app/views/sessions/_session.html.erb" })
  })

  test("does not flag other receivers, longer names, comments, strings and text", () => {
    expectNoOffenses(dedent`
      <%= talk.session[:title] %>
      <%= session_path %>
      <%# session[:theme] is passed in %>
      <%= "session[:theme]" %>
      <p>session[:theme]</p>
    `, { fileName: "_talk.html.erb" })
  })

  test("does not flag views, layouts and unnamed templates", () => {
    expectNoOffenses("<%= session[:theme] %>", { fileName: "app/views/pages/show.html.erb" })
    expectNoOffenses("<%= session[:theme] %>", { fileName: "app/views/layouts/application.html.erb" })
    expectNoOffenses("<%= session[:theme] %>")
  })
})
