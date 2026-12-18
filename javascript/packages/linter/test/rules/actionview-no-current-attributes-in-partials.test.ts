import dedent from "dedent"
import { describe, test } from "vitest"
import { ActionViewNoCurrentAttributesInPartialsRule } from "../../src/rules/actionview-no-current-attributes-in-partials.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectWarning, assertOffenses } = createLinterTest(ActionViewNoCurrentAttributesInPartialsRule, { enabled: true })

const defaults = createLinterTest(ActionViewNoCurrentAttributesInPartialsRule)

const readMessage = (expression: string, local?: string) =>
  `Avoid reading \`${expression}\` in partials. ${local ? `Pass \`${local}\` in as a local instead` : "Pass the value in as a local instead"}, since \`Current\` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.`

const writeMessage = (expression: string) =>
  `Avoid assigning \`${expression}\` in partials. Set request-wide state in the controller, since a partial that changes \`Current\` affects every template rendered after it.`

const referenceMessage = (expression: string) =>
  `Avoid referencing \`${expression}\` in partials. Pass the values the partial needs in as locals, since \`Current\` is reset outside of a request and the partial breaks when it is rendered from a job or a broadcast.`

describe("actionview-no-current-attributes-in-partials", () => {
  test("allows locals in partials", () => {
    expectNoOffenses(dedent`
      <div>
        <%= user.name %>
      </div>
    `, { fileName: "_user.html.erb" })
  })

  test("flags reading a Current attribute in an output tag", () => {
    expectWarning(readMessage("Current.user", "user"), [2, 6])

    assertOffenses(dedent`
      <div>
        <%= Current.user.name %>
      </div>
    `, { fileName: "_user.html.erb" })
  })

  test("flags reading a Current attribute in a silent tag", () => {
    expectWarning(readMessage("Current.account", "account"), [1, 6])

    assertOffenses(dedent`
      <% if Current.account.admin? %>
        <p>Admin</p>
      <% end %>
    `, { fileName: "_banner.html.erb" })
  })

  test("flags a Current attribute passed as an argument", () => {
    expectWarning(readMessage("Current.user", "user"), [1, 27])

    assertOffenses(dedent`
      <%= render "avatar", user: Current.user %>
    `, { fileName: "_header.html.erb" })
  })

  test("flags a Current attribute inside an attribute value", () => {
    expectWarning(readMessage("Current.user", "user"), [1, 23])

    assertOffenses(dedent`
      <div data-user-id="<%= Current.user.id %>"></div>
    `, { fileName: "_header.html.erb" })
  })

  test("flags safe navigation on a Current attribute", () => {
    expectWarning(readMessage("Current.user", "user"), [1, 4])

    assertOffenses(dedent`
      <%= Current.user&.name %>
    `, { fileName: "_header.html.erb" })
  })

  test("flags the top-level constant path", () => {
    expectWarning(readMessage("::Current.user", "user"), [1, 4])

    assertOffenses(dedent`
      <%= ::Current.user.name %>
    `, { fileName: "_header.html.erb" })
  })

  test("flags each Current reference", () => {
    expectWarning(readMessage("Current.user", "user"), [1, 4])
    expectWarning(readMessage("Current.account", "account"), [2, 4])

    assertOffenses(dedent`
      <%= Current.user.name %>
      <%= Current.account.name %>
    `, { fileName: "_header.html.erb" })
  })

  test("falls back to generic advice for a predicate attribute", () => {
    expectWarning(readMessage("Alchemy::Current.preview_page?"), [1, 10])

    assertOffenses(dedent`
      <% cache [Alchemy::Current.preview_page?] do %>
        <p>Menu</p>
      <% end %>
    `, { fileName: "_menu.html.erb" })
  })

  test("flags Current inside a case statement", () => {
    expectWarning(readMessage("Current.user", "user"), [1, 8])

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
    expectWarning(readMessage("Current.user", "user"), [2, 23])

    assertOffenses(dedent`
      <% posts.each do |post| %>
        <% if post.author == Current.user %>
          <p>Yours</p>
        <% end %>
      <% end %>
    `, { fileName: "_posts.html.erb" })
  })

  test("flags assigning a Current attribute", () => {
    expectWarning(writeMessage("Current.user"), [1, 3])

    assertOffenses(dedent`
      <% Current.user = user %>
    `, { fileName: "_header.html.erb" })
  })

  test("flags conditionally assigning a Current attribute", () => {
    expectWarning(writeMessage("Current.user"), [1, 3])

    assertOffenses(dedent`
      <% Current.user ||= user %>
    `, { fileName: "_header.html.erb" })
  })

  test("treats a comparison as a read", () => {
    expectWarning(readMessage("Current.user", "user"), [1, 6])

    assertOffenses(dedent`
      <% if Current.user == user %>
        <p>You</p>
      <% end %>
    `, { fileName: "_header.html.erb" })
  })

  test("flags a bare Current reference", () => {
    expectWarning(referenceMessage("Current"), [1, 31])

    assertOffenses(dedent`
      <%= render "session", current: Current %>
    `, { fileName: "_header.html.erb" })
  })

  test("does not flag a constant namespaced under Current", () => {
    expectNoOffenses(dedent`
      <%= Current::DEFAULT_LOCALE %>
    `, { fileName: "_header.html.erb" })
  })

  test("flags a Current class inside an engine namespace", () => {
    expectWarning(readMessage("Alchemy::Current.language", "language"), [1, 6])

    assertOffenses(dedent`
      <% if Alchemy::Current.language.code == "de" %>
        <p>Hallo</p>
      <% end %>
    `, { fileName: "_greeting.html.erb" })
  })

  test("flags a Current class nested more than one namespace deep", () => {
    expectWarning(readMessage("MissionControl::Jobs::Current.application", "application"), [1, 4])

    assertOffenses(dedent`
      <%= MissionControl::Jobs::Current.application.name %>
    `, { fileName: "_applications.html.erb" })
  })

  test("does not flag a constant namespaced under a namespaced Current", () => {
    expectNoOffenses(dedent`
      <%= Billing::Current::DEFAULT_PLAN %>
    `, { fileName: "_plan.html.erb" })
  })

  test("does not flag constants that only end in Current", () => {
    expectNoOffenses(dedent`
      <%= CurrentUser.name %>
      <%= Billing::CurrentPlan.name %>
    `, { fileName: "_plan.html.erb" })
  })

  test("does not flag methods or variables named current", () => {
    expectNoOffenses(dedent`
      <% current = items.first %>
      <%= current.name %>
      <%= current_user.name %>
      <%= CurrentUser.name %>
    `, { fileName: "_header.html.erb" })
  })

  test("does not flag Current inside an ERB comment", () => {
    expectNoOffenses(dedent`
      <%# Current.user is passed in as a local %>
    `, { fileName: "_header.html.erb" })
  })

  test("does not flag Current in a string", () => {
    expectNoOffenses(dedent`
      <%= "Current.user" %>
    `, { fileName: "_header.html.erb" })
  })

  test("does not flag Current in HTML text", () => {
    expectNoOffenses(dedent`
      <p>Current.user</p>
    `, { fileName: "_header.html.erb" })
  })

  test("does not flag Current in non-partial templates", () => {
    expectNoOffenses(dedent`
      <%= Current.user.name %>
    `, { fileName: "show.html.erb" })
  })

  test("does not flag Current in layouts", () => {
    expectNoOffenses(dedent`
      <%= Current.user.name %>
    `, { fileName: "app/views/layouts/application.html.erb" })
  })

  test("does not flag Current without a file name", () => {
    expectNoOffenses(dedent`
      <%= Current.user.name %>
    `)
  })

  test("flags Current in partials with a nested path", () => {
    expectWarning(readMessage("Current.user", "user"), [1, 4])

    assertOffenses(dedent`
      <%= Current.user.name %>
    `, { fileName: "app/views/users/_card.html.erb" })
  })
})

describe("actionview-no-current-attributes-in-partials defaults", () => {
  test("is disabled by default", () => {
    defaults.expectNoOffenses(dedent`
      <%= Current.user.name %>
    `, { fileName: "_header.html.erb" })
  })
})
