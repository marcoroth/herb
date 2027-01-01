import dedent from "dedent"
import { describe, test } from "vitest"

import { ActionViewNoSilentHelperRule } from "../../src/rules/actionview-no-silent-helper.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectError, assertOffenses } = createLinterTest(ActionViewNoSilentHelperRule)

describe("ActionViewNoSilentHelperRule", () => {
  test("output tag with link_to is allowed", () => {
    expectNoOffenses(dedent`
      <%= link_to "Home", root_path %>
    `)
  })

  test("output tag with link_to in conditional is allowed", () => {
    expectNoOffenses(dedent`
      <% if admin? %>
        <%= link_to "Admin", admin_path %>
      <% end %>
    `)
  })

  test("output tag with link_to in loop is allowed", () => {
    expectNoOffenses(dedent`
      <% ["Herb", "Home"].each do %>
        <%= link_to it, home_path %>
      <% end %>
    `)
  })

  test("output tag with form_with is allowed", () => {
    expectNoOffenses(dedent`
      <%= form_with model: @user do |f| %>
        <%= f.text_field :name %>
      <% end %>
    `)
  })

  test("output tag with button_to is allowed", () => {
    expectNoOffenses(dedent`
      <%= button_to "Delete", user_path(@user), method: :delete %>
    `)
  })

  test("output tag with content_tag is allowed", () => {
    expectNoOffenses(dedent`
      <%= content_tag :div, "Hello", class: "greeting" %>
    `)
  })

  test("regular HTML elements are allowed", () => {
    expectNoOffenses(dedent`
      <div class="container">
        <p>Hello</p>
      </div>
    `)
  })

  test("silent ERB statements are allowed", () => {
    expectNoOffenses(dedent`
      <% if true %>
        <p>Hello</p>
      <% end %>
    `)
  })

  test("silent tag with link_to is not allowed", () => {
    expectError("Avoid using `<% %>` with `link_to`. Use `<%= %>` to ensure the helper's output is rendered.")

    assertOffenses(dedent`
      <% link_to "Home", root_path %>
    `)
  })

  test("silent tag with content_tag is not allowed", () => {
    expectError("Avoid using `<% %>` with `content_tag`. Use `<%= %>` to ensure the helper's output is rendered.")

    assertOffenses(dedent`
      <% content_tag :div, "Hello", class: "greeting" %>
    `)
  })

  test("silent tag with turbo_frame_tag is not allowed", () => {
    expectError("Avoid using `<% %>` with `turbo_frame_tag`. Use `<%= %>` to ensure the helper's output is rendered.")

    assertOffenses(dedent`
      <% turbo_frame_tag "test" %>
    `)
  })

  test("trimmed silent tag with link_to is not allowed", () => {
    expectError("Avoid using `<%- %>` with `link_to`. Use `<%= %>` to ensure the helper's output is rendered.")

    assertOffenses(dedent`
      <%- link_to "Home", root_path %>
    `)
  })

  test("escaped ERB output tag with tag.div is allowed", () => {
    expectNoOffenses(dedent`
      <%%= tag.div(content) %>
    `)
  })

  test("escaped ERB tag with link_to is allowed", () => {
    expectNoOffenses(dedent`
      <%%= link_to "Home", root_path %>
    `)
  })

  test("escaped ERB output tag with tag.div and content is allowed", () => {
    expectNoOffenses(dedent`
      <%%= tag.div("Hello", class: "greeting") %>
    `)
  })

  test.fails("escaped ERB output tag with tag.div block is allowed", () => {
    expectNoOffenses(dedent`
      <%%= tag.div do %>
        <p>Hello</p>
      <% end %>
    `)
  })

  test("silent tag with tag.div is not allowed", () => {
    expectError("Avoid using `<% %>` with `tag`. Use `<%= %>` to ensure the helper's output is rendered.")

    assertOffenses(dedent`
      <% tag.div "Hello" %>
    `)
  })

  test("silent tag with tag.div inside conditional is not allowed", () => {
    expectError("Avoid using `<% %>` with `tag`. Use `<%= %>` to ensure the helper's output is rendered.")

    assertOffenses(dedent`
      <% if true %>
        <% tag.div "Hello" %>
      <% end %>
    `)
  })

  test("silent tag with postfix conditional is not allowed", () => {
    expectError("Avoid using `<% %>` with `link_to`. Use `<%= %>` to ensure the helper's output is rendered.")

    assertOffenses(dedent`
      <% link_to "Home", root_path if show_link %>
    `)
  })

  test("output tag with postfix conditional is allowed", () => {
    expectNoOffenses(dedent`
      <%= link_to "Home", root_path if show_link %>
    `)
  })

  test("output tag with link_to inside conditional is allowed", () => {
    expectNoOffenses(dedent`
      <% if true %>
        <%= link_to "Foo", foo_path %>
      <% end %>
    `)
  })

  test("output tag with link_to inside loop is allowed", () => {
    expectNoOffenses(dedent`
      <% ["Home", "About"].each do |label| %>
        <%= link_to label, root_path %>
      <% end %>
    `)
  })

  test("output tag with hidden_field_tag inside each loop is allowed", () => {
    expectNoOffenses(dedent`
      <% data.each do |key, value| %>
        <%= hidden_field_tag "form[#{key}]" %>
      <% end %>
    `)
  })

  test("output tag with helpers inside content_for block is allowed", () => {
    expectNoOffenses(dedent`
      <% content_for :mobile_header do %>
        <%= link_to :back, { class: "size-12 block mt-6" } do %>
          <%= image_tag "icons/back.svg", alt: "Back icon", class: "size-6" %>
        <% end %>
        <h1 class="block font-bold text-lg">
          Editing a <%= model.class.name %>
        </h1>
        <span class="block size-12">&nbsp;</span>
      <% end %>
    `)
  })

  test("output tag with helpers inside nested each loop with conditional is allowed", () => {
    expectNoOffenses(dedent`
      <tbody>
        <% projects.each do |project| %>
          <tr>
            <td><a href="<%= project.github_url %>"><%= project.label %></a></td>

            <td>
              <a href="<%= project.version_badge_url %>">
                <%= image_tag project.version_badge_image_url, alt: "#{project.label} on rubygems" %>
              </a>
            </td>

            <td>
              <% if project.ci? %>
                <a href="<%= project.ci_badge_url %>">
                  <%= image_tag project.ci_badge_image_url, alt: "#{project.label} CI status" %>
                </a>
              <% end %>
            </td>
          </tr>
        <% end %>
      </tbody>
    `)
  })

  test("output tag with helpers inside nested conditional with block is allowed", () => {
    expectNoOffenses(dedent`
      <% if @topic.talks_count.to_i > 8 %>
        <%= link_to talks_gem_path(gem_name: @gem.gem_name), class: "link text-primary flex items-center gap-1" do %>
          View all <%= @topic.talks_count %> talks
          <%= fa("arrow-right", size: :xs) %>
        <% end %>
      <% end %>
    `)
  })

  test("output tag with link_to inside times loop is allowed", () => {
    expectNoOffenses(dedent`
      <% 3.times do %>
        <%= link_to("Foo", foo_path) %>
      <% end %>
    `)
  })

  test("output tag with link_to inside each loop in list is allowed", () => {
    expectNoOffenses(dedent`
      <ul>
        <% @stickers.each do |sticker| %>
          <li>
            <%= link_to sticker %>
          </li>
        <% end %>
      </ul>
    `)
  })

  test("output tag with helpers inside each_with_index loop with nested blocks and conditional is allowed", () => {
    expectNoOffenses(dedent`
      <div class="w-full max-w-2xl mx-auto px-5">
        <% @page.records.each_with_index do |byte, index| %>
          <%= link_to byte_path(byte), class: "block group py-3" do %>
            <div class="flex gap-3">
              <%= image_tag byte.episode.podcast.artwork_url, alt: "", class: "size-11 rounded-lg" %>
              <div class="flex-1 min-w-0">
                <p class="text-base text-neutral-500 truncate"><%= byte.episode.podcast.name %></p>
                <h2 class="mt-0.5 font-semibold"><%= byte.title %></h2>
                <p class="mt-1 text-base text-neutral-600"><%= byte.subtitle %></p>
              </div>
            </div>
          <% end %>

          <% unless index == @page.records.size - 1 %>
            <hr class="border-neutral-950/5">
          <% end %>
        <% end %>
      </div>
    `)
  })

  test("silent tag assigning a helper to a local variable is allowed", () => {
    expectNoOffenses(dedent`
      <% link = link_to "Home", root_path %>

      <%= link %>
    `)
  })

  test("silent tag assigning a captured render to a local variable is allowed", () => {
    expectNoOffenses(dedent`
      <% actions = capture { render "profiles/actions", user: user } %>

      <% if actions.strip.present? %>
        <%= actions %>
      <% end %>
    `)
  })

  test("silent tag passing a helper as an argument is allowed", () => {
    expectNoOffenses(dedent`
      <% collect(link_to("Home", root_path)) %>
    `)
  })

  test("silent tag pushing a helper onto a collection is allowed", () => {
    expectNoOffenses(dedent`
      <% links << link_to("Home", root_path) %>
    `)
  })

  test("silent tag assigning a helper to an instance variable is allowed", () => {
    expectNoOffenses(dedent`
      <% @link = link_to "Home", root_path %>
    `)
  })

  test("silent tag with slot setter taking a helper in a brace block is allowed", () => {
    expectNoOffenses(dedent`
      <%= render CardComponent.new do |card| %>
        <% card.with_header { tag.h3("Title") } %>
      <% end %>
    `)
  })

  test("silent tag with slot setter taking a helper in a do/end block is allowed", () => {
    expectNoOffenses(dedent`
      <%= render CardComponent.new do |card| %>
        <% card.with_header do %>
          <%= tag.h3("Title") %>
        <% end %>
      <% end %>
    `)
  })

  test("silent tag with slot setter taking a helper as an argument is allowed", () => {
    expectNoOffenses(dedent`
      <%= render CardComponent.new do |card| %>
        <% card.with_footer(link_to("Home", root_path)) %>
      <% end %>
    `)
  })

  test("silent tag with slot setter on a helper block local is allowed", () => {
    expectNoOffenses(dedent`
      <%= card_component do |card| %>
        <% card.with_header { tag.h3("Title") } %>
      <% end %>
    `)
  })

  test("silent tag with helper inside a conditional else branch is not allowed", () => {
    expectError("Avoid using `<% %>` with `link_to`. Use `<%= %>` to ensure the helper's output is rendered.")

    assertOffenses(dedent`
      <% if admin? then admin_path else link_to "Home", root_path end %>
    `)
  })

  test("silent tag with helper inside an unless else branch is not allowed", () => {
    expectError("Avoid using `<% %>` with `link_to`. Use `<%= %>` to ensure the helper's output is rendered.")

    assertOffenses(dedent`
      <% unless admin? then admin_path else link_to "Home", root_path end %>
    `)
  })

  test("silent tag with parenthesized helper is not allowed", () => {
    expectError("Avoid using `<% %>` with `link_to`. Use `<%= %>` to ensure the helper's output is rendered.")

    assertOffenses(dedent`
      <% (link_to "Home", root_path) %>
    `)
  })

  test("silent tag with helper on the right side of an or is not allowed", () => {
    expectError("Avoid using `<% %>` with `link_to`. Use `<%= %>` to ensure the helper's output is rendered.")

    assertOffenses(dedent`
      <% show_link || link_to("Home", root_path) %>
    `)
  })

  describe("used values", () => {
    const helperError = (helper: string) => `Avoid using \`<% %>\` with \`${helper}\`. Use \`<%= %>\` to ensure the helper's output is rendered.`

    test("silent tag with a helper as the return value of a block with a used result is allowed", () => {
      expectNoOffenses(dedent`
        <% items_html = @records.map do |record| %>
          <% render ItemComponent.new(record) %>
        <% end.join %>
        <% links = pages.map do |page| %>
          <% link_to page.title, page_path(page) if page.visible? %>
        <% end %>
        <%= turbo_stream.append(:list, items_html) %>
      `)
    })

    test("silent tag with a helper in the branches of an assigned conditional is allowed", () => {
      expectNoOffenses(dedent`
        <% link = if admin? %>
          <% link_to "Admin", admin_path %>
        <% else %>
          <% tag.span "Home" %>
        <% end %>
        <%= link %>
      `)
    })

    test("silent tag with a helper in a block with an unused result is not allowed", () => {
      expectError(helperError("link_to"))
      expectError(helperError("link_to"))

      assertOffenses(dedent`
        <%= card_component do %>
          <% link_to "Home", root_path %>
        <% end %>
        <% links = pages.each do |page| %>
          <% link_to page.title, page_path(page) %>
        <% end %>
      `)
    })

    test("silent tag with a helper that isn't last in its block is not allowed", () => {
      expectError(helperError("link_to"))

      assertOffenses(dedent`
        <% links = pages.map do |page| %>
          <% link_to page.title, page_path(page) %>
          <% tag.span page.title %>
        <% end %>
      `)
    })

    test("silent tag with a helper followed by text in an assigned capture is not allowed", () => {
      expectError(helperError("link_to"))

      assertOffenses(dedent`
        <% actions = capture do %>
          <% link_to "Home", root_path %>
          <hr>
        <% end %>
      `)
    })
  })
})
