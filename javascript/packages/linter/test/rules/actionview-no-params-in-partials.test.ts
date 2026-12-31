import dedent from "dedent"
import { describe, test } from "vitest"
import { ActionViewNoParamsInPartialsRule } from "../../src/rules/actionview-no-params-in-partials.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ActionViewNoParamsInPartialsRule)

describe("actionview-no-params-in-partials", () => {
  test("allows locals in partials", () => {
    assertNoOffenses(dedent`
      <%= query %>
    `, { fileName: "_search.html.erb" })
  })

  test("flags a symbol lookup and names the local", () => {
    expectOffense("Avoid reading `params[:query]` in partials. Pass `query` in as a local instead, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast.", { line: 1, column: 4, endLine: 1, endColumn: 18 })

    assertOffenses(dedent`
      <%= params[:query] %>
    `, { fileName: "_search.html.erb" })
  })

  test("flags a string lookup", () => {
    expectOffense('Avoid reading `params["query"]` in partials. Pass `query` in as a local instead, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast.', [1, 4])

    assertOffenses(dedent`
      <%= params["query"] %>
    `, { fileName: "_search.html.erb" })
  })

  test("flags fetch with a default", () => {
    expectOffense('Avoid reading `params.fetch(:query, "")` in partials. Pass `query` in as a local instead, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast.', [1, 4])

    assertOffenses(dedent`
      <%= params.fetch(:query, "") %>
    `, { fileName: "_search.html.erb" })
  })

  test("flags fetch with a default that is not a string", () => {
    expectOffense("Avoid reading `params.fetch(:page, 1)` in partials. Pass `page` in as a local instead, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast.", { line: 1, column: 4, endLine: 1, endColumn: 26 })
    expectOffense("Avoid reading `params.fetch(:email, user.email)` in partials. Pass `email` in as a local instead, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast.", [2, 4])
    expectOffense("Avoid reading `params.fetch(:page) { 1 }` in partials. Pass `page` in as a local instead, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast.", [3, 4])

    assertOffenses(dedent`
      <%= params.fetch(:page, 1) %>
      <%= params.fetch(:email, user.email) %>
      <%= params.fetch(:page) { 1 } %>
    `, { fileName: "_pagination.html.erb" })
  })

  test("gives generic advice for fetch with a dynamic key", () => {
    expectOffense("Avoid reading `params` in partials. Pass the values the partial needs in as locals, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast. If `params` is a local that the caller passes in, declare it as a strict local.", [1, 4])

    assertOffenses(dedent`
      <%= params.fetch(name, "query") %>
    `, { fileName: "_search.html.erb" })
  })

  test("flags params called on self", () => {
    expectOffense("Avoid reading `self.params[:query]` in partials. Pass `query` in as a local instead, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast.", { line: 1, column: 4, endLine: 1, endColumn: 23 })
    expectOffense("Avoid reading `self.params` in partials. Pass the values the partial needs in as locals, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast.", [2, 4])

    assertOffenses(dedent`
      <%= self.params[:query] %>
      <%= self.params %>
    `, { fileName: "_search.html.erb" })
  })

  test("names the innermost key for dig", () => {
    expectOffense("Avoid reading `params.dig(:filter, :status)` in partials. Pass `status` in as a local instead, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast.", [1, 4])

    assertOffenses(dedent`
      <%= params.dig(:filter, :status) %>
    `, { fileName: "_filter.html.erb" })
  })

  test("reports a nested lookup once", () => {
    expectOffense("Avoid reading `params[:filter]` in partials. Pass `filter` in as a local instead, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast.", [1, 4])

    assertOffenses(dedent`
      <%= params[:filter][:status] %>
    `, { fileName: "_filter.html.erb" })
  })

  test("gives generic advice when the key is a Ruby keyword", () => {
    expectOffense("Avoid reading `params[:class]` in partials. Pass the values the partial needs in as locals, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast.", [1, 4])

    assertOffenses(dedent`
      <%= params[:class] %>
    `, { fileName: "_filter.html.erb" })
  })

  test("gives generic advice for a dynamic key", () => {
    expectOffense("Avoid reading `params` in partials. Pass the values the partial needs in as locals, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast. If `params` is a local that the caller passes in, declare it as a strict local.", [1, 4])

    assertOffenses(dedent`
      <%= params[name] %>
    `, { fileName: "_filter.html.erb" })
  })

  test("flags params passed as an argument", () => {
    expectOffense("Avoid reading `params` in partials. Pass the values the partial needs in as locals, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast. If `params` is a local that the caller passes in, declare it as a strict local.", [1, 28])

    assertOffenses(dedent`
      <%= link_to "Next", url_for(params.permit(:page)) %>
    `, { fileName: "_pagination.html.erb" })
  })

  test("flags the shorthand hash syntax", () => {
    expectOffense("Avoid reading `params` in partials. Pass the values the partial needs in as locals, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast. If `params` is a local that the caller passes in, declare it as a strict local.", { line: 1, column: 20, endLine: 1, endColumn: 26 })

    assertOffenses('<%= render("items", params:) %>', { fileName: "_menu.html.erb" })
  })

  test("flags params in control flow and attribute values", () => {
    expectOffense("Avoid reading `params[:tab]` in partials. Pass `tab` in as a local instead, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast.", [1, 6])
    expectOffense("Avoid reading `params[:id]` in partials. Pass `id` in as a local instead, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast.", [2, 20])

    assertOffenses(dedent`
      <% if params[:tab] == "all" %>
        <div data-id="<%= params[:id] %>"></div>
      <% end %>
    `, { fileName: "_tabs.html.erb" })
  })

  test("flags params inside a block", () => {
    expectOffense("Avoid reading `params[:tab]` in partials. Pass `tab` in as a local instead, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast.", [2, 15])

    assertOffenses(dedent`
      <% tabs.each do |tab| %>
        <% if tab == params[:tab] %>
          <p>Active</p>
        <% end %>
      <% end %>
    `, { fileName: "_tabs.html.erb" })
  })

  test("flags a write into params", () => {
    expectOffense("Avoid reading `params` in partials. Pass the values the partial needs in as locals, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast. If `params` is a local that the caller passes in, declare it as a strict local.", [1, 3])

    assertOffenses(dedent`
      <% params[:page] ||= 1 %>
    `, { fileName: "_pagination.html.erb" })
  })

  test("flags a strict locals default", () => {
    expectOffense("Avoid defaulting `query` to `params[:q]` in partials. Make `query` a required local and pass it from the caller, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast.", [1, 20])

    assertOffenses(dedent`
      <%# locals: (query: params[:q]) %>

      <%= query %>
    `, { fileName: "_search.html.erb" })
  })

  test("locates a strict locals default after a supplementary character", () => {
    expectOffense("Avoid defaulting `query` to `params[:q]` in partials. Make `query` a required local and pass it from the caller, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast.", [1, 33])

    assertOffenses(dedent`
      <%# locals: (title: "😀", query: params[:q]) %>

      <%= title %> <%= query %>
    `, { fileName: "_search.html.erb" })
  })

  test("does not flag a strict local named params", () => {
    assertNoOffenses(dedent`
      <%# locals: (params:) %>

      <%= params[:query] %>
    `, { fileName: "_search.html.erb" })
  })

  test("does not suggest a strict local when the declaration rules it out", () => {
    expectOffense("Avoid reading `params` in partials. Pass the values the partial needs in as locals, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast.", [3, 4])

    assertOffenses(dedent`
      <%# locals: (query:) %>

      <%= params.permit(query) %>
    `, { fileName: "_search.html.erb" })
  })

  test("suggests a strict local when the declaration accepts any local", () => {
    expectOffense("Avoid reading `params` in partials. Pass the values the partial needs in as locals, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast. If `params` is a local that the caller passes in, declare it as a strict local.", [3, 4])

    assertOffenses(dedent`
      <%# locals: (query:, **) %>

      <%= params.permit(query) %>
    `, { fileName: "_search.html.erb" })
  })

  test("does not flag the implicit local of a partial named params", () => {
    assertNoOffenses("<%= params[:query] %>", { fileName: "app/views/searches/_params.html.erb" })
  })

  test("flags explicit calls when a local is named params", () => {
    expectOffense("Avoid defaulting `params` to `params()` in partials. Make `params` a required local and pass it from the caller, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast.", [1, 21])
    expectOffense("Avoid reading `params()[:query]` in partials. Pass `query` in as a local instead, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast.", [3, 4])
    expectOffense("Avoid reading `self.params[:page]` in partials. Pass `page` in as a local instead, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast.", [4, 4])

    assertOffenses(dedent`
      <%# locals: (params: params()) %>

      <%= params()[:query] %>
      <%= self.params[:page] %>
      <%= params[:sort] %>
    `, { fileName: "_search.html.erb" })
  })

  test("flags a default that reads params before the local is set", () => {
    expectOffense("Avoid defaulting `query` to `params[:q]` in partials. Make `query` a required local and pass it from the caller, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast.", [1, 20])

    assertOffenses(dedent`
      <%# locals: (query: params[:q], params: {}) %>

      <%= query %> <%= params[:sort] %>
    `, { fileName: "_search.html.erb" })
  })

  test("does not flag a default that reads an earlier local named params", () => {
    assertNoOffenses(dedent`
      <%# locals: (params:, query: params[:q]) %>

      <%= query %>
    `, { fileName: "_search.html.erb" })
  })

  test("does not flag a local that an earlier default assigns", () => {
    assertNoOffenses(dedent`
      <%# locals: (seed: (params = { query: "local" }), query: params[:query]) %>

      <%= seed %> <%= query %>
    `, { fileName: "_search.html.erb" })
  })

  test("flags a later default after a supplementary character", () => {
    expectOffense("Avoid defaulting `query` to `params[:q]` in partials. Make `query` a required local and pass it from the caller, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast.", { line: 1, column: 33, endLine: 1, endColumn: 43 })

    assertOffenses(dedent`
      <%# locals: (title: "😀", query: params[:q], **options) %>

      <%= title %> <%= query %>
    `, { fileName: "_search.html.erb" })
  })

  test("names locals with non-ASCII letters and skips numbered parameters", () => {
    expectOffense("Avoid reading `params[:café]` in partials. Pass `café` in as a local instead, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast.", [1, 4])
    expectOffense("Avoid reading `params[:_x]` in partials. Pass `_x` in as a local instead, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast.", [2, 4])
    expectOffense("Avoid reading `params[:_1]` in partials. Pass the values the partial needs in as locals, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast.", [3, 4])
    expectOffense("Avoid reading `params[:Query]` in partials. Pass the values the partial needs in as locals, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast.", [4, 4])

    assertOffenses(dedent`
      <%= params[:café] %>
      <%= params[:_x] %>
      <%= params[:_1] %>
      <%= params[:Query] %>
    `, { fileName: "_search.html.erb" })
  })

  test("does not suggest a local that shadows the controller helper", () => {
    expectOffense("Avoid reading `params[:controller]` in partials. Pass the values the partial needs in as locals, since `params` does not hold the values of the original request when the partial is rendered from a job or a broadcast.", [1, 4])

    assertOffenses("<%= params[:controller] %>", { fileName: "_navigation.html.erb" })
  })

  test("does not flag local variables and block arguments named params", () => {
    assertNoOffenses(dedent`
      <% params = { query: "herb" } %>
      <%= params[:query] %>
    `, { fileName: "_search.html.erb" })

    assertNoOffenses(dedent`
      <% requests.each do |params| %>
        <%= params[:query] %>
      <% end %>
    `, { fileName: "_search.html.erb" })
  })

  test("does not flag params on another receiver or longer names", () => {
    assertNoOffenses(dedent`
      <%= form.params[:query] %>
      <%= search_params[:query] %>
      <%= link_to "Search", search_path, params: { query: query } %>
    `, { fileName: "_search.html.erb" })
  })

  test("does not flag params in comments, strings and text", () => {
    assertNoOffenses(dedent`
      <%# params[:query] is passed in %>
      <%= "params[:query]" %>
      <p>params[:query]</p>
    `, { fileName: "_search.html.erb" })
  })

  test("does not flag mailer partials", () => {
    assertNoOffenses(dedent`
      <%= params[:user].name %>
    `, { fileName: "app/views/user_mailer/_greeting.html.erb" })
  })

  test("does not flag views, layouts and unnamed templates", () => {
    assertNoOffenses("<%= params[:query] %>", { fileName: "app/views/searches/show.html.erb" })
    assertNoOffenses("<%= params[:query] %>", { fileName: "app/views/layouts/application.html.erb" })
    assertNoOffenses("<%= params[:query] %>")
  })
})
