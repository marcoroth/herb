import dedent from "dedent"
import { describe, test } from "vitest"
import { ActionViewNoCookiesInPartialsRule } from "../../src/rules/actionview-no-cookies-in-partials.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ActionViewNoCookiesInPartialsRule)

describe("actionview-no-cookies-in-partials", () => {
  test("flags a lookup and names the local", () => {
    expectOffense("Avoid reading `cookies[:consent]` in partials. Pass `consent` in as a local instead, since `cookies` is empty when the partial is rendered from a job or a broadcast.", { line: 1, column: 4, endLine: 1, endColumn: 21 })

    assertOffenses("<%= cookies[:consent] %>", { fileName: "_consent.html.erb" })
  })

  test("flags signed and encrypted lookups", () => {
    expectOffense("Avoid reading `cookies.signed[:user_id]` in partials. Pass `user_id` in as a local instead, since `cookies` is empty when the partial is rendered from a job or a broadcast.", [1, 4])
    expectOffense("Avoid reading `cookies.encrypted[:token]` in partials. Pass `token` in as a local instead, since `cookies` is empty when the partial is rendered from a job or a broadcast.", [2, 4])

    assertOffenses(dedent`
      <%= cookies.signed[:user_id] %>
      <%= cookies.encrypted[:token] %>
    `, { fileName: "_user.html.erb" })
  })

  test("flags assignments", () => {
    expectOffense("Avoid changing `cookies[:shown]` in partials. Change it in the controller instead, since rendering a partial should not change `cookies` for the requests that follow.", [1, 3])
    expectOffense("Avoid changing `cookies[:shown]` in partials. Change it in the controller instead, since rendering a partial should not change `cookies` for the requests that follow.", [2, 3])
    expectOffense("Avoid changing `cookies.permanent[:shown]` in partials. Change it in the controller instead, since rendering a partial should not change `cookies` for the requests that follow.", [3, 3])
    expectOffense("Avoid changing `cookies.signed[:shown]` in partials. Change it in the controller instead, since rendering a partial should not change `cookies` for the requests that follow.", [4, 3])

    assertOffenses(dedent`
      <% cookies[:shown] = true %>
      <% cookies[:shown] ||= true %>
      <% cookies.permanent[:shown] = true %>
      <% cookies.signed[:shown] ||= true %>
    `, { fileName: "_consent.html.erb" })
  })

  test("reports a chained accessor once", () => {
    expectOffense("Avoid changing `cookies.permanent.signed[:shown]` in partials. Change it in the controller instead, since rendering a partial should not change `cookies` for the requests that follow.", [1, 3])

    assertOffenses("<% cookies.permanent.signed[:shown] = true %>", { fileName: "_consent.html.erb" })
  })

  test("flags deleting a cookie", () => {
    expectOffense("Avoid using `cookies` in partials. Pass the values the partial needs in as locals, since `cookies` is empty when the partial is rendered from a job or a broadcast. Make any changes to `cookies` in the controller. If `cookies` is a local that the caller passes in, declare it as a strict local.", [1, 3])

    assertOffenses("<% cookies.delete(:shown) %>", { fileName: "_consent.html.erb" })
  })

  test("flags a strict locals default", () => {
    expectOffense("Avoid defaulting `consent` to `cookies[:consent]` in partials. Make `consent` a required local and pass it from the caller, since `cookies` is empty when the partial is rendered from a job or a broadcast.", [1, 22])

    assertOffenses(dedent`
      <%# locals: (consent: cookies[:consent]) %>

      <%= consent %>
    `, { fileName: "_consent.html.erb" })
  })

  test("flags any other method called on cookies", () => {
    for (const line of [1, 2, 3]) {
      expectOffense("Avoid using `cookies` in partials. Pass the values the partial needs in as locals, since `cookies` is empty when the partial is rendered from a job or a broadcast. Make any changes to `cookies` in the controller. If `cookies` is a local that the caller passes in, declare it as a strict local.", [line, 4])
    }

    assertOffenses(dedent`
      <%= cookies.count %>
      <%= cookies.permanent.size %>
      <%= cookies.baking_time %>
    `, { fileName: "_consent.html.erb" })
  })

  test("flags the shorthand hash syntax", () => {
    expectOffense("Avoid using `cookies` in partials. Pass the values the partial needs in as locals, since `cookies` is empty when the partial is rendered from a job or a broadcast. Make any changes to `cookies` in the controller. If `cookies` is a local that the caller passes in, declare it as a strict local.", { line: 1, column: 20, endLine: 1, endColumn: 27 })

    assertOffenses('<%= render("items", cookies:) %>', { fileName: "_menu.html.erb" })
  })

  test("does not flag strict locals, local variables and block arguments named cookies", () => {
    assertNoOffenses(dedent`
      <%# locals: (cookies:) %>

      <%= cookies[:name] %>
    `, { fileName: "_recipe.html.erb" })

    assertNoOffenses(dedent`
      <% cookies = recipes.first %>
      <%= cookies[:name] %>
    `, { fileName: "_recipe.html.erb" })

    assertNoOffenses(dedent`
      <% jars.each do |cookies| %>
        <%= cookies[:name] %>
      <% end %>
    `, { fileName: "_recipe.html.erb" })
  })

  test("does not flag the implicit local of a partial named cookies", () => {
    assertNoOffenses("<%= render cookies %>", { fileName: "app/views/recipes/_cookies.html.erb" })
  })

  test("does not flag other receivers, longer names, comments, strings and text", () => {
    assertNoOffenses(dedent`
      <%= bakery.cookies[:name] %>
      <%= cookies_path %>
      <%# cookies[:consent] is passed in %>
      <%= "cookies[:consent]" %>
      <p>We use cookies</p>
    `, { fileName: "_consent.html.erb" })
  })

  test("does not flag views, layouts and unnamed templates", () => {
    assertNoOffenses("<%= cookies[:consent] %>", { fileName: "app/views/pages/show.html.erb" })
    assertNoOffenses("<%= cookies[:consent] %>", { fileName: "app/views/layouts/application.html.erb" })
    assertNoOffenses("<%= cookies[:consent] %>")
  })
})
