import dedent from "dedent"
import { describe, test } from "vitest"
import { ERBNoGlobalVariablesRule } from "../../src/rules/erb-no-global-variables.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ERBNoGlobalVariablesRule)

describe("erb-no-global-variables", () => {
  test("flags reading a global variable", () => {
    expectOffense("Avoid reading the global variable `$rollout` in templates. Pass the value into the template or expose it through a helper instead, since every request and thread in the process shares the same global variable.", { line: 1, column: 6, endLine: 1, endColumn: 14 })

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
    expectOffense("Avoid reading the global variable `$MAIN_MENU` in templates. Pass the value into the template or expose it through a helper instead, since every request and thread in the process shares the same global variable.", [1, 4])

    assertOffenses("<%= $MAIN_MENU %>", { fileName })
  })

  test("flags global variables in attribute values and interpolation", () => {
    expectOffense("Avoid reading the global variable `$theme` in templates. Pass the value into the template or expose it through a helper instead, since every request and thread in the process shares the same global variable.", [1, 16])
    expectOffense("Avoid reading the global variable `$name` in templates. Pass the value into the template or expose it through a helper instead, since every request and thread in the process shares the same global variable.", [1, 37])

    assertOffenses(`<div class="<%= $theme %>"><%= "Hi #{$name}" %></div>`)
  })

  test("flags every kind of assignment", () => {
    expectOffense("Avoid assigning the global variable `$total` in templates. Use a local variable instead, since every request and thread in the process shares the same global variable.", { line: 1, column: 3, endLine: 1, endColumn: 9 })
    expectOffense("Avoid assigning the global variable `$total` in templates. Use a local variable instead, since every request and thread in the process shares the same global variable.", [2, 3])
    expectOffense("Avoid assigning the global variable `$total` in templates. Use a local variable instead, since every request and thread in the process shares the same global variable.", [3, 3])
    expectOffense("Avoid assigning the global variable `$total` in templates. Use a local variable instead, since every request and thread in the process shares the same global variable.", [4, 3])
    expectOffense("Avoid assigning the global variable `$total` in templates. Use a local variable instead, since every request and thread in the process shares the same global variable.", [5, 3])

    assertOffenses(dedent`
      <% $total = 1 %>
      <% $total ||= 1 %>
      <% $total &&= 1 %>
      <% $total += 1 %>
      <% $total, other = 1, 2 %>
    `)
  })

  test("flags a global variable on the right side of an assignment", () => {
    expectOffense("Avoid assigning the global variable `$total` in templates. Use a local variable instead, since every request and thread in the process shares the same global variable.", [1, 3])
    expectOffense("Avoid reading the global variable `$count` in templates. Pass the value into the template or expose it through a helper instead, since every request and thread in the process shares the same global variable.", [1, 12])

    assertOffenses("<% $total = $count %>")
  })

  test("flags a strict locals default after a supplementary character", () => {
    expectOffense("Avoid reading the global variable `$theme` in templates. Pass the value into the template or expose it through a helper instead, since every request and thread in the process shares the same global variable.", [1, 33])

    assertOffenses(dedent`
      <%# locals: (title: "😀", theme: $theme) %>

      <%= title %> <%= theme %>
    `, { fileName: "_theme.html.erb" })
  })

  test("flags the current error and its backtrace", () => {
    expectOffense("Avoid reading `$!` in templates. Handle the error in the controller or a helper instead, since its details can expose internals of the application to visitors.", { line: 1, column: 46, endLine: 1, endColumn: 48 })
    expectOffense("Avoid reading `$@` in templates. Handle the error in the controller or a helper instead, since its details can expose internals of the application to visitors.", [2, 4])

    assertOffenses(dedent`
      <%= cluster.endpoint rescue "Error finding: #{$!}" %>
      <%= $@ %>
    `)
  })

  test("flags the process ID", () => {
    expectOffense("Avoid reading `$$` in templates. Pass the value into the template or expose it through a helper instead, since it exposes the process ID of the server.", { line: 1, column: 4, endLine: 1, endColumn: 6 })

    assertOffenses("<%= $$ %>")
  })

  test("flags other special variables", () => {
    expectOffense("Avoid reading the global variable `$0` in templates. Pass the value into the template or expose it through a helper instead, since every request and thread in the process shares the same global variable.", [1, 4])
    expectOffense("Avoid reading the global variable `$PROGRAM_NAME` in templates. Pass the value into the template or expose it through a helper instead, since every request and thread in the process shares the same global variable.", [2, 4])
    expectOffense("Avoid assigning the global variable `$,` in templates. Use a local variable instead, since every request and thread in the process shares the same global variable.", [3, 3])

    assertOffenses(dedent`
      <%= $0 %>
      <%= $PROGRAM_NAME %>
      <% $, = ", " %>
    `)
  })

  test("does not flag the results of the last match or the last line read", () => {
    assertNoOffenses(dedent`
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
    assertNoOffenses(dedent`
      <% total = 1 %>
      <%= total %>
      <%= @total %>
      <%= TOTAL %>
    `)
  })

  test("does not flag comments, strings, text and JavaScript", () => {
    assertNoOffenses(dedent`
      <%# $rollout is not used here %>
      <%= "$rollout" %>
      <p>Only $rollout dollars</p>
      <script>$element.show()</script>
    `)
  })
})
