import dedent from "dedent"
import { describe, test } from "vitest"
import { RenderGraph } from "@herb-tools/analysis"
import { ActionViewNoParamsInPartialsRule } from "../../src/rules/actionview-no-params-in-partials.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectError, assertOffenses } = createLinterTest(ActionViewNoParamsInPartialsRule)

const REASON = "since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast."

function renderedWith(partial: string, locals: string[], objectLocal?: string) {
  return {
    fileName: partial,
    partialCallers: new RenderGraph(
      new Map([[partial, [{ caller: "app/views/posts/index.html.erb", locals, objectLocal, ancestors: [], via: "render" }]]]),
      new Map(),
      new Set(),
      new Map(),
      new Set(),
    ),
  }
}

describe("actionview-no-params-in-partials", () => {
  test("allows locals in partials", () => {
    expectNoOffenses(dedent`
      <%= query %>
    `, { fileName: "_search.html.erb" })
  })

  test("flags a symbol lookup and names the local", () => {
    expectError(`Avoid reading \`params[:query]\` in partials. Pass \`query\` in as a local instead, ${REASON}`, { line: 1, column: 4, endLine: 1, endColumn: 18 })

    assertOffenses(dedent`
      <%= params[:query] %>
    `, { fileName: "_search.html.erb" })
  })

  test("flags a string lookup", () => {
    expectError(`Avoid reading \`params["query"]\` in partials. Pass \`query\` in as a local instead, ${REASON}`, [1, 4])

    assertOffenses(dedent`
      <%= params["query"] %>
    `, { fileName: "_search.html.erb" })
  })

  test("flags fetch with a default", () => {
    expectError(`Avoid reading \`params.fetch(:query, "")\` in partials. Pass \`query\` in as a local instead, ${REASON}`, [1, 4])

    assertOffenses(dedent`
      <%= params.fetch(:query, "") %>
    `, { fileName: "_search.html.erb" })
  })

  test("flags fetch with a default that is not a string", () => {
    expectError(`Avoid reading \`params.fetch(:page, 1)\` in partials. Pass \`page\` in as a local instead, ${REASON}`, { line: 1, column: 4, endLine: 1, endColumn: 26 })
    expectError(`Avoid reading \`params.fetch(:email, user.email)\` in partials. Pass \`email\` in as a local instead, ${REASON}`, [2, 4])
    expectError(`Avoid reading \`params.fetch(:page) { 1 }\` in partials. Pass \`page\` in as a local instead, ${REASON}`, [3, 4])

    assertOffenses(dedent`
      <%= params.fetch(:page, 1) %>
      <%= params.fetch(:email, user.email) %>
      <%= params.fetch(:page) { 1 } %>
    `, { fileName: "_pagination.html.erb" })
  })

  test("gives generic advice for fetch with a dynamic key", () => {
    expectError(`Avoid reading \`params\` in partials. Pass the values the partial needs in as locals, ${REASON}`, [1, 4])

    assertOffenses(dedent`
      <%= params.fetch(name, "query") %>
    `, { fileName: "_search.html.erb" })
  })

  test("flags params called on self", () => {
    expectError(`Avoid reading \`self.params[:query]\` in partials. Pass \`query\` in as a local instead, ${REASON}`, { line: 1, column: 4, endLine: 1, endColumn: 23 })
    expectError(`Avoid reading \`self.params\` in partials. Pass the values the partial needs in as locals, ${REASON}`, [2, 4])

    assertOffenses(dedent`
      <%= self.params[:query] %>
      <%= self.params %>
    `, { fileName: "_search.html.erb" })
  })

  test("names the innermost key for dig", () => {
    expectError(`Avoid reading \`params.dig(:filter, :status)\` in partials. Pass \`status\` in as a local instead, ${REASON}`, [1, 4])

    assertOffenses(dedent`
      <%= params.dig(:filter, :status) %>
    `, { fileName: "_filter.html.erb" })
  })

  test("reports a nested lookup once", () => {
    expectError(`Avoid reading \`params[:filter]\` in partials. Pass \`filter\` in as a local instead, ${REASON}`, [1, 4])

    assertOffenses(dedent`
      <%= params[:filter][:status] %>
    `, { fileName: "_filter.html.erb" })
  })

  test("gives generic advice when the key is a Ruby keyword", () => {
    expectError(`Avoid reading \`params[:class]\` in partials. Pass the values the partial needs in as locals, ${REASON}`, [1, 4])

    assertOffenses(dedent`
      <%= params[:class] %>
    `, { fileName: "_filter.html.erb" })
  })

  test("gives generic advice for a dynamic key", () => {
    expectError(`Avoid reading \`params\` in partials. Pass the values the partial needs in as locals, ${REASON}`, [1, 4])

    assertOffenses(dedent`
      <%= params[name] %>
    `, { fileName: "_filter.html.erb" })
  })

  test("flags params passed as an argument", () => {
    expectError(`Avoid reading \`params\` in partials. Pass the values the partial needs in as locals, ${REASON}`, [1, 28])

    assertOffenses(dedent`
      <%= link_to "Next", url_for(params.permit(:page)) %>
    `, { fileName: "_pagination.html.erb" })
  })

  test("flags params in control flow and attribute values", () => {
    expectError(`Avoid reading \`params[:tab]\` in partials. Pass \`tab\` in as a local instead, ${REASON}`, [1, 6])
    expectError(`Avoid reading \`params[:id]\` in partials. Pass \`id\` in as a local instead, ${REASON}`, [2, 20])

    assertOffenses(dedent`
      <% if params[:tab] == "all" %>
        <div data-id="<%= params[:id] %>"></div>
      <% end %>
    `, { fileName: "_tabs.html.erb" })
  })

  test("flags params inside a block", () => {
    expectError(`Avoid reading \`params[:tab]\` in partials. Pass \`tab\` in as a local instead, ${REASON}`, [2, 15])

    assertOffenses(dedent`
      <% tabs.each do |tab| %>
        <% if tab == params[:tab] %>
          <p>Active</p>
        <% end %>
      <% end %>
    `, { fileName: "_tabs.html.erb" })
  })

  test("flags a write into params", () => {
    expectError(`Avoid reading \`params\` in partials. Pass the values the partial needs in as locals, ${REASON}`, [1, 3])

    assertOffenses(dedent`
      <% params[:page] ||= 1 %>
    `, { fileName: "_pagination.html.erb" })
  })

  test("flags a strict locals default", () => {
    expectError(`Avoid defaulting \`query\` to \`params[:q]\` in partials. Make \`query\` a required local and pass it from the caller, ${REASON}`, [1, 20])

    assertOffenses(dedent`
      <%# locals: (query: params[:q]) %>

      <%= query %>
    `, { fileName: "_search.html.erb" })
  })

  test("locates a strict locals default after a supplementary character", () => {
    expectError(`Avoid defaulting \`query\` to \`params[:q]\` in partials. Make \`query\` a required local and pass it from the caller, ${REASON}`, [1, 33])

    assertOffenses(dedent`
      <%# locals: (title: "😀", query: params[:q]) %>

      <%= title %> <%= query %>
    `, { fileName: "_search.html.erb" })
  })

  test("does not flag a strict local named params", () => {
    expectNoOffenses(dedent`
      <%# locals: (params:) %>

      <%= params[:query] %>
    `, { fileName: "_search.html.erb" })
  })

  test("does not flag params when a caller passes it as a local", () => {
    expectNoOffenses("<%= params[:query] %>", renderedWith("app/views/posts/_search.html.erb", ["params"]))
  })

  test("flags params when the callers pass other locals", () => {
    expectError(`Avoid reading \`params[:query]\` in partials. Pass \`query\` in as a local instead, ${REASON}`, [1, 4])

    assertOffenses("<%= params[:query] %>", renderedWith("app/views/posts/_search.html.erb", ["post"]))
  })

  test("finds the callers of a partial given as an absolute path", () => {
    expectNoOffenses("<%= params[:query] %>", {
      ...renderedWith("app/views/posts/_card.html.erb", ["params"]),
      fileName: "/project/app/views/posts/_card.html.erb",
      projectPath: "/project",
    })
  })

  test("does not flag the implicit local of a partial named params", () => {
    expectNoOffenses("<%= params[:query] %>", { fileName: "app/views/searches/_params.html.erb" })
  })

  test("flags a partial named params when every caller renders it without an object", () => {
    expectError(`Avoid reading \`params[:query]\` in partials. Pass \`query\` in as a local instead, ${REASON}`, [1, 4])

    assertOffenses("<%= params[:query] %>", renderedWith("app/views/searches/_params.html.erb", []))
  })

  test("does not flag params when a caller passes it as an object", () => {
    expectNoOffenses("<%= params[:query] %>", renderedWith("app/views/searches/_params.html.erb", [], "params"))
    expectNoOffenses("<%= params[:query] %>", renderedWith("app/views/searches/_search.html.erb", [], "params"))
  })

  test("flags explicit calls when a local is named params", () => {
    expectError(`Avoid defaulting \`params\` to \`params()\` in partials. Make \`params\` a required local and pass it from the caller, ${REASON}`, [1, 21])
    expectError(`Avoid reading \`params()[:query]\` in partials. Pass \`query\` in as a local instead, ${REASON}`, [3, 4])
    expectError(`Avoid reading \`self.params[:page]\` in partials. Pass \`page\` in as a local instead, ${REASON}`, [4, 4])

    assertOffenses(dedent`
      <%# locals: (params: params()) %>

      <%= params()[:query] %>
      <%= self.params[:page] %>
      <%= params[:sort] %>
    `, { fileName: "_search.html.erb" })
  })

  test("flags a default that reads params before the local is set", () => {
    expectError(`Avoid defaulting \`query\` to \`params[:q]\` in partials. Make \`query\` a required local and pass it from the caller, ${REASON}`, [1, 20])

    assertOffenses(dedent`
      <%# locals: (query: params[:q], params: {}) %>

      <%= query %> <%= params[:sort] %>
    `, { fileName: "_search.html.erb" })
  })

  test("does not flag a default that reads an earlier local named params", () => {
    expectNoOffenses(dedent`
      <%# locals: (params:, query: params[:q]) %>

      <%= query %>
    `, { fileName: "_search.html.erb" })
  })

  test("does not flag a local that an earlier default assigns", () => {
    expectNoOffenses(dedent`
      <%# locals: (seed: (params = { query: "local" }), query: params[:query]) %>

      <%= seed %> <%= query %>
    `, { fileName: "_search.html.erb" })
  })

  test("flags a later default after a supplementary character", () => {
    expectError(`Avoid defaulting \`query\` to \`params[:q]\` in partials. Make \`query\` a required local and pass it from the caller, ${REASON}`, { line: 1, column: 33, endLine: 1, endColumn: 43 })

    assertOffenses(dedent`
      <%# locals: (title: "😀", query: params[:q], **options) %>

      <%= title %> <%= query %>
    `, { fileName: "_search.html.erb" })
  })

  test("names locals with non-ASCII letters and skips numbered parameters", () => {
    expectError(`Avoid reading \`params[:café]\` in partials. Pass \`café\` in as a local instead, ${REASON}`, [1, 4])
    expectError(`Avoid reading \`params[:_x]\` in partials. Pass \`_x\` in as a local instead, ${REASON}`, [2, 4])
    expectError(`Avoid reading \`params[:_1]\` in partials. Pass the values the partial needs in as locals, ${REASON}`, [3, 4])
    expectError(`Avoid reading \`params[:Query]\` in partials. Pass the values the partial needs in as locals, ${REASON}`, [4, 4])

    assertOffenses(dedent`
      <%= params[:café] %>
      <%= params[:_x] %>
      <%= params[:_1] %>
      <%= params[:Query] %>
    `, { fileName: "_search.html.erb" })
  })

  test("does not suggest a local that shadows the controller helper", () => {
    expectError(`Avoid reading \`params[:controller]\` in partials. Pass the values the partial needs in as locals, ${REASON}`, [1, 4])

    assertOffenses("<%= params[:controller] %>", { fileName: "_navigation.html.erb" })
  })

  test("does not flag local variables and block arguments named params", () => {
    expectNoOffenses(dedent`
      <% params = { query: "herb" } %>
      <%= params[:query] %>
    `, { fileName: "_search.html.erb" })

    expectNoOffenses(dedent`
      <% requests.each do |params| %>
        <%= params[:query] %>
      <% end %>
    `, { fileName: "_search.html.erb" })
  })

  test("does not flag params on another receiver or longer names", () => {
    expectNoOffenses(dedent`
      <%= form.params[:query] %>
      <%= search_params[:query] %>
      <%= link_to "Search", search_path, params: { query: query } %>
    `, { fileName: "_search.html.erb" })
  })

  test("does not flag params in comments, strings and text", () => {
    expectNoOffenses(dedent`
      <%# params[:query] is passed in %>
      <%= "params[:query]" %>
      <p>params[:query]</p>
    `, { fileName: "_search.html.erb" })
  })

  test("does not flag mailer partials", () => {
    expectNoOffenses(dedent`
      <%= params[:user].name %>
    `, { fileName: "app/views/user_mailer/_greeting.html.erb" })
  })

  test("does not flag views, layouts and unnamed templates", () => {
    expectNoOffenses("<%= params[:query] %>", { fileName: "app/views/searches/show.html.erb" })
    expectNoOffenses("<%= params[:query] %>", { fileName: "app/views/layouts/application.html.erb" })
    expectNoOffenses("<%= params[:query] %>")
  })
})
