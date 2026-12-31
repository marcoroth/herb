import dedent from "dedent"
import { describe, test, expect } from "vitest"
import { Herb } from "@herb-tools/node-wasm"
import { Config } from "@herb-tools/config"
import { Linter } from "../../src/linter.js"

import { ActionViewNoImplicitPartialRule } from "../../src/rules/actionview-no-implicit-partial.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ActionViewNoImplicitPartialRule)

describe("actionview-no-implicit-partial", () => {
  test("flags a collection render that infers the partial", () => {
    expectOffense('Rails derives the partial from `to_partial_path` on `@products` when the template renders, so the template this renders is not named in this `<%= render %>` call. Name it explicitly with `<%= render partial: "...", object: @post %>` for a single record or `<%= render partial: "...", collection: @posts %>` for many, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.')

    assertOffenses(`<%= render @products %>`)
  })

  test("reports the offense on the object", () => {
    expectOffense('Rails derives the partial from `to_partial_path` on `@products` when the template renders, so the template this renders is not named in this `<%= render %>` call. Name it explicitly with `<%= render partial: "...", object: @post %>` for a single record or `<%= render partial: "...", collection: @posts %>` for many, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.', [1, 11])

    assertOffenses(`<%= render @products %>`)
  })

  test("flags a single object render", () => {
    expectOffense('Rails derives the partial from `to_partial_path` on `@product` when the template renders, so the template this renders is not named in this `<%= render %>` call. Name it explicitly with `<%= render partial: "...", object: @post %>` for a single record or `<%= render partial: "...", collection: @posts %>` for many, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.')

    assertOffenses(`<%= render @product %>`)
  })

  test("flags a local used as the object", () => {
    expectOffense('Rails derives the partial from `to_partial_path` on `product` when the template renders, so the template this renders is not named in this `<%= render %>` call. Name it explicitly with `<%= render partial: "...", object: @post %>` for a single record or `<%= render partial: "...", collection: @posts %>` for many, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.')

    assertOffenses(`<%= render product %>`)
  })

  test("flags a method call used as the object", () => {
    expectOffense('Rails derives the partial from `to_partial_path` on `current_user.notifications` when the template renders, so the template this renders is not named in this `<%= render %>` call. Name it explicitly with `<%= render partial: "...", object: @post %>` for a single record or `<%= render partial: "...", collection: @posts %>` for many, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.')

    assertOffenses(`<%= render current_user.notifications %>`)
  })

  test("flags an implicit render inside markup", () => {
    expectOffense('Rails derives the partial from `to_partial_path` on `@products` when the template renders, so the template this renders is not named in this `<%= render %>` call. Name it explicitly with `<%= render partial: "...", object: @post %>` for a single record or `<%= render partial: "...", collection: @posts %>` for many, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.')

    assertOffenses(dedent`
      <ul class="list">
        <%= render @products %>
      </ul>
    `)
  })

  test("does not flag an object render that names the partial", () => {
    assertNoOffenses(`<%= render @products, partial: "product" %>`)
  })

  test("does not flag the keyword form", () => {
    assertNoOffenses(`<%= render partial: "product", collection: @products %>`)
  })

  test("does not flag the keyword form with as:", () => {
    assertNoOffenses(`<%= render partial: "product", collection: @products, as: :item %>`)
  })

  test("does not flag a literal partial path", () => {
    assertNoOffenses(`<%= render "products/product" %>`)
  })

  test("does not flag an unqualified literal path", () => {
    assertNoOffenses(`<%= render "product" %>`)
  })

  test("does not flag an interpolated path", () => {
    assertNoOffenses('<%= render "products/#{kind}" %>')
  })

  test("does not flag a dynamic path named with partial:", () => {
    assertNoOffenses(`<%= render partial: partial_name %>`)
  })

  test("does not flag a ViewComponent render", () => {
    assertNoOffenses(`<%= render FlashComponent.new(flash: flash) %>`)
  })

  test("does not flag a namespaced component render", () => {
    assertNoOffenses(`<%= render Primer::Alpha::Banner.new(type: :warning) %>`)
  })

  test("does not flag a component render with a chained call", () => {
    assertNoOffenses(`<%= render Primer::Beta::Flash.new(scheme: :danger).with_content("x") %>`)
  })

  test("does not flag a component render without arguments", () => {
    assertNoOffenses(`<%= render LoadingSpinner::Component.new %>`)
  })

  test("does not flag a silent render, which actionview-no-silent-render owns", () => {
    assertNoOffenses(`<% render @products %>`)
  })

  test("does not flag a trimmed silent render", () => {
    assertNoOffenses(`<%- render @products %>`)
  })

  test("does not flag a template render", () => {
    assertNoOffenses(`<%= render template: "layouts/base" %>`)
  })

  test("does not flag a literal path with locals", () => {
    assertNoOffenses(`<%= render "products/product", product: @product %>`)
  })

  test("does not flag a component built by a factory helper", () => {
    assertNoOffenses(`<%= render component("ui/modal").new(title: "Hi") %>`)
  })

  test("does not flag a component built from a method receiver", () => {
    assertNoOffenses(`<%= render current_component.new(title: "SEO") %>`)
  })

  test("does not flag a component built from an instance variable", () => {
    assertNoOffenses(`<%= render @layout.new(facet_field: @facet_field) %>`)
  })

  test("does not flag a ternary between literal partial names", () => {
    assertNoOffenses(`<%= render card_view? ? "card_view" : "table_view" %>`)
  })

  test("does not flag a component collection", () => {
    assertNoOffenses(`<%= render view_config.document_component.with_collection(@presenters, counter_offset: 0) %>`)
  })

  test("does not flag a render that passes a block", () => {
    assertNoOffenses(`<%= render card do %>content<% end %>`)
  })

  test("does not flag a render that passes a brace block", () => {
    assertNoOffenses(`<%= render(card) { "content" } %>`)
  })

  test("does not flag a render that forwards a block", () => {
    assertNoOffenses(`<%= render(card, &block) %>`)
  })

  test("does not flag a render inside a component template", () => {
    assertNoOffenses(`<%= render card %>`, { fileName: "app/components/card_list_component.html.erb" })
  })

  test("does not flag a component template relative to a nested configuration root", () => {
    const config = Config.fromObject({ framework: "actionview" }, { projectPath: "/project/app/components" })
    const linter = new Linter(Herb, [ActionViewNoImplicitPartialRule], config)

    expect(linter.lint(`<%= render card %>`, { fileName: "card.html.erb" }).offenses).toHaveLength(0)
  })

  test("does not flag a render inside a nested component template on Windows", () => {
    assertNoOffenses(`<%= render @row %>`, { fileName: "C:\\app\\app\\components\\table\\table_component.html.erb" })
  })

  test("does not flag a local assigned from a component constructor", () => {
    assertNoOffenses(dedent`
      <% card = CardComponent.new %>
      <%= render card %>
    `)
  })

  test("does not flag a local assigned from a namespaced component constructor", () => {
    assertNoOffenses(dedent`
      <% navbar = Shared::Navbar::Component.new(user: current_user) %>
      <%= render(navbar) %>
    `)
  })

  test("does not flag a component local rendered after other code", () => {
    assertNoOffenses(dedent`
      <% card = CardComponent.new(post: @post) %>
      <div id="<%= card.dom_id %>">
        <% if card.render? %>
          <%= render card %>
        <% end %>
      </div>
    `)
  })

  test("does not flag a component local assigned inside a loop", () => {
    assertNoOffenses(dedent`
      <% @posts.each do |post| %>
        <% card = CardComponent.new(post: post) %>
        <%= render card %>
      <% end %>
    `)
  })

  test("flags a local assigned from a record constructor", () => {
    expectOffense('Rails derives the partial from `to_partial_path` on `post` when the template renders, so the template this renders is not named in this `<%= render %>` call. Name it explicitly with `<%= render partial: "...", object: @post %>` for a single record or `<%= render partial: "...", collection: @posts %>` for many, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.')

    assertOffenses(dedent`
      <% post = Post.new %>
      <%= render post %>
    `)
  })

  test("flags a component local that is also assigned a record", () => {
    expectOffense('Rails derives the partial from `to_partial_path` on `card` when the template renders, so the template this renders is not named in this `<%= render %>` call. Name it explicitly with `<%= render partial: "...", object: @post %>` for a single record or `<%= render partial: "...", collection: @posts %>` for many, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.')

    assertOffenses(dedent`
      <% card = CardComponent.new %>
      <% card = @product %>
      <%= render card %>
    `)
  })

  test("flags a component local that is assigned a record in a conditional", () => {
    expectOffense('Rails derives the partial from `to_partial_path` on `card` when the template renders, so the template this renders is not named in this `<%= render %>` call. Name it explicitly with `<%= render partial: "...", object: @post %>` for a single record or `<%= render partial: "...", collection: @posts %>` for many, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.')

    assertOffenses(dedent`
      <% card = CardComponent.new %>
      <% if show_product? %>
        <% card = @product %>
      <% end %>
      <%= render card %>
    `)
  })

  test("flags a component local whose name is also a block argument", () => {
    expectOffense('Rails derives the partial from `to_partial_path` on `card` when the template renders, so the template this renders is not named in this `<%= render %>` call. Name it explicitly with `<%= render partial: "...", object: @post %>` for a single record or `<%= render partial: "...", collection: @posts %>` for many, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.')
    expectOffense('Rails derives the partial from `to_partial_path` on `card` when the template renders, so the template this renders is not named in this `<%= render %>` call. Name it explicitly with `<%= render partial: "...", object: @post %>` for a single record or `<%= render partial: "...", collection: @posts %>` for many, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.')

    assertOffenses(dedent`
      <% card = CardComponent.new %>
      <%= render card %>
      <% @cards.each do |card| %>
        <%= render card %>
      <% end %>
    `)
  })

  test("flags a local only assigned through multiple assignment", () => {
    expectOffense('Rails derives the partial from `to_partial_path` on `card` when the template renders, so the template this renders is not named in this `<%= render %>` call. Name it explicitly with `<%= render partial: "...", object: @post %>` for a single record or `<%= render partial: "...", collection: @posts %>` for many, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.')

    assertOffenses(dedent`
      <% card, other = CardComponent.new, nil %>
      <%= render card %>
    `)
  })

  test("does not flag a component local assigned after another statement in the same tag", () => {
    assertNoOffenses(dedent`
      <%
        title = "Cards"
        card = CardComponent.new(title: title)
      %>
      <%= render card %>
    `)
  })

  test("flags a component local reassigned in the same tag", () => {
    expectOffense('Rails derives the partial from `to_partial_path` on `card` when the template renders, so the template this renders is not named in this `<%= render %>` call. Name it explicitly with `<%= render partial: "...", object: @post %>` for a single record or `<%= render partial: "...", collection: @posts %>` for many, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.')

    assertOffenses(dedent`
      <% card = CardComponent.new; card = @product %>
      <%= render card %>
    `)
  })

  test("flags a component local assigned with a modifier condition", () => {
    expectOffense('Rails derives the partial from `to_partial_path` on `card` when the template renders, so the template this renders is not named in this `<%= render %>` call. Name it explicitly with `<%= render partial: "...", object: @post %>` for a single record or `<%= render partial: "...", collection: @posts %>` for many, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.')

    assertOffenses(dedent`
      <% card = CardComponent.new if show_component? %>
      <%= render card %>
    `)
  })

  test("flags a component local assigned in only one branch", () => {
    expectOffense('Rails derives the partial from `to_partial_path` on `card` when the template renders, so the template this renders is not named in this `<%= render %>` call. Name it explicitly with `<%= render partial: "...", object: @post %>` for a single record or `<%= render partial: "...", collection: @posts %>` for many, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.')

    assertOffenses(dedent`
      <% if show_component? %>
        <% card = CardComponent.new %>
      <% end %>
      <%= render card %>
    `)
  })

  test("does not flag a component local rendered in the branch that assigns it", () => {
    assertNoOffenses(dedent`
      <% if show_component? %>
        <% card = CardComponent.new %>
        <%= render card %>
      <% end %>
    `)
  })

  test("does not flag a component local assigned in every branch", () => {
    assertNoOffenses(dedent`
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
    assertNoOffenses(dedent`
      <% if (card = CardComponent.new).render? %>
        <%= render card %>
      <% end %>
    `)
  })

  test("flags a component local assigned in a block and rendered after it", () => {
    expectOffense('Rails derives the partial from `to_partial_path` on `card` when the template renders, so the template this renders is not named in this `<%= render %>` call. Name it explicitly with `<%= render partial: "...", object: @post %>` for a single record or `<%= render partial: "...", collection: @posts %>` for many, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.')

    assertOffenses(dedent`
      <% @posts.each do |post| %>
        <% card = CardComponent.new(post: post) %>
      <% end %>
      <%= render card %>
    `)
  })

  test("flags a method called on a component local", () => {
    expectOffense('Rails derives the partial from `to_partial_path` on `card.post` when the template renders, so the template this renders is not named in this `<%= render %>` call. Name it explicitly with `<%= render partial: "...", object: @post %>` for a single record or `<%= render partial: "...", collection: @posts %>` for many, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.')

    assertOffenses(dedent`
      <% card = CardComponent.new %>
      <%= render card.post %>
    `)
  })

  test("flags a component local assigned in a safe navigation argument", () => {
    expectOffense('Rails derives the partial from `to_partial_path` on `card` when the template renders, so the template this renders is not named in this `<%= render %>` call. Name it explicitly with `<%= render partial: "...", object: @post %>` for a single record or `<%= render partial: "...", collection: @posts %>` for many, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.')

    assertOffenses(dedent`
      <% helper&.accept(card = CardComponent.new) %>
      <%= render card %>
    `)
  })

  test("does not flag a component local assigned in a call argument", () => {
    assertNoOffenses(dedent`
      <% helper.accept(card = CardComponent.new) %>
      <%= render card %>
    `)
  })

  test("flags a component local assigned in a `when` condition", () => {
    expectOffense('Rails derives the partial from `to_partial_path` on `card` when the template renders, so the template this renders is not named in this `<%= render %>` call. Name it explicitly with `<%= render partial: "...", object: @post %>` for a single record or `<%= render partial: "...", collection: @posts %>` for many, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.')

    assertOffenses(dedent`
      <% case %>
      <% when ready?, (card = CardComponent.new) %>
        <%= render card %>
      <% end %>
    `)
  })

  test("does not flag a component local assigned in every `case` branch", () => {
    assertNoOffenses(dedent`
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
    expectOffense('Rails derives the partial from `to_partial_path` on `card` when the template renders, so the template this renders is not named in this `<%= render %>` call. Name it explicitly with `<%= render partial: "...", object: @post %>` for a single record or `<%= render partial: "...", collection: @posts %>` for many, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.')

    assertOffenses(dedent`
      <% begin %>
        <% card = CardComponent.new %>
      <% rescue %>
        <%= render card %>
      <% end %>
    `)
  })

  test("flags a component local rendered in an `ensure` clause", () => {
    expectOffense('Rails derives the partial from `to_partial_path` on `card` when the template renders, so the template this renders is not named in this `<%= render %>` call. Name it explicitly with `<%= render partial: "...", object: @post %>` for a single record or `<%= render partial: "...", collection: @posts %>` for many, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.')

    assertOffenses(dedent`
      <% begin %>
        <% card = CardComponent.new %>
      <% ensure %>
        <%= render card %>
      <% end %>
    `)
  })

  test("does not flag a component local assigned in a loop condition", () => {
    assertNoOffenses(dedent`
      <% while (card = CardComponent.new).render? %>
      <% end %>
      <%= render card %>
    `)
  })

  test("flags a component local assigned in a loop condition that can break first", () => {
    expectOffense('Rails derives the partial from `to_partial_path` on `card` when the template renders, so the template this renders is not named in this `<%= render %>` call. Name it explicitly with `<%= render partial: "...", object: @post %>` for a single record or `<%= render partial: "...", collection: @posts %>` for many, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.')

    assertOffenses(dedent`
      <% while (stop? ? break : (card = CardComponent.new)).render? %>
      <% end %>
      <%= render card %>
    `)
  })

  test("does not flag a component local rendered in a loop whose condition can break", () => {
    assertNoOffenses(dedent`
      <% while (stop? ? break : (card = CardComponent.new)).render? %>
        <%= render card %>
      <% end %>
    `)
  })

  test("does not flag a component local when the other branch skips the iteration", () => {
    assertNoOffenses(dedent`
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
    expectOffense('Rails derives the partial from `to_partial_path` on `card` when the template renders, so the template this renders is not named in this `<%= render %>` call. Name it explicitly with `<%= render partial: "...", object: @post %>` for a single record or `<%= render partial: "...", collection: @posts %>` for many, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.')

    assertOffenses(dedent`
      <% show_component? && (card = CardComponent.new) %>
      <%= render card %>
    `)
  })

  test("flags a render in a view folder named components", () => {
    expectOffense('Rails derives the partial from `to_partial_path` on `card` when the template renders, so the template this renders is not named in this `<%= render %>` call. Name it explicitly with `<%= render partial: "...", object: @post %>` for a single record or `<%= render partial: "...", collection: @posts %>` for many, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.')

    assertOffenses(`<%= render card %>`, { fileName: "app/views/components/_list.html.erb" })
  })

  test("flags a render in a view template", () => {
    expectOffense('Rails derives the partial from `to_partial_path` on `@products` when the template renders, so the template this renders is not named in this `<%= render %>` call. Name it explicitly with `<%= render partial: "...", object: @post %>` for a single record or `<%= render partial: "...", collection: @posts %>` for many, and Herb can take you to it, check the locals you pass against its strict locals, and help you rename them.')

    assertOffenses(`<%= render @products %>`, { fileName: "app/views/products/index.html.erb" })
  })
})
