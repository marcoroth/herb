import dedent from "dedent"
import { describe, test } from "vitest"
import { HerbIntoRequiresCollectionRule } from "../../src/rules/herb-into-requires-collection.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(HerbIntoRequiresCollectionRule)

describe("HerbIntoRequiresCollectionRule", () => {
  test("a bare herb:key directive does not make the loop keyed", () => {
    expectOffense('`data-herb-into="messages"` names a slot that is not a keyed collection. A send inserts an item, so name the element around a keyed loop.')

    assertOffenses(dedent`
      <ul data-herb-name="messages">
        <% @messages.each do |message| %>
          <%# herb:key %>
          <li><%= message.body %></li>
        <% end %>
      </ul>
      <form data-herb-into="messages"><input name="body"></form>
    `)
  })

  test("a loop with two root elements is not keyed", () => {
    expectOffense('`data-herb-into="messages"` names a slot that is not a keyed collection. A send inserts an item, so name the element around a keyed loop.')

    assertOffenses(dedent`
      <ul data-herb-name="messages">
        <% @messages.each do |message| %>
          <li id="<%= message.id %>"><%= message.body %></li>
          <li>spacer</li>
        <% end %>
      </ul>
      <form data-herb-into="messages"><input name="body"></form>
    `)
  })

  test("allows a form naming a keyed collection", () => {
    assertNoOffenses(dedent`
      <ul data-herb-name="messages">
        <% @messages.each do |message| %>
          <%# herb:key message.id %>
          <li><%= message.body %></li>
        <% end %>
      </ul>
      <form action="/messages" method="post" data-herb-into="messages"></form>
    `)
  })

  test("allows a collection keyed by its id attribute", () => {
    assertNoOffenses(dedent`
      <ul data-herb-name="messages">
        <% @messages.each do |message| %>
          <li id="<%= dom_id(message) %>"><%= message.body %></li>
        <% end %>
      </ul>
      <form action="/messages" method="post" data-herb-into="messages"></form>
    `)
  })

  test("allows a template with no send target at all", () => {
    assertNoOffenses(dedent`
      <ul data-herb-name="messages"><% @messages.each do |message| %><li><%= message.body %></li><% end %></ul>
    `)
  })

  test("flags a target nothing names, listing the collections", () => {
    expectOffense("`data-herb-into=\"posts\"` names nothing in this template. Name a keyed collection with `data-herb-name` on the element around the loop. Collections in this template: `messages`.")

    assertOffenses(dedent`
      <ul data-herb-name="messages">
        <% @messages.each do |message| %>
          <%# herb:key message.id %>
          <li><%= message.body %></li>
        <% end %>
      </ul>
      <form action="/messages" method="post" data-herb-into="posts"></form>
    `)
  })

  test("flags a target naming a slot that is not a collection", () => {
    expectOffense("`data-herb-into=\"summary\"` names a slot that is not a keyed collection. A send inserts an item, so name the element around a keyed loop.")

    assertOffenses(dedent`
      <p data-herb-name="summary"><%= @summary %></p>
      <form action="/messages" method="post" data-herb-into="summary"></form>
    `)
  })

  test("flags a target naming an unkeyed loop", () => {
    expectOffense("`data-herb-into=\"messages\"` names a slot that is not a keyed collection. A send inserts an item, so name the element around a keyed loop.")

    assertOffenses(dedent`
      <ul data-herb-name="messages">
        <% @messages.each do |message| %>
          <li><%= message.body %></li>
        <% end %>
      </ul>
      <form action="/messages" method="post" data-herb-into="messages"></form>
    `)
  })

  test("flags a dynamic target", () => {
    expectOffense("`data-herb-into` must be a static, non-empty value. Write the collection's name out, since a send target is an address client code resolves.")

    assertOffenses(dedent`
      <ul data-herb-name="messages">
        <% @messages.each do |message| %>
          <%# herb:key message.id %>
          <li><%= message.body %></li>
        <% end %>
      </ul>
      <form action="/messages" method="post" data-herb-into="<%= target %>"></form>
    `)
  })
})
