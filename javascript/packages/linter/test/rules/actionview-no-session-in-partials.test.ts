import dedent from "dedent"
import { describe, test } from "vitest"
import { ActionViewNoSessionInPartialsRule } from "../../src/rules/actionview-no-session-in-partials.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ActionViewNoSessionInPartialsRule)

describe("actionview-no-session-in-partials", () => {
  test("flags a symbol lookup and names the local", () => {
    expectOffense("Avoid reading `session[:theme]` in partials. Pass `theme` in as a local instead, since `session` is empty when the partial is rendered from a job or a broadcast.", { line: 1, column: 4, endLine: 1, endColumn: 19 })

    assertOffenses("<%= session[:theme] %>", { fileName: "_theme.html.erb" })
  })

  test("flags a string lookup followed by safe navigation", () => {
    expectOffense('Avoid reading `session["user"]` in partials. Pass `user` in as a local instead, since `session` is empty when the partial is rendered from a job or a broadcast.', [1, 4])

    assertOffenses(`<%= session["user"]&.email %>`, { fileName: "_user.html.erb" })
  })

  test("flags the whole session passed as an argument", () => {
    expectOffense("Avoid using `session` in partials. Pass the values the partial needs in as locals, since `session` is empty when the partial is rendered from a job or a broadcast. Make any changes to `session` in the controller. If `session` is a local that the caller passes in, declare it as a strict local.", [1, 27])

    assertOffenses(`<% if course.grants?(user, session) %><p>Edit</p><% end %>`, { fileName: "_course.html.erb" })
  })

  test("flags the shorthand hash syntax", () => {
    expectOffense("Avoid using `session` in partials. Pass the values the partial needs in as locals, since `session` is empty when the partial is rendered from a job or a broadcast. Make any changes to `session` in the controller. If `session` is a local that the caller passes in, declare it as a strict local.", { line: 1, column: 20, endLine: 1, endColumn: 27 })

    assertOffenses('<%= render("items", session:) %>', { fileName: "_menu.html.erb" })
  })

  test("flags any method called on the session", () => {
    for (const line of [1, 2, 3, 4]) {
      expectOffense("Avoid using `session` in partials. Pass the values the partial needs in as locals, since `session` is empty when the partial is rendered from a job or a broadcast. Make any changes to `session` in the controller. If `session` is a local that the caller passes in, declare it as a strict local.", [line, 3])
    }

    assertOffenses(dedent`
      <% session.id %>
      <% session.delete(:seen) %>
      <% session.clear %>
      <% session[key] %>
    `, { fileName: "_debug.html.erb" })
  })

  test("flags an assignment", () => {
    expectOffense("Avoid changing `session[:seen]` in partials. Change it in the controller instead, since rendering a partial should not change `session` for the requests that follow.", { line: 1, column: 3, endLine: 1, endColumn: 17 })

    assertOffenses("<% session[:seen] = true %>", { fileName: "_banner.html.erb" })
  })

  test("flags conditional and operator assignments", () => {
    expectOffense("Avoid changing `session[:seen]` in partials. Change it in the controller instead, since rendering a partial should not change `session` for the requests that follow.", [1, 3])
    expectOffense("Avoid changing `session[:seen]` in partials. Change it in the controller instead, since rendering a partial should not change `session` for the requests that follow.", [2, 3])
    expectOffense("Avoid changing `session[:count]` in partials. Change it in the controller instead, since rendering a partial should not change `session` for the requests that follow.", [3, 3])

    assertOffenses(dedent`
      <% session[:seen] ||= true %>
      <% session[:seen] &&= false %>
      <% session[:count] += 1 %>
    `, { fileName: "_banner.html.erb" })
  })

  test("flags a multiple assignment", () => {
    expectOffense("Avoid changing `session[:a]` in partials. Change it in the controller instead, since rendering a partial should not change `session` for the requests that follow.", [1, 3])

    assertOffenses("<% session[:a], other = values %>", { fileName: "_banner.html.erb" })
  })

  test("flags a strict locals default after a supplementary character", () => {
    expectOffense("Avoid defaulting `theme` to `session[:theme]` in partials. Make `theme` a required local and pass it from the caller, since `session` is empty when the partial is rendered from a job or a broadcast.", [1, 33])

    assertOffenses(dedent`
      <%# locals: (title: "😀", theme: session[:theme]) %>

      <%= title %> <%= theme %>
    `, { fileName: "_theme.html.erb" })
  })

  test("flags changes to a value inside of the session as a read of that value", () => {
    expectOffense("Avoid reading `session[:settings]` in partials. Pass `settings` in as a local instead, since `session` is empty when the partial is rendered from a job or a broadcast.", [1, 3])
    expectOffense("Avoid reading `session[:cart]` in partials. Pass `cart` in as a local instead, since `session` is empty when the partial is rendered from a job or a broadcast.", [2, 3])

    assertOffenses(dedent`
      <% session[:settings][:theme] = "dark" %>
      <% session[:cart] << item %>
    `, { fileName: "_cart.html.erb" })
  })

  test("flags self.session when a local is named session", () => {
    expectOffense("Avoid reading `self.session[:theme]` in partials. Pass `theme` in as a local instead, since `session` is empty when the partial is rendered from a job or a broadcast.", [3, 4])

    assertOffenses(dedent`
      <%# locals: (session:) %>

      <%= self.session[:theme] %>
      <%= session.title %>
    `, { fileName: "_talk.html.erb" })
  })

  test("does not flag strict locals, local variables and block arguments named session", () => {
    assertNoOffenses(dedent`
      <%# locals: (session:) %>

      <%= session[:title] %>
    `, { fileName: "_talk.html.erb" })

    assertNoOffenses(dedent`
      <% session = sessions.first %>
      <%= session[:title] %>
    `, { fileName: "_talk.html.erb" })

    assertNoOffenses(dedent`
      <% sessions.each do |session| %>
        <%= session[:title] %>
      <% end %>
    `, { fileName: "_talk.html.erb" })
  })

  test("flags a session that is not declared as a local", () => {
    expectOffense("Avoid using `session` in partials. Pass the values the partial needs in as locals, since `session` is empty when the partial is rendered from a job or a broadcast. Make any changes to `session` in the controller. If `session` is a local that the caller passes in, declare it as a strict local.", [1, 20])
    expectOffense("Avoid using `session` in partials. Pass the values the partial needs in as locals, since `session` is empty when the partial is rendered from a job or a broadcast. Make any changes to `session` in the controller. If `session` is a local that the caller passes in, declare it as a strict local.", [2, 6])

    assertOffenses(dedent`
      <div id="<%= dom_id(session) %>">
        <%= session.starts_at %>
      </div>
    `, { fileName: "_talk.html.erb" })
  })

  test("does not flag the implicit local of a partial named session", () => {
    assertNoOffenses("<%= dom_id(session) %>", { fileName: "app/views/sessions/_session.html.erb" })
  })

  test("does not flag other receivers, longer names, comments, strings and text", () => {
    assertNoOffenses(dedent`
      <%= talk.session[:title] %>
      <%= session_path %>
      <%# session[:theme] is passed in %>
      <%= "session[:theme]" %>
      <p>session[:theme]</p>
    `, { fileName: "_talk.html.erb" })
  })

  test("does not flag views, layouts and unnamed templates", () => {
    assertNoOffenses("<%= session[:theme] %>", { fileName: "app/views/pages/show.html.erb" })
    assertNoOffenses("<%= session[:theme] %>", { fileName: "app/views/layouts/application.html.erb" })
    assertNoOffenses("<%= session[:theme] %>")
  })
})
