import dedent from "dedent"
import { describe, test } from "vitest"
import { ActionViewNoCurrentAttributesInPartialsRule } from "../../src/rules/actionview-no-current-attributes-in-partials.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ActionViewNoCurrentAttributesInPartialsRule)

describe("actionview-no-current-attributes-in-partials", () => {
  test("allows locals in partials", () => {
    assertNoOffenses(dedent`
      <div>
        <%= user.name %>
      </div>
    `, { fileName: "_user.html.erb" })
  })

  test("flags reading a Current attribute in an output tag", () => {
    expectOffense("Avoid reading `Current.user` in partials. Pass `user` in as a local instead, since `Current` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.", [2, 6])

    assertOffenses(dedent`
      <div>
        <%= Current.user.name %>
      </div>
    `, { fileName: "_user.html.erb" })
  })

  test("flags reading a Current attribute in a silent tag", () => {
    expectOffense("Avoid reading `Current.account` in partials. Pass `account` in as a local instead, since `Current` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.", [1, 6])

    assertOffenses(dedent`
      <% if Current.account.admin? %>
        <p>Admin</p>
      <% end %>
    `, { fileName: "_banner.html.erb" })
  })

  test("flags a Current attribute passed as an argument", () => {
    expectOffense("Avoid reading `Current.user` in partials. Pass `user` in as a local instead, since `Current` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.", [1, 27])

    assertOffenses(dedent`
      <%= render "avatar", user: Current.user %>
    `, { fileName: "_header.html.erb" })
  })

  test("flags a Current attribute inside an attribute value", () => {
    expectOffense("Avoid reading `Current.user` in partials. Pass `user` in as a local instead, since `Current` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.", [1, 23])

    assertOffenses(dedent`
      <div data-user-id="<%= Current.user.id %>"></div>
    `, { fileName: "_header.html.erb" })
  })

  test("flags safe navigation on a Current attribute", () => {
    expectOffense("Avoid reading `Current.user` in partials. Pass `user` in as a local instead, since `Current` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.", [1, 4])

    assertOffenses(dedent`
      <%= Current.user&.name %>
    `, { fileName: "_header.html.erb" })
  })

  test("flags the top-level constant path", () => {
    expectOffense("Avoid reading `::Current.user` in partials. Pass `user` in as a local instead, since `Current` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.", [1, 4])

    assertOffenses(dedent`
      <%= ::Current.user.name %>
    `, { fileName: "_header.html.erb" })
  })

  test("flags each Current reference", () => {
    expectOffense("Avoid reading `Current.user` in partials. Pass `user` in as a local instead, since `Current` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.", [1, 4])
    expectOffense("Avoid reading `Current.account` in partials. Pass `account` in as a local instead, since `Current` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.", [2, 4])

    assertOffenses(dedent`
      <%= Current.user.name %>
      <%= Current.account.name %>
    `, { fileName: "_header.html.erb" })
  })

  test("falls back to generic advice for a predicate attribute", () => {
    expectOffense("Avoid reading `Alchemy::Current.preview_page?` in partials. Pass the value in as a local instead, since `Current` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.", [1, 10])

    assertOffenses(dedent`
      <% cache [Alchemy::Current.preview_page?] do %>
        <p>Menu</p>
      <% end %>
    `, { fileName: "_menu.html.erb" })
  })

  test("flags Current inside a case statement", () => {
    expectOffense("Avoid reading `Current.user` in partials. Pass `user` in as a local instead, since `Current` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.", [1, 8])

    assertOffenses(dedent`
      <% case Current.user.role %>
      <% when "admin" %>
        <p>Admin</p>
      <% else %>
        <p>Member</p>
      <% end %>
    `, { fileName: "_role.html.erb" })
  })

  test("flags Current inside a loop body", () => {
    expectOffense("Avoid reading `Current.user` in partials. Pass `user` in as a local instead, since `Current` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.", [2, 23])

    assertOffenses(dedent`
      <% posts.each do |post| %>
        <% if post.author == Current.user %>
          <p>Yours</p>
        <% end %>
      <% end %>
    `, { fileName: "_posts.html.erb" })
  })

  test("flags assigning a Current attribute", () => {
    expectOffense("Avoid assigning `Current.user` in partials. Set request-wide state in the controller, since a partial that changes `Current` affects every template rendered after it.", [1, 3])

    assertOffenses(dedent`
      <% Current.user = user %>
    `, { fileName: "_header.html.erb" })
  })

  test("flags conditionally assigning a Current attribute", () => {
    expectOffense("Avoid assigning `Current.user` in partials. Set request-wide state in the controller, since a partial that changes `Current` affects every template rendered after it.", [1, 3])

    assertOffenses(dedent`
      <% Current.user ||= user %>
    `, { fileName: "_header.html.erb" })
  })

  test("treats a comparison as a read", () => {
    expectOffense("Avoid reading `Current.user` in partials. Pass `user` in as a local instead, since `Current` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.", [1, 6])

    assertOffenses(dedent`
      <% if Current.user == user %>
        <p>You</p>
      <% end %>
    `, { fileName: "_header.html.erb" })
  })

  test("flags assigning a Current attribute in a multiple assignment", () => {
    expectOffense("Avoid assigning `Current.user` in partials. Set request-wide state in the controller, since a partial that changes `Current` affects every template rendered after it.", [1, 3])

    assertOffenses(dedent`
      <% Current.user, account = users.first, accounts.first %>
    `, { fileName: "_header.html.erb" })
  })

  test("flags assigning a Current attribute with a non-ASCII name", () => {
    expectOffense("Avoid assigning `Current.café` in partials. Set request-wide state in the controller, since a partial that changes `Current` affects every template rendered after it.", [1, 3])

    assertOffenses(dedent`
      <% Current.café = cafe %>
    `, { fileName: "_header.html.erb" })
  })

  test("flags an index assignment on Current", () => {
    expectOffense("Avoid assigning `Current[:user]` in partials. Set request-wide state in the controller, since a partial that changes `Current` affects every template rendered after it.", [1, 3])

    assertOffenses(dedent`
      <% Current[:user] = user %>
    `, { fileName: "_header.html.erb" })
  })

  test("flags an index or-assignment on Current", () => {
    expectOffense("Avoid assigning `Current[:user]` in partials. Set request-wide state in the controller, since a partial that changes `Current` affects every template rendered after it.", [1, 3])

    assertOffenses(dedent`
      <% Current[:user] ||= user %>
    `, { fileName: "_header.html.erb" })
  })

  test("flags an index and-assignment on Current", () => {
    expectOffense("Avoid assigning `Current[:user]` in partials. Set request-wide state in the controller, since a partial that changes `Current` affects every template rendered after it.", [1, 3])

    assertOffenses(dedent`
      <% Current[:user] &&= user %>
    `, { fileName: "_header.html.erb" })
  })

  test("flags an index operator assignment on Current", () => {
    expectOffense("Avoid assigning `Current[:count]` in partials. Set request-wide state in the controller, since a partial that changes `Current` affects every template rendered after it.", [1, 3])

    assertOffenses(dedent`
      <% Current[:count] += 1 %>
    `, { fileName: "_header.html.erb" })
  })

  test("flags an index target in a multiple assignment on Current", () => {
    expectOffense("Avoid assigning `Current[:user]` in partials. Set request-wide state in the controller, since a partial that changes `Current` affects every template rendered after it.", [1, 3])

    assertOffenses(dedent`
      <% Current[:user], account = users.first, accounts.first %>
    `, { fileName: "_header.html.erb" })
  })

  test("gives generic advice when the attribute is a Ruby keyword", () => {
    expectOffense("Avoid reading `Current.class` in partials. Pass the value in as a local instead, since `Current` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.", [1, 4])
    expectOffense("Avoid reading `Current.end` in partials. Pass the value in as a local instead, since `Current` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.", [2, 4])
    expectOffense("Avoid reading `Current.__FILE__` in partials. Pass the value in as a local instead, since `Current` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.", [3, 4])

    assertOffenses(dedent`
      <%= Current.class %>
      <%= Current.end %>
      <%= Current.__FILE__ %>
    `, { fileName: "_header.html.erb" })
  })

  test("treats an inequality comparison as a read", () => {
    expectOffense("Avoid reading `Current.user` in partials. Pass `user` in as a local instead, since `Current` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.", [1, 6])

    assertOffenses(dedent`
      <% if Current.user != user %>
        <p>Someone else</p>
      <% end %>
    `, { fileName: "_header.html.erb" })
  })

  test("flags a strict locals default that reads Current", () => {
    expectOffense("Avoid defaulting `user` to `Current.user` in partials. Make `user` a required local and pass it from the caller, since `Current` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.", [1, 19])

    assertOffenses(dedent`
      <%# locals: (user: Current.user) %>

      <%= user.name %>
    `, { fileName: "_header.html.erb" })
  })

  test("flags a strict locals default after multibyte characters", () => {
    expectOffense("Avoid defaulting `account` to `Alchemy::Current.site` in partials. Make `account` a required local and pass it from the caller, since `Current` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.", [1, 37])

    assertOffenses(dedent`
      <%# locals: (title: "Café", account: Alchemy::Current.site&.account) %>

      <h1><%= title %> <%= account.name %></h1>
    `, { fileName: "_header.html.erb" })
  })

  test("locates a strict locals default after a supplementary character", () => {
    expectOffense("Avoid defaulting `user` to `Current.user` in partials. Make `user` a required local and pass it from the caller, since `Current` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.", [1, 32])

    assertOffenses(dedent`
      <%# locals: (title: "😀", user: Current.user) %>

      <h1><%= title %> <%= user.name %></h1>
    `, { fileName: "_header.html.erb" })
  })

  test("does not flag strict locals defaults that do not read Current", () => {
    assertNoOffenses(dedent`
      <%# locals: (user:, theme: "dark", count: items.size) %>

      <%= user.name %> <%= theme %> <%= count %>
    `, { fileName: "_header.html.erb" })
  })

  test("flags a bare Current reference", () => {
    expectOffense("Avoid referencing `Current` in partials. Pass the values the partial needs in as locals, since `Current` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.", [1, 31])

    assertOffenses(dedent`
      <%= render "session", current: Current %>
    `, { fileName: "_header.html.erb" })
  })

  test("does not flag a constant namespaced under Current", () => {
    assertNoOffenses(dedent`
      <%= Current::DEFAULT_LOCALE %>
    `, { fileName: "_header.html.erb" })
  })

  test("flags a Current class inside an engine namespace", () => {
    expectOffense("Avoid reading `Alchemy::Current.language` in partials. Pass `language` in as a local instead, since `Current` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.", [1, 6])

    assertOffenses(dedent`
      <% if Alchemy::Current.language.code == "de" %>
        <p>Hallo</p>
      <% end %>
    `, { fileName: "_greeting.html.erb" })
  })

  test("flags a Current class nested more than one namespace deep", () => {
    expectOffense("Avoid reading `MissionControl::Jobs::Current.application` in partials. Pass `application` in as a local instead, since `Current` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.", [1, 4])

    assertOffenses(dedent`
      <%= MissionControl::Jobs::Current.application.name %>
    `, { fileName: "_applications.html.erb" })
  })

  test("does not flag a constant namespaced under a namespaced Current", () => {
    assertNoOffenses(dedent`
      <%= Billing::Current::DEFAULT_PLAN %>
    `, { fileName: "_plan.html.erb" })
  })

  test("does not flag constants that only end in Current", () => {
    assertNoOffenses(dedent`
      <%= CurrentUser.name %>
      <%= Billing::CurrentPlan.name %>
    `, { fileName: "_plan.html.erb" })
  })

  test("does not flag methods or variables named current", () => {
    assertNoOffenses(dedent`
      <% current = items.first %>
      <%= current.name %>
      <%= current_user.name %>
      <%= CurrentUser.name %>
    `, { fileName: "_header.html.erb" })
  })

  test("does not flag Current inside an ERB comment", () => {
    assertNoOffenses(dedent`
      <%# Current.user is passed in as a local %>
    `, { fileName: "_header.html.erb" })
  })

  test("does not flag Current in a string", () => {
    assertNoOffenses(dedent`
      <%= "Current.user" %>
    `, { fileName: "_header.html.erb" })
  })

  test("does not flag Current in HTML text", () => {
    assertNoOffenses(dedent`
      <p>Current.user</p>
    `, { fileName: "_header.html.erb" })
  })

  test("does not flag Current in non-partial templates", () => {
    assertNoOffenses(dedent`
      <%= Current.user.name %>
    `, { fileName: "show.html.erb" })
  })

  test("does not flag Current in layouts", () => {
    assertNoOffenses(dedent`
      <%= Current.user.name %>
    `, { fileName: "app/views/layouts/application.html.erb" })
  })

  test("does not flag Current without a file name", () => {
    assertNoOffenses(dedent`
      <%= Current.user.name %>
    `)
  })

  test("flags Current in partials with a nested path", () => {
    expectOffense("Avoid reading `Current.user` in partials. Pass `user` in as a local instead, since `Current` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.", [1, 4])

    assertOffenses(dedent`
      <%= Current.user.name %>
    `, { fileName: "app/views/users/_card.html.erb" })
  })
})
