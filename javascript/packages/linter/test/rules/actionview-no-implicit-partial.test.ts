import dedent from "dedent"
import { describe, test, expect } from "vitest"
import { Herb } from "@herb-tools/node-wasm"
import { Config } from "@herb-tools/config"
import { Linter } from "../../src/linter.js"

import { ActionViewNoImplicitPartialRule } from "../../src/rules/actionview-no-implicit-partial.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectInfo, assertOffenses } = createLinterTest(ActionViewNoImplicitPartialRule)

function message(object: string): string {
  return `Rails derives the partial from \`to_partial_path\` on \`${object}\` when the template renders, so the template this renders is not named in this \`<%= render %>\` call. Name it explicitly with \`<%= render partial: "...", object: @post %>\` for a single record or \`<%= render partial: "...", collection: @posts %>\` for many, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.`
}

describe("actionview-no-implicit-partial", () => {
  test("flags a collection render that infers the partial", () => {
    expectInfo(message("@products"))

    assertOffenses(`<%= render @products %>`)
  })

  test("reports the offense on the object", () => {
    expectInfo(message("@products"), [1, 11])

    assertOffenses(`<%= render @products %>`)
  })

  test("flags a single object render", () => {
    expectInfo(message("@product"))

    assertOffenses(`<%= render @product %>`)
  })

  test("flags a local used as the object", () => {
    expectInfo(message("product"))

    assertOffenses(`<%= render product %>`)
  })

  test("flags a method call used as the object", () => {
    expectInfo(message("current_user.notifications"))

    assertOffenses(`<%= render current_user.notifications %>`)
  })

  test("flags an implicit render inside markup", () => {
    expectInfo(message("@products"))

    assertOffenses(dedent`
      <ul class="list">
        <%= render @products %>
      </ul>
    `)
  })

  test("does not flag an object render that names the partial", () => {
    expectNoOffenses(`<%= render @products, partial: "product" %>`)
  })

  test("does not flag the keyword form", () => {
    expectNoOffenses(`<%= render partial: "product", collection: @products %>`)
  })

  test("does not flag the keyword form with as:", () => {
    expectNoOffenses(`<%= render partial: "product", collection: @products, as: :item %>`)
  })

  test("does not flag a literal partial path", () => {
    expectNoOffenses(`<%= render "products/product" %>`)
  })

  test("does not flag an unqualified literal path", () => {
    expectNoOffenses(`<%= render "product" %>`)
  })

  test("does not flag an interpolated path", () => {
    expectNoOffenses('<%= render "products/#{kind}" %>')
  })

  test("does not flag a dynamic path named with partial:", () => {
    expectNoOffenses(`<%= render partial: partial_name %>`)
  })

  test("does not flag a ViewComponent render", () => {
    expectNoOffenses(`<%= render FlashComponent.new(flash: flash) %>`)
  })

  test("does not flag a namespaced component render", () => {
    expectNoOffenses(`<%= render Primer::Alpha::Banner.new(type: :warning) %>`)
  })

  test("does not flag a component render with a chained call", () => {
    expectNoOffenses(`<%= render Primer::Beta::Flash.new(scheme: :danger).with_content("x") %>`)
  })

  test("does not flag a component render without arguments", () => {
    expectNoOffenses(`<%= render LoadingSpinner::Component.new %>`)
  })

  test("does not flag a silent render, which actionview-no-silent-render owns", () => {
    expectNoOffenses(`<% render @products %>`)
  })

  test("does not flag a trimmed silent render", () => {
    expectNoOffenses(`<%- render @products %>`)
  })

  test("does not flag a template render", () => {
    expectNoOffenses(`<%= render template: "layouts/base" %>`)
  })

  test("does not flag a literal path with locals", () => {
    expectNoOffenses(`<%= render "products/product", product: @product %>`)
  })

  test("does not flag a component built by a factory helper", () => {
    expectNoOffenses(`<%= render component("ui/modal").new(title: "Hi") %>`)
  })

  test("does not flag a component built from a method receiver", () => {
    expectNoOffenses(`<%= render current_component.new(title: "SEO") %>`)
  })

  test("does not flag a component built from an instance variable", () => {
    expectNoOffenses(`<%= render @layout.new(facet_field: @facet_field) %>`)
  })

  test("does not flag a ternary between literal partial names", () => {
    expectNoOffenses(`<%= render card_view? ? "card_view" : "table_view" %>`)
  })

  test("does not flag a component collection", () => {
    expectNoOffenses(`<%= render view_config.document_component.with_collection(@presenters, counter_offset: 0) %>`)
  })

  test("does not flag a render that passes a block", () => {
    expectNoOffenses(`<%= render card do %>content<% end %>`)
  })

  test("does not flag a render that passes a brace block", () => {
    expectNoOffenses(`<%= render(card) { "content" } %>`)
  })

  test("does not flag a render that forwards a block", () => {
    expectNoOffenses(`<%= render(card, &block) %>`)
  })

  test("does not flag a render inside a component template", () => {
    expectNoOffenses(`<%= render card %>`, { fileName: "app/components/card_list_component.html.erb" })
  })

  test("does not flag a component template relative to a nested configuration root", () => {
    const config = Config.fromObject({ framework: "actionview" }, { projectPath: "/project/app/components" })
    const linter = new Linter(Herb, [ActionViewNoImplicitPartialRule], config)

    expect(linter.lint(`<%= render card %>`, { fileName: "card.html.erb" }).offenses).toHaveLength(0)
  })

  test("does not flag a render inside a nested component template on Windows", () => {
    expectNoOffenses(`<%= render @row %>`, { fileName: "C:\\app\\app\\components\\table\\table_component.html.erb" })
  })

  test("does not flag a local assigned from a component constructor", () => {
    expectNoOffenses(dedent`
      <% card = CardComponent.new %>
      <%= render card %>
    `)
  })

  test("does not flag a local assigned from a namespaced component constructor", () => {
    expectNoOffenses(dedent`
      <% navbar = Shared::Navbar::Component.new(user: current_user) %>
      <%= render(navbar) %>
    `)
  })

  test("does not flag a component local rendered after other code", () => {
    expectNoOffenses(dedent`
      <% card = CardComponent.new(post: @post) %>
      <div id="<%= card.dom_id %>">
        <% if card.render? %>
          <%= render card %>
        <% end %>
      </div>
    `)
  })

  test("does not flag a component local assigned inside a loop", () => {
    expectNoOffenses(dedent`
      <% @posts.each do |post| %>
        <% card = CardComponent.new(post: post) %>
        <%= render card %>
      <% end %>
    `)
  })

  test("flags a local assigned from a record constructor", () => {
    expectInfo(message("post"))

    assertOffenses(dedent`
      <% post = Post.new %>
      <%= render post %>
    `)
  })

  test("flags a component local that is also assigned a record", () => {
    expectInfo(message("card"))

    assertOffenses(dedent`
      <% card = CardComponent.new %>
      <% card = @product %>
      <%= render card %>
    `)
  })

  test("flags a component local that is assigned a record in a conditional", () => {
    expectInfo(message("card"))

    assertOffenses(dedent`
      <% card = CardComponent.new %>
      <% if show_product? %>
        <% card = @product %>
      <% end %>
      <%= render card %>
    `)
  })

  test("flags a component local whose name is also a block argument", () => {
    expectInfo(message("card"))
    expectInfo(message("card"))

    assertOffenses(dedent`
      <% card = CardComponent.new %>
      <%= render card %>
      <% @cards.each do |card| %>
        <%= render card %>
      <% end %>
    `)
  })

  test("flags a local only assigned through multiple assignment", () => {
    expectInfo(message("card"))

    assertOffenses(dedent`
      <% card, other = CardComponent.new, nil %>
      <%= render card %>
    `)
  })

  test("does not flag a component local assigned after another statement in the same tag", () => {
    expectNoOffenses(dedent`
      <%
        title = "Cards"
        card = CardComponent.new(title: title)
      %>
      <%= render card %>
    `)
  })

  test("flags a component local reassigned in the same tag", () => {
    expectInfo(message("card"))

    assertOffenses(dedent`
      <% card = CardComponent.new; card = @product %>
      <%= render card %>
    `)
  })

  test("flags a component local assigned with a modifier condition", () => {
    expectInfo(message("card"))

    assertOffenses(dedent`
      <% card = CardComponent.new if show_component? %>
      <%= render card %>
    `)
  })

  test("flags a component local assigned in only one branch", () => {
    expectInfo(message("card"))

    assertOffenses(dedent`
      <% if show_component? %>
        <% card = CardComponent.new %>
      <% end %>
      <%= render card %>
    `)
  })

  test("does not flag a component local rendered in the branch that assigns it", () => {
    expectNoOffenses(dedent`
      <% if show_component? %>
        <% card = CardComponent.new %>
        <%= render card %>
      <% end %>
    `)
  })

  test("does not flag a component local assigned in every branch", () => {
    expectNoOffenses(dedent`
      <% if compact? %>
        <% card = CompactCardComponent.new %>
      <% elsif wide? %>
        <% card = WideCardComponent.new %>
      <% else %>
        <% card = CardComponent.new %>
      <% end %>
      <%= render card %>
    `)
  })

  test("does not flag a component local assigned in a condition", () => {
    expectNoOffenses(dedent`
      <% if (card = CardComponent.new).render? %>
        <%= render card %>
      <% end %>
    `)
  })

  test("flags a component local assigned in a block and rendered after it", () => {
    expectInfo(message("card"))

    assertOffenses(dedent`
      <% @posts.each do |post| %>
        <% card = CardComponent.new(post: post) %>
      <% end %>
      <%= render card %>
    `)
  })

  test("flags a method called on a component local", () => {
    expectInfo(message("card.post"))

    assertOffenses(dedent`
      <% card = CardComponent.new %>
      <%= render card.post %>
    `)
  })

  test("flags a component local assigned in a safe navigation argument", () => {
    expectInfo(message("card"))

    assertOffenses(dedent`
      <% helper&.accept(card = CardComponent.new) %>
      <%= render card %>
    `)
  })

  test("does not flag a component local assigned in a call argument", () => {
    expectNoOffenses(dedent`
      <% helper.accept(card = CardComponent.new) %>
      <%= render card %>
    `)
  })

  test("flags a component local assigned in a `when` condition", () => {
    expectInfo(message("card"))

    assertOffenses(dedent`
      <% case %>
      <% when ready?, (card = CardComponent.new) %>
        <%= render card %>
      <% end %>
    `)
  })

  test("does not flag a component local assigned in every `case` branch", () => {
    expectNoOffenses(dedent`
      <% case size %>
      <% when :small %>
        <% card = CompactCardComponent.new %>
      <% else %>
        <% card = CardComponent.new %>
      <% end %>
      <%= render card %>
    `)
  })

  test("flags a component local rendered in a `rescue` clause", () => {
    expectInfo(message("card"))

    assertOffenses(dedent`
      <% begin %>
        <% card = CardComponent.new %>
      <% rescue %>
        <%= render card %>
      <% end %>
    `)
  })

  test("flags a component local rendered in an `ensure` clause", () => {
    expectInfo(message("card"))

    assertOffenses(dedent`
      <% begin %>
        <% card = CardComponent.new %>
      <% ensure %>
        <%= render card %>
      <% end %>
    `)
  })

  test("does not flag a component local assigned in a loop condition", () => {
    expectNoOffenses(dedent`
      <% while (card = CardComponent.new).render? %>
      <% end %>
      <%= render card %>
    `)
  })

  test("flags a component local assigned in a loop condition that can break first", () => {
    expectInfo(message("card"))

    assertOffenses(dedent`
      <% while (stop? ? break : (card = CardComponent.new)).render? %>
      <% end %>
      <%= render card %>
    `)
  })

  test("does not flag a component local rendered in a loop whose condition can break", () => {
    expectNoOffenses(dedent`
      <% while (stop? ? break : (card = CardComponent.new)).render? %>
        <%= render card %>
      <% end %>
    `)
  })

  test("does not flag a component local when the other branch skips the iteration", () => {
    expectNoOffenses(dedent`
      <% @posts.each do |post| %>
        <% if post.visible? %>
          <% card = CardComponent.new(post: post) %>
        <% else %>
          <% next %>
        <% end %>
        <%= render card %>
      <% end %>
    `)
  })

  test("flags a component local assigned on the right of a logical operator", () => {
    expectInfo(message("card"))

    assertOffenses(dedent`
      <% show_component? && (card = CardComponent.new) %>
      <%= render card %>
    `)
  })

  test("flags a render in a view folder named components", () => {
    expectInfo(message("card"))

    assertOffenses(`<%= render card %>`, { fileName: "app/views/components/_list.html.erb" })
  })

  test("flags a render in a view template", () => {
    expectInfo(message("@products"))

    assertOffenses(`<%= render @products %>`, { fileName: "app/views/products/index.html.erb" })
  })
})
