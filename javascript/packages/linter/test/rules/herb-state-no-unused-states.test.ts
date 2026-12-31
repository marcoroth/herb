import dedent from "dedent"
import { describe, test } from "vitest"
import { HerbStateNoUnusedStatesRule } from "../../src/rules/herb-state-no-unused-states.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(HerbStateNoUnusedStatesRule)

describe("HerbStateNoUnusedStatesRule", () => {
  test("a mention inside a comment is not a use", () => {
    expectOffense("The state `open` is never read or written in this template. Remove it, or disable this line when only app code uses it through `stateFor` or `useState`.")

    assertOffenses(dedent`
      <%# herb:state (open: false) %>
      <%# open drives the menu %>
      <p>static</p>
    `)
  })

  test("does not flag a state whose only read is negated", () => {
    assertNoOffenses(dedent`
      <%# herb:state (open: false) %>
      <% if !open %>Closed<% end %>
    `)
  })

  test("allows a state read in a conditional", () => {
    assertNoOffenses(dedent`
      <%# herb:state (open: false) %>
      <% if open? %>Open<% end %>
    `)
  })

  test("allows a state read as a value", () => {
    assertNoOffenses(dedent`
      <%# herb:state (attempts: 0) %>
      <p><%= attempts %></p>
    `)
  })

  test("allows a state written by an action attribute", () => {
    assertNoOffenses(dedent`
      <%# herb:state (open: false) %>
      <button data-herb-toggle="open">Details</button>
    `)
  })

  test("allows a state written inside a set pair", () => {
    assertNoOffenses(dedent`
      <%# herb:state (pending: false, failed: false) %>
      <button data-herb-set="pending=false failed=true">Fail</button>
    `)
  })

  test("allows a state bound to a form control", () => {
    assertNoOffenses(dedent`
      <%# herb:state (draft: "") %>
      <input value="<%= draft %>">
    `)
  })

  test("allows a use above the declaration", () => {
    assertNoOffenses(dedent`
      <% if open? %>Open<% end %>
      <%# herb:state (open: false) %>
    `)
  })

  test("flags a state nothing reads or writes", () => {
    expectOffense("The state `stale` is never read or written in this template. Remove it, or disable this line when only app code uses it through `stateFor` or `useState`.")

    assertOffenses(dedent`
      <%# herb:state (open: false, stale: true) %>
      <% if open? %>Open<% end %>
    `)
  })

  test("does not count an item-scoped use for a name outside its loop", () => {
    expectOffense("The state `starred` is never read or written in this template. Remove it, or disable this line when only app code uses it through `stateFor` or `useState`.")

    assertOffenses(dedent`
      <%# herb:state (starred: false) %>
      <% @rows.each do |row| %>
        <%# herb:state (highlighted: false) %>
        <% if highlighted? %>Bright<% end %>
      <% end %>
    `)
  })

  test("counts a region state used inside a loop", () => {
    assertNoOffenses(dedent`
      <%# herb:state (editing: false) %>
      <% @rows.each do |row| %>
        <% if editing? %>Editing<% end %>
      <% end %>
    `)
  })
  test("counts a derivation's sources as used", () => {
    expectOffense("The state `stray` is never read or written in this template. Remove it, or disable this line when only app code uses it through `stateFor` or `useState`.")

    assertOffenses(dedent`
      <%# herb:state (pending: false, failed: false, stray: false, busy: pending || failed) %>
      <div><% if busy %>B<% end %></div>
    `)
  })
})
