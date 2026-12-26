import { describe, test, beforeAll } from "vitest"
import dedent from "dedent"

import { Herb } from "@herb-tools/node-wasm"

import { expectPrintRoundTrip } from "./helpers/printer-test-helpers.js"


describe("Round-trip Parser Accuracy Tests", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  test("ERB Content Tags", () => {
    expectPrintRoundTrip('<%= @user %>')
    expectPrintRoundTrip('<%= @user.name %>')
    expectPrintRoundTrip('<%= "Hello World" %>')
    expectPrintRoundTrip('<%=   @user   %>')
    expectPrintRoundTrip('<%=@user%>')

    expectPrintRoundTrip('<div><%= @name %></div>')
    expectPrintRoundTrip('Hello <%= @name %>!')
    expectPrintRoundTrip('<%= @first %> <%= @last %>')
  })

  test("ERB Control Flow", () => {
    expectPrintRoundTrip('<% if @user %><% end %>')
    expectPrintRoundTrip('<% if @user %>Hello<% end %>')
    expectPrintRoundTrip('<% if @user %>Hello<% else %>Goodbye<% end %>')

    expectPrintRoundTrip('<% @items.each do |item| %><% end %>')
    expectPrintRoundTrip('<% for i in 1..10 %><% end %>')
    expectPrintRoundTrip('<% while @condition %><% end %>')
    expectPrintRoundTrip('<% unless @condition %><% end %>')
  })

  test("Complex ERB Templates", () => {
    expectPrintRoundTrip(dedent`
      <div>
        <% if @user %>
          <h1>Hello <%= @user.name %>!</h1>
          <% if @user.admin? %>
            <p>You are an admin</p>
          <% end %>
        <% else %>
          <p>Please log in</p>
        <% end %>
      </div>
    `)

    expectPrintRoundTrip(dedent`
      <ul>
        <% @items.each do |item| %>
          <li><%= item.name %> - <%= item.price %></li>
        <% end %>
      </ul>
    `)

    expectPrintRoundTrip(dedent`
      <form>
        <% @fields.each do |field| %>
          <div class="field">
            <label><%= field.label %></label>
            <input type="<%= field.type %>" name="<%= field.name %>" value="<%= field.value %>">
          </div>
        <% end %>
      </form>
    `)
  })

  test("Mixed Content Edge Cases", () => {
    expectPrintRoundTrip('<div><!-- Comment --><%= @content %></div>')
    expectPrintRoundTrip('<script><%= raw @js_code %></script>')
    expectPrintRoundTrip('<style><%= @css_rules %></style>')

    expectPrintRoundTrip('<div data-value="<%= @value %>">Content</div>')

    expectPrintRoundTrip('<div <%= key %>="<%= @value %>">Content</div>')
    expectPrintRoundTrip('<div <%= key %>=     "<%= @value %>">Content</div>')
    expectPrintRoundTrip('<div data-<%= key %>-value="<%= @value %>">Content</div>')
    expectPrintRoundTrip('<div data-<%= key %>-value    =     "<%= @value %>">Content</div>')
    expectPrintRoundTrip('<div <%= key %>-value    =     "<%= @value %>">Content</div>')
    expectPrintRoundTrip('<div <%= key %>    =     "<%= @value %>">Content</div>')

    expectPrintRoundTrip('<%# This is a comment %>')
    expectPrintRoundTrip('<div><%# Hidden comment %><%= @visible %></div>')
  })

  test("Whitespace and ERB", () => {
    expectPrintRoundTrip('<% if true -%>\n  Content\n<% end -%>')
    expectPrintRoundTrip('<%- @content -%>')
    expectPrintRoundTrip('<%= @content -%>\n<%= @more -%>')

    expectPrintRoundTrip(dedent`
      <div>
        <%  if @condition  %>
          Content
        <%  end  %>
      </div>
    `)
  })

  test("Conditional Open Tags", () => {
    expectPrintRoundTrip(dedent`
      <% if @condition %>
        <div class="a">
      <% else %>
        <div class="b">
      <% end %>
        Content
      </div>
    `)

    expectPrintRoundTrip(dedent`
      <% if @type == :primary %>
        <button class="btn-primary">
      <% elsif @type == :secondary %>
        <button class="btn-secondary">
      <% else %>
        <button class="btn-default">
      <% end %>
        Click me
      </button>
    `)

    expectPrintRoundTrip(dedent`
      <% unless @minimal %>
        <div class="full-wrapper">
      <% else %>
        <div class="minimal-wrapper">
      <% end %>
        <p>Content</p>
      </div>
    `)

    expectPrintRoundTrip(dedent`
      <% if @highlighted %>
        <span class="<%= @highlight_class %>" data-id="<%= @id %>">
      <% else %>
        <span class="normal">
      <% end %>
        Text content
      </span>
    `)

    expectPrintRoundTrip(dedent`
      <% if @card_style == :fancy %>
        <div class="card fancy">
      <% else %>
        <div class="card simple">
      <% end %>
        <h2><%= @title %></h2>
        <p><%= @description %></p>
      </div>
    `)

    expectPrintRoundTrip(dedent`
      <% if @expanded_header %>
        <header class="expanded">
      <% else %>
        <header class="collapsed">
      <% end %>
        Header
      </header>
      <% if @expanded_footer %>
        <footer class="expanded">
      <% else %>
        <footer class="collapsed">
      <% end %>
        Footer
      </footer>
    `)

    expectPrintRoundTrip(dedent`
      <%= form_with model: @user do |f| %>
        <% if @inline %>
          <div class="inline-form">
        <% else %>
          <div class="stacked-form">
        <% end %>
          <%= f.text_field :name %>
        </div>
      <% end %>
    `)
  })

  test("Real-world Template Patterns", () => {
    expectPrintRoundTrip(dedent`
      <!DOCTYPE html>
      <html>
      <head>
        <title><%= @title %></title>
        <%= csrf_meta_tags %>
      </head>
      <body>
        <header>
          <% if user_signed_in? %>
            Welcome <%= current_user.name %>!
          <% else %>
            <%= link_to "Sign In", new_user_session_path %>
          <% end %>
        </header>

        <main>
          <%= yield %></main>
      </body>
      </html>
    `)

    expectPrintRoundTrip(dedent`
      <div class="card">
        <h3><%= item.title %></h3>
        <p><%= truncate(item.description, length: 100) %></p>

        <% if item.image.present? %>
          <%= image_tag item.image, alt: item.title %>
        <% end %>

        <div class="actions">
          <%= link_to "View", item_path(item), class: "btn btn-primary" %>
          <% if can? :edit, item %>
            <%= link_to "Edit", edit_item_path(item), class: "btn btn-secondary" %>
          <% end %>
        </div>
      </div>
    `)
  })

  test("ActionView Tag Helpers", () => {
    expectPrintRoundTrip(dedent`
      <%= tag.div(
        data: {
          controller: "hello",
          action: "click->hello#greet"
        }
      ) do %>
        <div>Hello</div>
      <% end %>
    `, true, { action_view_helpers: true })
  })

  test("ActionView Tag Helpers with inline content", () => {
    expectPrintRoundTrip('<%= tag.div("Hello", title: "a") %>', true, { action_view_helpers: true })
    expectPrintRoundTrip('<%= tag.div(@name) %>', true, { action_view_helpers: true })
    expectPrintRoundTrip('<%= tag.div { "Hello" } %>', true, { action_view_helpers: true })
    expectPrintRoundTrip('<%= link_to "Home", "/" %>', true, { action_view_helpers: true })
    expectPrintRoundTrip('<%= tag.div do %><%= tag.p("Hello") %><% end %>', true, { action_view_helpers: true })
  })

  test("ERB Render Nodes", () => {
    expectPrintRoundTrip('<%= render "card" %>', true, { render_nodes: true })
    expectPrintRoundTrip('<%= render partial: "card" %>', true, { render_nodes: true })
    expectPrintRoundTrip('<%= render partial: "card", locals: { title: @title } %>', true, { render_nodes: true })
    expectPrintRoundTrip('<%= render "card", title: @title, body: "Hello" %>', true, { render_nodes: true })
    expectPrintRoundTrip('<%= render partial: "product", collection: @products %>', true, { render_nodes: true })
    expectPrintRoundTrip('<%= render partial: "product", collection: @products, as: :item %>', true, { render_nodes: true })
    expectPrintRoundTrip('<%= render @product %>', true, { render_nodes: true })
    expectPrintRoundTrip('<%= render layout: "wrapper" %>', false, { render_nodes: true })
  })
})
