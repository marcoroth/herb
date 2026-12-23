import dedent from "dedent"
import { describe, test } from "vitest"
import { RenderGraph } from "@herb-tools/analysis"
import { ActionViewNoRequestInPartialsRule } from "../../src/rules/actionview-no-request-in-partials.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectError, assertOffenses } = createLinterTest(ActionViewNoRequestInPartialsRule)

const REASON = "since `request` is not the original request when the partial is rendered from a job or a broadcast."

function renderedWith(partial: string, locals: string[]) {
  return {
    fileName: partial,
    partialCallers: new RenderGraph(
      new Map([[partial, [{ caller: "app/views/posts/index.html.erb", locals, ancestors: [] }]]]),
      new Map(),
      new Set(),
      new Map(),
      new Set(),
    ),
  }
}

describe("actionview-no-request-in-partials", () => {
  test("allows locals in partials", () => {
    expectNoOffenses(dedent`
      <%= current_path %>
    `, { fileName: "_navigation.html.erb" })
  })

  test("flags reading a request attribute", () => {
    expectError(`Avoid reading \`request.path\` in partials. Pass the value in as a local instead, ${REASON}`, { line: 1, column: 6, endLine: 1, endColumn: 18 })

    assertOffenses(dedent`
      <% if request.path == "/about" %>
        <p>About</p>
      <% end %>
    `, { fileName: "_navigation.html.erb" })
  })

  test("flags a predicate and safe navigation", () => {
    expectError(`Avoid reading \`request.xhr?\` in partials. Pass the value in as a local instead, ${REASON}`, [1, 4])
    expectError(`Avoid reading \`request&.host\` in partials. Pass the value in as a local instead, ${REASON}`, [2, 4])

    assertOffenses(dedent`
      <%= request.xhr? %>
      <%= request&.host %>
    `, { fileName: "_navigation.html.erb" })
  })

  test("reports a call chain once", () => {
    expectError(`Avoid reading \`request.query_parameters\` in partials. Pass the value in as a local instead, ${REASON}`, [1, 4])

    assertOffenses(dedent`
      <%= request.query_parameters.merge(page: 2).to_query %>
    `, { fileName: "_pagination.html.erb" })
  })

  test("flags a bare request", () => {
    expectError(`Avoid reading \`request\` in partials. Pass the values the partial needs in as locals, ${REASON}`, [1, 10])
    expectError(`Avoid reading \`request\` in partials. Pass the values the partial needs in as locals, ${REASON}`, [2, 5])

    assertOffenses(dedent`
      <%= track(request) %>
      <%= !request %>
    `, { fileName: "_navigation.html.erb" })
  })

  test("points to the helper for the CSP nonce", () => {
    expectError("Avoid reading `request.content_security_policy_nonce` in partials. Use the `content_security_policy_nonce` helper instead, which returns the same nonce without reaching into `request`.", [1, 19])

    assertOffenses(dedent`
      <script nonce="<%= request.content_security_policy_nonce %>"></script>
    `, { fileName: "_analytics.html.erb" })
  })

  test("flags a strict locals default", () => {
    expectError(`Avoid defaulting \`current_path\` to \`request.path\` in partials. Make \`current_path\` a required local and pass it from the caller, ${REASON}`, [1, 27])

    assertOffenses(dedent`
      <%# locals: (current_path: request.path) %>

      <%= current_path %>
    `, { fileName: "_navigation.html.erb" })
  })

  test.each([
    [`request.fetch_header("HTTP_ACCEPT", "")`, "request.fetch_header"],
    ["request.inspect", "request.inspect"],
    ["request.dup", "request.dup"],
    ["request.as_json", "request.as_json"],
    ["self.request.host", "self.request.host"],
  ])("flags request.path next to %s", (code, expression) => {
    const reason = "since `request` is not the original request when the partial is rendered from a job or a broadcast."

    expectError(`Avoid reading \`request.path\` in partials. Pass the value in as a local instead, ${reason}`, [1, 4])
    expectError(`Avoid reading \`${expression}\` in partials. Pass the value in as a local instead, ${reason}`, [2, 4])

    assertOffenses(dedent`
      <%= request.path %>
      <%= ${code} %>
    `, { fileName: "_navigation.html.erb" })
  })

  test("does not flag a strict local named request", () => {
    expectNoOffenses(dedent`
      <%# locals: (request:) %>

      <%= request.title %>
    `, { fileName: "_pull_request.html.erb" })
  })

  test("does not flag request when a caller passes it as a local", () => {
    expectNoOffenses("<%= dom_id(request) %>", renderedWith("app/views/approvals/_summary.html.erb", ["request"]))
  })

  test("finds the callers of a partial given as an absolute path", () => {
    expectNoOffenses("<%= dom_id(request) %>", {
      ...renderedWith("app/views/posts/_card.html.erb", ["request"]),
      fileName: "/project/app/views/posts/_card.html.erb",
      projectPath: "/project",
    })
  })

  test("does not flag the implicit local of a partial named request", () => {
    expectNoOffenses("<%= dom_id(request) %>", { fileName: "app/views/requests/_request.html.erb" })
  })

  test("does not flag a request that is not the HTTP request", () => {
    expectNoOffenses(dedent`
      <div id="<%= dom_id(request) %>">
        <% if request.approved? %>
          <%= request.body %>
        <% end %>
      </div>
    `, { fileName: "_approval.html.erb" })
  })

  test("still flags the HTTP request next to a presence check", () => {
    expectError(`Avoid reading \`request.present?\` in partials. Pass the value in as a local instead, ${REASON}`, [1, 6])
    expectError(`Avoid reading \`request.path\` in partials. Pass the value in as a local instead, ${REASON}`, [2, 6])

    assertOffenses(dedent`
      <% if request.present? %>
        <%= request.path %>
      <% end %>
    `, { fileName: "_navigation.html.erb" })
  })

  test("does not flag local variables and block arguments named request", () => {
    expectNoOffenses(dedent`
      <% request = requests.first %>
      <%= request.title %>
    `, { fileName: "_requests.html.erb" })

    expectNoOffenses(dedent`
      <% requests.each do |request| %>
        <%= request.title %>
      <% end %>
    `, { fileName: "_requests.html.erb" })
  })

  test("does not flag request on another receiver or longer names", () => {
    expectNoOffenses(dedent`
      <%= approval.request.title %>
      <%= request_path(approval) %>
      <%= render "summary", request: approval %>
    `, { fileName: "_approval.html.erb" })
  })

  test("does not flag request in comments, strings and text", () => {
    expectNoOffenses(dedent`
      <%# request.path is passed in %>
      <%= "request.path" %>
      <p>request.path</p>
    `, { fileName: "_navigation.html.erb" })
  })

  test("does not flag views, layouts and unnamed templates", () => {
    expectNoOffenses("<%= request.path %>", { fileName: "app/views/pages/show.html.erb" })
    expectNoOffenses("<%= request.path %>", { fileName: "app/views/layouts/application.html.erb" })
    expectNoOffenses("<%= request.path %>")
  })
})
