import dedent from "dedent"
import { describe, test } from "vitest"
import { RenderGraph } from "@herb-tools/analysis"
import { ActionViewNoCookiesInPartialsRule } from "../../src/rules/actionview-no-cookies-in-partials.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectError, assertOffenses } = createLinterTest(ActionViewNoCookiesInPartialsRule)

const READ_REASON = "since `cookies` is empty when the partial is rendered from a job or a broadcast."
const WRITE_ADVICE = "Change it in the controller instead, since rendering a partial should not change `cookies` for the requests that follow."

describe("actionview-no-cookies-in-partials", () => {
  test("flags a lookup and names the local", () => {
    expectError(`Avoid reading \`cookies[:consent]\` in partials. Pass \`consent\` in as a local instead, ${READ_REASON}`, { line: 1, column: 4, endLine: 1, endColumn: 21 })

    assertOffenses("<%= cookies[:consent] %>", { fileName: "_consent.html.erb" })
  })

  test("flags signed and encrypted lookups", () => {
    expectError(`Avoid reading \`cookies.signed[:user_id]\` in partials. Pass \`user_id\` in as a local instead, ${READ_REASON}`, [1, 4])
    expectError(`Avoid reading \`cookies.encrypted[:token]\` in partials. Pass \`token\` in as a local instead, ${READ_REASON}`, [2, 4])

    assertOffenses(dedent`
      <%= cookies.signed[:user_id] %>
      <%= cookies.encrypted[:token] %>
    `, { fileName: "_user.html.erb" })
  })

  test("flags assignments", () => {
    expectError(`Avoid changing \`cookies[:shown]\` in partials. ${WRITE_ADVICE}`, [1, 3])
    expectError(`Avoid changing \`cookies[:shown]\` in partials. ${WRITE_ADVICE}`, [2, 3])
    expectError(`Avoid changing \`cookies.permanent[:shown]\` in partials. ${WRITE_ADVICE}`, [3, 3])
    expectError(`Avoid changing \`cookies.signed[:shown]\` in partials. ${WRITE_ADVICE}`, [4, 3])

    assertOffenses(dedent`
      <% cookies[:shown] = true %>
      <% cookies[:shown] ||= true %>
      <% cookies.permanent[:shown] = true %>
      <% cookies.signed[:shown] ||= true %>
    `, { fileName: "_consent.html.erb" })
  })

  test("reports a chained accessor once", () => {
    expectError(`Avoid changing \`cookies.permanent.signed[:shown]\` in partials. ${WRITE_ADVICE}`, [1, 3])

    assertOffenses("<% cookies.permanent.signed[:shown] = true %>", { fileName: "_consent.html.erb" })
  })

  test("flags deleting a cookie", () => {
    expectError(`Avoid changing \`cookies\` in partials. ${WRITE_ADVICE}`, [1, 3])

    assertOffenses("<% cookies.delete(:shown) %>", { fileName: "_consent.html.erb" })
  })

  test("flags a strict locals default", () => {
    expectError(`Avoid defaulting \`consent\` to \`cookies[:consent]\` in partials. Make \`consent\` a required local and pass it from the caller, ${READ_REASON}`, [1, 22])

    assertOffenses(dedent`
      <%# locals: (consent: cookies[:consent]) %>

      <%= consent %>
    `, { fileName: "_consent.html.erb" })
  })

  test("flags the remaining readers of the cookie jar", () => {
    expectError(`Avoid reading \`cookies[:consent]\` in partials. Pass \`consent\` in as a local instead, ${READ_REASON}`, [1, 4])
    expectError(`Avoid reading \`cookies\` in partials. Pass the values the partial needs in as locals, ${READ_REASON}`, [2, 4])
    expectError(`Avoid reading \`cookies\` in partials. Pass the values the partial needs in as locals, ${READ_REASON}`, [3, 4])

    assertOffenses(dedent`
      <%= cookies[:consent] %>
      <%= cookies.deleted?(:consent) %>
      <%= cookies.to_header %>
    `, { fileName: "_consent.html.erb" })
  })

  test.each(["count", "first", "to_a", "max", "tally", "find_index(1)", "map { |name, value| name }"])("flags a lookup next to cookies.%s", (method) => {
    expectError(`Avoid reading \`cookies[:consent]\` in partials. Pass \`consent\` in as a local instead, ${READ_REASON}`, [1, 4])
    expectError(`Avoid reading \`cookies\` in partials. Pass the values the partial needs in as locals, ${READ_REASON}`, [2, 4])

    assertOffenses(dedent`
      <%= cookies[:consent] %>
      <%= cookies.${method} %>
    `, { fileName: "_consent.html.erb" })
  })

  test("treats a change to the value of a cookie as a read", () => {
    expectError(`Avoid reading \`cookies.signed[:preferences]\` in partials. Pass \`preferences\` in as a local instead, ${READ_REASON}`, [1, 3])
    expectError(`Avoid reading \`cookies[:theme]\` in partials. Pass \`theme\` in as a local instead, ${READ_REASON}`, [2, 3])

    assertOffenses(dedent`
      <% cookies.signed[:preferences].delete("theme") %>
      <% cookies[:theme] << "dark" %>
    `, { fileName: "_consent.html.erb" })
  })

  test.each(["itself", "tap { |jar| jar }"])("flags an assignment after cookies.%s", (method) => {
    const expression = `cookies.${method}.signed[:shown]`

    expectError(`Avoid changing \`${expression}\` in partials. ${WRITE_ADVICE}`, [1, 3])

    assertOffenses(`<% ${expression} = true %>`, { fileName: "_consent.html.erb" })
  })

  test("does not flag methods the cookie jar does not have", () => {
    expectNoOffenses("<%= cookies.size %>", { fileName: "_recipe.html.erb" })
    expectNoOffenses("<%= cookies.permanent.size %>", { fileName: "_recipe.html.erb" })
    expectNoOffenses("<%= cookies.empty? %>", { fileName: "_recipe.html.erb" })
  })

  test("does not flag strict locals, local variables and block arguments named cookies", () => {
    expectNoOffenses(dedent`
      <%# locals: (cookies:) %>

      <%= cookies[:name] %>
    `, { fileName: "_recipe.html.erb" })

    expectNoOffenses(dedent`
      <% cookies = recipes.first %>
      <%= cookies[:name] %>
    `, { fileName: "_recipe.html.erb" })

    expectNoOffenses(dedent`
      <% jars.each do |cookies| %>
        <%= cookies[:name] %>
      <% end %>
    `, { fileName: "_recipe.html.erb" })
  })

  test("does not flag cookies that are not the cookie jar", () => {
    expectNoOffenses(dedent`
      <%= cookies.baking_time %>
      <%= render cookies %>
    `, { fileName: "_recipe.html.erb" })
  })

  test("does not flag cookies when a caller passes it as a local", () => {
    const partial = "app/views/recipes/_card.html.erb"
    const callSites = new Map([[partial, [{ caller: "app/views/recipes/index.html.erb", locals: ["cookies"], ancestors: [] }]]])

    expectNoOffenses("<%= render cookies %>", {
      fileName: partial,
      partialCallers: new RenderGraph(callSites, new Map(), new Set(), new Map(), new Set()),
    })
  })

  test("does not flag other receivers, longer names, comments, strings and text", () => {
    expectNoOffenses(dedent`
      <%= bakery.cookies[:name] %>
      <%= cookies_path %>
      <%# cookies[:consent] is passed in %>
      <%= "cookies[:consent]" %>
      <p>We use cookies</p>
    `, { fileName: "_consent.html.erb" })
  })

  test("does not flag views, layouts and unnamed templates", () => {
    expectNoOffenses("<%= cookies[:consent] %>", { fileName: "app/views/pages/show.html.erb" })
    expectNoOffenses("<%= cookies[:consent] %>", { fileName: "app/views/layouts/application.html.erb" })
    expectNoOffenses("<%= cookies[:consent] %>")
  })
})
