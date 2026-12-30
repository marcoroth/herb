import dedent from "dedent"
import { describe, test } from "vitest"
import { ActionViewNoRequestInPartialsRule } from "../../src/rules/actionview-no-request-in-partials.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ActionViewNoRequestInPartialsRule)

describe("actionview-no-request-in-partials", () => {
  test("allows locals in partials", () => {
    assertNoOffenses(dedent`
      <%= current_path %>
    `, { fileName: "_navigation.html.erb" })
  })

  test("flags reading a request attribute", () => {
    expectOffense("Avoid reading `request.path` in partials. Pass the value in as a local instead, since `request` is not the original request when the partial is rendered from a job or a broadcast. If `request` is a local that the caller passes in, declare it as a strict local.", { line: 1, column: 6, endLine: 1, endColumn: 18 })

    assertOffenses(dedent`
      <% if request.path == "/about" %>
        <p>About</p>
      <% end %>
    `, { fileName: "_navigation.html.erb" })
  })

  test("flags a predicate and safe navigation", () => {
    expectOffense("Avoid reading `request.xhr?` in partials. Pass the value in as a local instead, since `request` is not the original request when the partial is rendered from a job or a broadcast. If `request` is a local that the caller passes in, declare it as a strict local.", [1, 4])
    expectOffense("Avoid reading `request&.host` in partials. Pass the value in as a local instead, since `request` is not the original request when the partial is rendered from a job or a broadcast. If `request` is a local that the caller passes in, declare it as a strict local.", [2, 4])

    assertOffenses(dedent`
      <%= request.xhr? %>
      <%= request&.host %>
    `, { fileName: "_navigation.html.erb" })
  })

  test("reports a call chain once", () => {
    expectOffense("Avoid reading `request.query_parameters` in partials. Pass the value in as a local instead, since `request` is not the original request when the partial is rendered from a job or a broadcast. If `request` is a local that the caller passes in, declare it as a strict local.", [1, 4])

    assertOffenses(dedent`
      <%= request.query_parameters.merge(page: 2).to_query %>
    `, { fileName: "_pagination.html.erb" })
  })

  test("flags a bare request", () => {
    expectOffense("Avoid reading `request` in partials. Pass the values the partial needs in as locals, since `request` is not the original request when the partial is rendered from a job or a broadcast. If `request` is a local that the caller passes in, declare it as a strict local.", [1, 10])
    expectOffense("Avoid reading `request` in partials. Pass the values the partial needs in as locals, since `request` is not the original request when the partial is rendered from a job or a broadcast. If `request` is a local that the caller passes in, declare it as a strict local.", [2, 5])

    assertOffenses(dedent`
      <%= track(request) %>
      <%= !request %>
    `, { fileName: "_navigation.html.erb" })
  })

  test("includes empty parentheses", () => {
    expectOffense("Avoid reading `request()` in partials. Pass the values the partial needs in as locals, since `request` is not the original request when the partial is rendered from a job or a broadcast.", { line: 1, column: 10, endLine: 1, endColumn: 19 })

    assertOffenses("<%= track(request()) %>", { fileName: "_navigation.html.erb" })
  })

  test("flags the shorthand hash syntax", () => {
    expectOffense("Avoid reading `request` in partials. Pass the values the partial needs in as locals, since `request` is not the original request when the partial is rendered from a job or a broadcast. If `request` is a local that the caller passes in, declare it as a strict local.", { line: 1, column: 20, endLine: 1, endColumn: 27 })

    assertOffenses('<%= render("items", request:) %>', { fileName: "_menu.html.erb" })
  })

  test("points to the helper for the CSP nonce", () => {
    expectOffense("Avoid reading `request.content_security_policy_nonce` in partials. Use the `content_security_policy_nonce` helper instead, which returns the same nonce without reaching into `request`.", [1, 19])

    assertOffenses(dedent`
      <script nonce="<%= request.content_security_policy_nonce %>"></script>
    `, { fileName: "_analytics.html.erb" })
  })

  test("flags a strict locals default", () => {
    expectOffense("Avoid defaulting `current_path` to `request.path` in partials. Make `current_path` a required local and pass it from the caller, since `request` is not the original request when the partial is rendered from a job or a broadcast.", [1, 27])

    assertOffenses(dedent`
      <%# locals: (current_path: request.path) %>

      <%= current_path %>
    `, { fileName: "_navigation.html.erb" })
  })

  test("does not suggest a strict local for self.request", () => {
    expectOffense("Avoid reading `self.request.host` in partials. Pass the value in as a local instead, since `request` is not the original request when the partial is rendered from a job or a broadcast.", [1, 4])

    assertOffenses("<%= self.request.host %>", { fileName: "_navigation.html.erb" })
  })

  test("does not flag a strict local named request", () => {
    assertNoOffenses(dedent`
      <%# locals: (request:) %>

      <%= request.title %>
    `, { fileName: "_pull_request.html.erb" })
  })

  test("does not flag request when it collects the remaining locals", () => {
    assertNoOffenses(dedent`
      <%# locals: (title:, **request) %>

      <%= title %> <%= request.keys %>
    `, { fileName: "_card.html.erb" })
  })

  test("flags self.request when request collects the remaining locals", () => {
    expectOffense("Avoid reading `self.request.host` in partials. Pass the value in as a local instead, since `request` is not the original request when the partial is rendered from a job or a broadcast.", [3, 4])

    assertOffenses(dedent`
      <%# locals: (**request) %>

      <%= self.request.host %>
    `, { fileName: "_card.html.erb" })
  })

  test("flags a partial named request when its strict locals leave request out", () => {
    expectOffense("Avoid reading `request.host` in partials. Pass the value in as a local instead, since `request` is not the original request when the partial is rendered from a job or a broadcast.", [3, 4])

    assertOffenses(dedent`
      <%# locals: () %>

      <%= request.host %>
    `, { fileName: "app/views/requests/_request.html.erb" })
  })

  test("does not flag the implicit local of a partial named request", () => {
    assertNoOffenses("<%= dom_id(request) %>", { fileName: "app/views/requests/_request.html.erb" })
  })

  test("flags a request that is not declared as a local", () => {
    expectOffense("Avoid reading `request.approved?` in partials. Pass the value in as a local instead, since `request` is not the original request when the partial is rendered from a job or a broadcast. If `request` is a local that the caller passes in, declare it as a strict local.", [1, 6])
    expectOffense("Avoid reading `request.title` in partials. Pass the value in as a local instead, since `request` is not the original request when the partial is rendered from a job or a broadcast. If `request` is a local that the caller passes in, declare it as a strict local.", [2, 6])

    assertOffenses(dedent`
      <% if request.approved? %>
        <%= request.title %>
      <% end %>
    `, { fileName: "_approval.html.erb" })
  })

  test("still flags the HTTP request next to a presence check", () => {
    expectOffense("Avoid reading `request.present?` in partials. Pass the value in as a local instead, since `request` is not the original request when the partial is rendered from a job or a broadcast. If `request` is a local that the caller passes in, declare it as a strict local.", [1, 6])
    expectOffense("Avoid reading `request.path` in partials. Pass the value in as a local instead, since `request` is not the original request when the partial is rendered from a job or a broadcast. If `request` is a local that the caller passes in, declare it as a strict local.", [2, 6])

    assertOffenses(dedent`
      <% if request.present? %>
        <%= request.path %>
      <% end %>
    `, { fileName: "_navigation.html.erb" })
  })

  test("does not flag local variables and block arguments named request", () => {
    assertNoOffenses(dedent`
      <% request = requests.first %>
      <%= request.title %>
    `, { fileName: "_requests.html.erb" })

    assertNoOffenses(dedent`
      <% requests.each do |request| %>
        <%= request.title %>
      <% end %>
    `, { fileName: "_requests.html.erb" })
  })

  test("does not flag request on another receiver or longer names", () => {
    assertNoOffenses(dedent`
      <%= approval.request.title %>
      <%= request_path(approval) %>
      <%= render "summary", request: approval %>
    `, { fileName: "_approval.html.erb" })
  })

  test("does not flag request in comments, strings and text", () => {
    assertNoOffenses(dedent`
      <%# request.path is passed in %>
      <%= "request.path" %>
      <p>request.path</p>
    `, { fileName: "_navigation.html.erb" })
  })

  test("does not flag views, layouts and unnamed templates", () => {
    assertNoOffenses("<%= request.path %>", { fileName: "app/views/pages/show.html.erb" })
    assertNoOffenses("<%= request.path %>", { fileName: "app/views/layouts/application.html.erb" })
    assertNoOffenses("<%= request.path %>")
  })
})
