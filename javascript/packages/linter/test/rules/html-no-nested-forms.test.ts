import dedent from "dedent"
import { describe, test } from "vitest"

import { HTMLNoNestedFormsRule } from "../../src/rules/html-no-nested-forms.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"
import { renderedFrom, renderedFromNowhere } from "../helpers/partial-caller-context.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(HTMLNoNestedFormsRule)

describe("html-no-nested-forms", () => {
  test("passes for sibling forms", () => {
    assertNoOffenses(dedent`
      <form><input type="text" name="name"></form>
      <form><input type="text" name="email"></form>
    `)
  })

  test("fails for directly nested forms", () => {
    expectOffense("Nested `<form>` elements are not allowed. Move the inner `<form>` outside of the enclosing `<form>`, or associate its controls using the `form` attribute.")

    assertOffenses(dedent`
      <form>
        <input type="text" name="name">
        <form><input type="text" name="nested"></form>
      </form>
    `)
  })

  test("fails for indirectly nested forms", () => {
    expectOffense("Nested `<form>` elements are not allowed. Move the inner `<form>` outside of the enclosing `<form>`, or associate its controls using the `form` attribute.")

    assertOffenses(dedent`
      <form>
        <div><section><form><input type="text" name="nested"></form></section></div>
      </form>
    `)
  })

  test("fails for multiple levels of nesting", () => {
    expectOffense("Nested `<form>` elements are not allowed. Move the inner `<form>` outside of the enclosing `<form>`, or associate its controls using the `form` attribute.")
    expectOffense("Nested `<form>` elements are not allowed. Move the inner `<form>` outside of the enclosing `<form>`, or associate its controls using the `form` attribute.")

    assertOffenses(dedent`
      <form><form><form></form></form></form>
    `)
  })

  test("handles mixed case form tags", () => {
    expectOffense("Nested `<form>` elements are not allowed. Move the inner `<form>` outside of the enclosing `<form>`, or associate its controls using the `form` attribute.")

    assertOffenses(dedent`
      <form><FORM></FORM></form>
    `)
  })

  test("passes for sibling form_with blocks", () => {
    assertNoOffenses(dedent`
      <%= form_with model: @user do |form| %>
        <%= form.submit %>
      <% end %>
      <%= form_with model: @company do |form| %>
        <%= form.submit %>
      <% end %>
    `)
  })

  test("passes for button_to outside of a form", () => {
    assertNoOffenses(dedent`
      <%= button_to "Delete", mission_path(@mission), method: :delete %>
    `)
  })

  test("passes for form_with inside a block helper", () => {
    assertNoOffenses(dedent`
      <%= panel do %>
        <%= form_with url: "/search" do |form| %>
          <%= form.submit %>
        <% end %>
      <% end %>
    `)
  })

  test("passes for form_with inside nested block helpers with a receiver", () => {
    assertNoOffenses(dedent`
      <%= ui.card do %>
        <%= ui.card_body do %>
          <%= form_with url: "/search" do |form| %>
            <%= form.submit %>
          <% end %>
        <% end %>
      <% end %>
    `)
  })

  test("passes for button_to inside a component render block", () => {
    assertNoOffenses(dedent`
      <%= render Card.new(tag: :span) do %>
        <%= button_to path, class: "x" do %>Hi<% end %>
      <% end %>
    `)
  })

  test("passes for form_with inside a component slot block", () => {
    assertNoOffenses(dedent`
      <%= render(CardComponent.new) do |card| %>
        <% card.with_footer do %>
          <%= form_with url: "/search" do |form| %>
            <%= form.submit %>
          <% end %>
        <% end %>
      <% end %>
    `)
  })

  test("passes for sibling form helpers inside a partial render block", () => {
    assertNoOffenses(dedent`
      <%= render "shared/panel", id: "x", title: "T" do %>
        <div><%= button_to "/a", method: :post do %>Create<% end %></div>
        <div><%= form_with url: "/b", method: :post do |f| %><%= f.select :thing, [] %><% end %></div>
      <% end %>
    `)
  })

  test("passes for form_with inside a render layout block", () => {
    assertNoOffenses(dedent`
      <%= render layout: "card" do %>
        <%= form_with url: "/a" do |form| %>
          <%= form.submit %>
        <% end %>
      <% end %>
    `)
  })

  test("passes for form_with inside a render layout block inside a loop", () => {
    assertNoOffenses(dedent`
      <% plans.each do |plan| %>
        <%= render layout: "billing/subscriptions/plan", locals: { plan: plan } do %>
          <%= form_with url: "/a" do |form| %>
            <%= form.submit %>
          <% end %>
        <% end %>
      <% end %>
    `)
  })

  test("fails for button_to inside form_with inside a block helper", () => {
    expectOffense("`button_to` renders its own `<form>` element and cannot be nested inside another `<form>`. Move it outside of the enclosing `<form>`.")

    assertOffenses(dedent`
      <%= ui.card do %>
        <%= form_with model: @mission do |form| %>
          <%= button_to "Delete", mission_path(@mission), method: :delete %>
        <% end %>
      <% end %>
    `)
  })

  test("fails for button_to in an inline block inside form_with", () => {
    expectOffense("`button_to` renders its own `<form>` element and cannot be nested inside another `<form>`. Move it outside of the enclosing `<form>`.")

    assertOffenses(dedent`
      <%= form_with model: @mission do |form| %>
        <%= panel { button_to "Delete", mission_path(@mission), method: :delete } %>
      <% end %>
    `)
  })

  test("fails for form_with inside a block helper inside a form element", () => {
    expectOffense("`form_with` renders its own `<form>` element and cannot be nested inside another `<form>`. Move it outside of the enclosing `<form>`.")

    assertOffenses(dedent`
      <form action="/missions" method="post">
        <%= ui.card do %>
          <%= form_with url: "/search" do |form| %>
            <%= form.submit %>
          <% end %>
        <% end %>
      </form>
    `)
  })

  test("passes for fields_for inside form_with", () => {
    assertNoOffenses(dedent`
      <%= form_with model: @user do |form| %>
        <%= fields_for :address do |address_fields| %>
          <%= address_fields.text_field :street %>
        <% end %>
      <% end %>
    `)
  })

  test("fails for form_with nested inside form_with", () => {
    expectOffense("`form_with` renders its own `<form>` element and cannot be nested inside another `<form>`. Move it outside of the enclosing `<form>`.")

    assertOffenses(dedent`
      <%= form_with model: @user do |user_form| %>
        <%= form_with model: @address do |address_form| %>
          <%= address_form.text_field :street %>
        <% end %>
      <% end %>
    `)
  })

  test("fails for button_to inside form_with", () => {
    expectOffense("`button_to` renders its own `<form>` element and cannot be nested inside another `<form>`. Move it outside of the enclosing `<form>`.")

    assertOffenses(dedent`
      <%= form_with model: @mission do |form| %>
        <%= form.submit "Update" %>
        <%= button_to "Delete", mission_path(@mission), method: :delete %>
      <% end %>
    `)
  })

  test("fails for button_to with a block inside form_with", () => {
    expectOffense("`button_to` renders its own `<form>` element and cannot be nested inside another `<form>`. Move it outside of the enclosing `<form>`.")

    assertOffenses(dedent`
      <%= form_with model: @mission do |form| %>
        <%= button_to mission_path(@mission), method: :delete do %>Delete<% end %>
      <% end %>
    `)
  })

  test("passes for block button_to inside a custom block helper", () => {
    assertNoOffenses(dedent`
      <%= ui_tooltip "a" do %>
        <%= button_to "/a", method: :delete do %>A<% end %>
      <% end %>
    `)
  })

  test("fails for block button_to inside a custom block helper inside form_with", () => {
    expectOffense("`button_to` renders its own `<form>` element and cannot be nested inside another `<form>`. Move it outside of the enclosing `<form>`.")

    assertOffenses(dedent`
      <%= form_with model: @mission do |form| %>
        <%= ui_tooltip "a" do %>
          <%= button_to "/a", method: :delete do %>A<% end %>
        <% end %>
      <% end %>
    `)
  })

  test("passes for multiple block button_to calls inside sibling custom block helpers", () => {
    assertNoOffenses(dedent`
      <%= ui_tooltip "a" do %>
        <%= button_to "/a", method: :delete do %>A<% end %>
      <% end %>

      <%= ui_tooltip "b" do %>
        <%= button_to "/b", method: :delete do %>B<% end %>
      <% end %>
    `)
  })

  test("fails for button_to inside a form element", () => {
    expectOffense("`button_to` renders its own `<form>` element and cannot be nested inside another `<form>`. Move it outside of the enclosing `<form>`.")

    assertOffenses(dedent`
      <form action="/missions" method="post">
        <%= button_to "Delete", mission_path(@mission), method: :delete %>
      </form>
    `)
  })

  test("fails for a form element inside form_with", () => {
    expectOffense("Nested `<form>` elements are not allowed. Move the inner `<form>` outside of the enclosing `<form>`, or associate its controls using the `form` attribute.")

    assertOffenses(dedent`
      <%= form_with model: @user do |form| %>
        <form><input type="text" name="nested"></form>
      <% end %>
    `)
  })

  test("fails for form_tag inside form_with", () => {
    expectOffense("`form_tag` renders its own `<form>` element and cannot be nested inside another `<form>`. Move it outside of the enclosing `<form>`.")

    assertOffenses(dedent`
      <%= form_with model: @user do |form| %>
        <%= form_tag "/search" do %>
          <%= submit_tag "Search" %>
        <% end %>
      <% end %>
    `)
  })

  test("passes for sibling form_tag blocks", () => {
    assertNoOffenses(dedent`
      <%= form_tag "/search" do %>
        <%= submit_tag "Search" %>
      <% end %>
      <%= form_tag "/filter" do %>
        <%= submit_tag "Filter" %>
      <% end %>
    `)
  })

  test("fails for form_tag nested inside form_tag", () => {
    expectOffense("`form_tag` renders its own `<form>` element and cannot be nested inside another `<form>`. Move it outside of the enclosing `<form>`.")

    assertOffenses(dedent`
      <%= form_tag "/search" do %>
        <%= form_tag "/filter" do %>
          <%= submit_tag "Filter" %>
        <% end %>
      <% end %>
    `)
  })

  test("fails for button_to inside form_tag", () => {
    expectOffense("`button_to` renders its own `<form>` element and cannot be nested inside another `<form>`. Move it outside of the enclosing `<form>`.")

    assertOffenses(dedent`
      <%= form_tag "/missions" do %>
        <%= submit_tag "Update" %>
        <%= button_to "Delete", mission_path(@mission), method: :delete %>
      <% end %>
    `)
  })

  test("fails for a form element inside form_tag", () => {
    expectOffense("Nested `<form>` elements are not allowed. Move the inner `<form>` outside of the enclosing `<form>`, or associate its controls using the `form` attribute.")

    assertOffenses(dedent`
      <%= form_tag "/search" do %>
        <form><input type="text" name="nested"></form>
      <% end %>
    `)
  })

  test("fails for form_tag nested inside a form element", () => {
    expectOffense("`form_tag` renders its own `<form>` element and cannot be nested inside another `<form>`. Move it outside of the enclosing `<form>`.")

    assertOffenses(dedent`
      <form action="/missions" method="post">
        <%= form_tag "/search" do %>
          <%= submit_tag "Search" %>
        <% end %>
      </form>
    `)
  })

  test("fails for form_for nested inside a form element", () => {
    expectOffense("`form_for` renders its own `<form>` element and cannot be nested inside another `<form>`. Move it outside of the enclosing `<form>`.")

    assertOffenses(dedent`
      <form action="/users" method="post">
        <%= form_for @user do |form| %>
          <%= form.submit %>
        <% end %>
      </form>
    `)
  })

  test("passes for helper calls that are not form helpers inside a form", () => {
    assertNoOffenses(dedent`
      <form action="/search">
        <%= text_field_tag :query %>
        <%= link_to "Cancel", root_path %>
      </form>
    `)
  })

  test("passes for escaped ERB form helper inside a form", () => {
    assertNoOffenses(dedent`
      <form action="/examples">
        <%%= button_to "Delete", mission_path(@mission), method: :delete %>
      </form>
    `)
  })

  test("reports the nested form location", () => {
    expectOffense("Nested `<form>` elements are not allowed. Move the inner `<form>` outside of the enclosing `<form>`, or associate its controls using the `form` attribute.", [1, 12])

    assertOffenses(dedent`
      <form><div><form></form></div></form>
    `)
  })

  describe("across call sites", () => {
    const partial = "app/views/shared/_fields.html.erb"

    test("fails when every call site renders the file inside a form", () => {
      expectOffense("Nested `<form>` elements are not allowed. Every call site renders this file inside a `<form>`, so associate its controls using the `form` attribute instead.")

      assertOffenses(`<form action="/inner"></form>`, renderedFrom(partial, ["html", "body", "form"]))
    })

    test("fails when only some call sites render the file inside a form", () => {
      expectOffense("Nested `<form>` elements are not allowed. At least one call site renders this file inside a `<form>`.")

      assertOffenses(`<form action="/inner"></form>`, renderedFrom(partial, ["html", "body", "form"], ["html", "body", "div"]))
    })

    test("passes when no call site renders the file inside a form", () => {
      assertNoOffenses(`<form action="/inner"></form>`, renderedFrom(partial, ["html", "body", "div"]))
    })

    test("passes when nothing renders the file", () => {
      assertNoOffenses(`<form action="/inner"></form>`, renderedFromNowhere(partial))
    })

    test("fails for a form helper rendered inside a form", () => {
      expectOffense("`form_tag` renders its own `<form>` element and cannot be nested inside another `<form>`. Every call site renders this file inside a `<form>`.")

      assertOffenses(`<%= form_tag "/inner" do %><% end %>`, renderedFrom(partial, ["html", "body", "form"]))
    })
  })
})
