import dedent from "dedent"
import { describe, test } from "vitest"
import { ERBNoGlobalVariablesRule } from "../../src/rules/erb-no-global-variables.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectError, assertOffenses } = createLinterTest(ERBNoGlobalVariablesRule)

const REASON = "since every request and thread in the process shares the same global variable."

const readMessage = (name: string) => `Avoid reading the global variable \`${name}\` in templates. Pass the value into the template or expose it through a helper instead, ${REASON}`
const writeMessage = (name: string) => `Avoid assigning the global variable \`${name}\` in templates. Use a local variable instead, ${REASON}`

describe("erb-no-global-variables", () => {
  test("flags reading a global variable", () => {
    expectError(readMessage("$rollout"), { line: 1, column: 6, endLine: 1, endColumn: 14 })

    assertOffenses(dedent`
      <% if $rollout.active?(:navigation, @user) %>
        <nav></nav>
      <% end %>
    `)
  })

  test.each([
    "app/views/pages/show.html.erb",
    "app/views/layouts/application.html.erb",
    "app/views/shared/_menu.html.erb",
  ])("flags global variables in %s", (fileName) => {
    expectError(readMessage("$MAIN_MENU"), [1, 4])

    assertOffenses("<%= $MAIN_MENU %>", { fileName })
  })

  test("flags global variables in attribute values and interpolation", () => {
    expectError(readMessage("$theme"), [1, 16])
    expectError(readMessage("$name"), [1, 37])

    assertOffenses(`<div class="<%= $theme %>"><%= "Hi #{$name}" %></div>`)
  })

  test("flags every kind of assignment", () => {
    expectError(writeMessage("$total"), { line: 1, column: 3, endLine: 1, endColumn: 9 })
    expectError(writeMessage("$total"), [2, 3])
    expectError(writeMessage("$total"), [3, 3])
    expectError(writeMessage("$total"), [4, 3])
    expectError(writeMessage("$total"), [5, 3])

    assertOffenses(dedent`
      <% $total = 1 %>
      <% $total ||= 1 %>
      <% $total &&= 1 %>
      <% $total += 1 %>
      <% $total, other = 1, 2 %>
    `)
  })

  test("flags a global variable on the right side of an assignment", () => {
    expectError(writeMessage("$total"), [1, 3])
    expectError(readMessage("$count"), [1, 12])

    assertOffenses("<% $total = $count %>")
  })

  test("flags a strict locals default after a supplementary character", () => {
    expectError(readMessage("$theme"), [1, 33])

    assertOffenses(dedent`
      <%# locals: (title: "😀", theme: $theme) %>

      <%= title %> <%= theme %>
    `, { fileName: "_theme.html.erb" })
  })

  test("flags the current error and its backtrace", () => {
    const errorMessage = (name: string) => `Avoid reading \`${name}\` in templates. Handle the error in the controller or a helper instead, since its details can expose internals of the application to visitors.`

    expectError(errorMessage("$!"), { line: 1, column: 46, endLine: 1, endColumn: 48 })
    expectError(errorMessage("$@"), [2, 4])

    assertOffenses(dedent`
      <%= cluster.endpoint rescue "Error finding: #{$!}" %>
      <%= $@ %>
    `)
  })

  test("flags the process ID", () => {
    expectError("Avoid reading `$$` in templates. Pass the value into the template or expose it through a helper instead, since it exposes the process ID of the server.", { line: 1, column: 4, endLine: 1, endColumn: 6 })

    assertOffenses("<%= $$ %>")
  })

  test("flags other special variables", () => {
    expectError(readMessage("$0"), [1, 4])
    expectError(readMessage("$PROGRAM_NAME"), [2, 4])
    expectError(writeMessage("$,"), [3, 3])

    assertOffenses(dedent`
      <%= $0 %>
      <%= $PROGRAM_NAME %>
      <% $, = ", " %>
    `)
  })

  test("does not flag the results of the last match or the last line read", () => {
    expectNoOffenses(dedent`
      <% if name =~ /(a)/ %>
        <%= $1 %>
        <%= $~ %>
        <%= $& %>
        <%= $\` %>
        <%= $' %>
        <%= $+ %>
      <% end %>
      <%= $_ %>
    `)
  })

  test("does not flag other variables and constants", () => {
    expectNoOffenses(dedent`
      <% total = 1 %>
      <%= total %>
      <%= @total %>
      <%= TOTAL %>
    `)
  })

  test("does not flag comments, strings, text and JavaScript", () => {
    expectNoOffenses(dedent`
      <%# $rollout is not used here %>
      <%= "$rollout" %>
      <p>Only $rollout dollars</p>
      <script>$element.show()</script>
    `)
  })
})
