import { describe, it } from "vitest"
import dedent from "dedent"

import { ActionViewPreferCollectionRenderRule } from "../../src/rules/actionview-prefer-collection-render"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectError, assertOffenses } = createLinterTest(ActionViewPreferCollectionRenderRule)

describe("actionview-prefer-collection-render", () => {
  it("flags a partial rendered once per iteration with an implicit local", () => {
    const html = dedent`
      <% @users.each do |user| %>
        <%= render "user", user: user %>
      <% end %>
    `

    expectError('Prefer `<%= render partial: "user", collection: @users %>` over rendering a partial once per iteration. Collection rendering builds the partial once instead of for every item.')

    assertOffenses(html)
  })

  it("flags a partial rendered with an explicit locals hash", () => {
    const html = dedent`
      <% @users.each do |user| %>
        <%= render partial: "user", locals: { user: user } %>
      <% end %>
    `

    expectError('Prefer `<%= render partial: "user", collection: @users %>` over rendering a partial once per iteration. Collection rendering builds the partial once instead of for every item.')

    assertOffenses(html)
  })

  it("suggests `as:` when the local is not named after the partial", () => {
    const html = dedent`
      <% @gems.each do |topic_gem| %>
        <%= render partial: "gem_card", locals: { topic_gem: topic_gem } %>
      <% end %>
    `

    expectError('Prefer `<%= render partial: "gem_card", collection: @gems, as: :topic_gem %>` over rendering a partial once per iteration. Collection rendering builds the partial once instead of for every item.')

    assertOffenses(html)
  })

  it("suggests `as:` when the local is not named after the partial in the shorthand form", () => {
    const html = dedent`
      <% @gems.each do |topic_gem| %>
        <%= render "gem_card", topic_gem: topic_gem %>
      <% end %>
    `

    expectError('Prefer `<%= render partial: "gem_card", collection: @gems, as: :topic_gem %>` over rendering a partial once per iteration. Collection rendering builds the partial once instead of for every item.')

    assertOffenses(html)
  })

  it("does not suggest `as:` when the local matches the partial name in a nested path", () => {
    const html = dedent`
      <% @gems.each do |gem_card| %>
        <%= render partial: "gems/gem_card", locals: { gem_card: gem_card } %>
      <% end %>
    `

    expectError('Prefer `<%= render partial: "gems/gem_card", collection: @gems %>` over rendering a partial once per iteration. Collection rendering builds the partial once instead of for every item.')

    assertOffenses(html)
  })

  it("suggests `as:` when the local does not match the partial name in a nested path", () => {
    const html = dedent`
      <% @gems.each do |topic_gem| %>
        <%= render partial: "gems/gem_card", locals: { topic_gem: topic_gem } %>
      <% end %>
    `

    expectError('Prefer `<%= render partial: "gems/gem_card", collection: @gems, as: :topic_gem %>` over rendering a partial once per iteration. Collection rendering builds the partial once instead of for every item.')

    assertOffenses(html)
  })

  it("does not flag an interpolated partial name that reads the block argument", () => {
    const html = dedent`
      <% @users.each do |user| %>
        <%= render "users/#{user.kind}", user: user %>
      <% end %>
    `

    expectNoOffenses(html)
  })

  it("does not flag an interpolated partial name", () => {
    const html = dedent`
      <% @users.each do |user| %>
        <%= render "users/#{kind}", user: user %>
      <% end %>
    `

    expectNoOffenses(html)
  })

  it("does not flag an interpolated partial keyword", () => {
    const html = dedent`
      <% @users.each do |user| %>
        <%= render partial: "users/#{user.kind}", locals: { user: user } %>
      <% end %>
    `

    expectNoOffenses(html)
  })

  it("does not flag an interpolated partial name that starts with a single quoted literal", () => {
    const html = dedent`
      <% @users.each do |user| %>
        <%= render 'users/' "#{user.kind}", user: user %>
      <% end %>
    `

    expectNoOffenses(html)
  })

  it("escapes interpolation syntax from a single quoted partial name in the suggestion", () => {
    const html = dedent`
      <% @users.each do |user| %>
        <%= render 'users/#{kind}', user: user %>
      <% end %>
    `

    expectError('Prefer `<%= render partial: "users/\\#{kind}", collection: @users, as: :user %>` over rendering a partial once per iteration. Collection rendering builds the partial once instead of for every item.')

    assertOffenses(html)
  })

  it("escapes interpolation syntax from adjacent single quoted literals in the suggestion", () => {
    const html = dedent`
      <% @users.each do |user| %>
        <%= render 'users/' '#{kind}', user: user %>
      <% end %>
    `

    expectError('Prefer `<%= render partial: "users/\\#{kind}", collection: @users, as: :user %>` over rendering a partial once per iteration. Collection rendering builds the partial once instead of for every item.')

    assertOffenses(html)
  })

  it("does not flag a partial name built with a heredoc", () => {
    const html = dedent`
      <% @users.each do |user| %>
        <%= render <<~PARTIAL, user: user
          users/#{kind}
        PARTIAL
        %>
      <% end %>
    `

    expectNoOffenses(html)
  })

  it("does not flag rendering the block argument as an object", () => {
    expectNoOffenses(dedent`
      <% @users.each do |user| %>
        <%= render user %>
      <% end %>
    `)
  })

  it("does not flag rendering a component instance per iteration", () => {
    expectNoOffenses(dedent`
      <% cards.each do |card| %>
        <%= render(card) %>
      <% end %>
    `)
  })

  it("does not replace a dynamic partial path with a literal path", () => {
    expectNoOffenses(dedent`
      <% @users.each do |user| %>
        <%= render partial: @user_partial, object: user %>
      <% end %>
    `)
  })

  it("does not replace conditional partial paths with a literal path", () => {
    expectNoOffenses(dedent`
      <% @users.each do |user| %>
        <%= render partial: compact? ? "compact" : "user", object: user %>
      <% end %>
    `)
  })

  it("flags a named partial rendered with the block argument as its object", () => {
    const html = dedent`
      <% @users.each do |user| %>
        <%= render partial: "user", object: user %>
      <% end %>
    `

    expectError('Prefer `<%= render partial: "user", collection: @users %>` over rendering a partial once per iteration. Collection rendering builds the partial once instead of for every item.')

    assertOffenses(html)
  })

  it("keeps `as:` when a named partial renders the block argument as its object", () => {
    const html = dedent`
      <% @users.each do |user| %>
        <%= render partial: "user", object: user, as: :person %>
      <% end %>
    `

    expectError('Prefer `<%= render partial: "user", collection: @users, as: :person %>` over rendering a partial once per iteration. Collection rendering builds the partial once instead of for every item.')

    assertOffenses(html)
  })

  it("keeps a string `as:` in hash rocket syntax", () => {
    const html = dedent`
      <% @users.each do |user| %>
        <%= render :partial => "user", :object => user, :as => "person" %>
      <% end %>
    `

    expectError('Prefer `<%= render partial: "user", collection: @users, as: :person %>` over rendering a partial once per iteration. Collection rendering builds the partial once instead of for every item.')

    assertOffenses(html)
  })

  it("drops `as:` when it names the local after the partial", () => {
    const html = dedent`
      <% @users.each do |user| %>
        <%= render partial: "user", object: user, as: :user %>
      <% end %>
    `

    expectError('Prefer `<%= render partial: "user", collection: @users %>` over rendering a partial once per iteration. Collection rendering builds the partial once instead of for every item.')

    assertOffenses(html)
  })

  it("does not flag a named partial rendered with an object and a dynamic `as:`", () => {
    expectNoOffenses(dedent`
      <% @users.each do |user| %>
        <%= render partial: "user", object: user, as: name %>
      <% end %>
    `)
  })

  it("does not discard keyword splats that can override a literal `as:`", () => {
    expectNoOffenses(dedent`
      <% @users.each do |user| %>
        <%= render partial: "users/user", object: user, as: :person, **render_options %>
      <% end %>
    `)
  })

  it("does not discard keyword splats that can supply `as:`", () => {
    expectNoOffenses(dedent`
      <% @users.each do |user| %>
        <%= render partial: "users/user", object: user, **render_options %>
      <% end %>
    `)
  })

  it("does not treat a comment as the literal value of a dynamic `as:`", () => {
    expectNoOffenses(dedent`
      <% @users.each do |user| %>
        <%= render partial: "user", object: user, as: person # as: :person
        %>
      <% end %>
    `)
  })

  it("does not flag a named partial rendered with an object and extra locals", () => {
    expectNoOffenses(dedent`
      <% @users.each do |user| %>
        <%= render partial: "user", object: user, locals: { admin: true } %>
      <% end %>
    `)
  })

  it("uses the full receiver expression in the suggestion", () => {
    const html = dedent`
      <% current_user.posts.each do |post| %>
        <%= render "post", post: post %>
      <% end %>
    `

    expectError('Prefer `<%= render partial: "post", collection: current_user.posts %>` over rendering a partial once per iteration. Collection rendering builds the partial once instead of for every item.')

    assertOffenses(html)
  })

  it("flags a loop whose body also holds an ERB comment", () => {
    const html = dedent`
      <% @users.each do |user| %> <%# one card per user %>
        <%= render "user", user: user %>
      <% end %>
    `

    expectError('Prefer `<%= render partial: "user", collection: @users %>` over rendering a partial once per iteration. Collection rendering builds the partial once instead of for every item.')

    assertOffenses(html)
  })

  it("does not flag a loop that already uses collection rendering", () => {
    expectNoOffenses(dedent`
      <%= render partial: "user", collection: @users %>
    `)
  })

  it("does not flag when the body has markup around the render", () => {
    expectNoOffenses(dedent`
      <% @users.each do |user| %>
        <li><%= render "user", user: user %></li>
      <% end %>
    `)
  })

  it("does not flag when the body renders more than the partial", () => {
    expectNoOffenses(dedent`
      <% @users.each do |user| %>
        <%= render "user", user: user %>
        <%= user.email %>
      <% end %>
    `)
  })

  it("does not flag when the local is not the block argument", () => {
    expectNoOffenses(dedent`
      <% @users.each do |user| %>
        <%= render "user", user: current_user %>
      <% end %>
    `)
  })

  it("does not flag when extra locals are passed", () => {
    expectNoOffenses(dedent`
      <% @users.each do |user| %>
        <%= render "user", user: user, admin: true %>
      <% end %>
    `)
  })

  it("does not flag when the block takes more than one argument", () => {
    expectNoOffenses(dedent`
      <% @users.each_with_index do |user, index| %>
        <%= render "user", user: user %>
      <% end %>
    `)
  })

  it("does not flag iteration methods other than each", () => {
    expectNoOffenses(dedent`
      <% @users.map do |user| %>
        <%= render "user", user: user %>
      <% end %>
    `)
  })

  it("does not flag a render with a block and a trailing condition", () => {
    expectNoOffenses(dedent`
      <% @users.each do |user| %>
        <%= render "user", user: user do %>
          Details
        <% end if user.active? %>
      <% end %>
    `)
  })

  it("does not flag a silent render", () => {
    expectNoOffenses(dedent`
      <% @users.each do |user| %>
        <% render "user", user: user %>
      <% end %>
    `)
  })

  it("does not flag a loop without a render", () => {
    expectNoOffenses(dedent`
      <% @users.each do |user| %>
        <%= user.name %>
      <% end %>
    `)
  })

  it("does not flag a block that is not an iteration", () => {
    expectNoOffenses(dedent`
      <%= form_with model: @user do |form| %>
        <%= render "field", field: form %>
      <% end %>
    `)
  })

  it("flags the inner loop of nested iteration", () => {
    const html = dedent`
      <% @groups.each do |group| %>
        <h2><%= group.name %></h2>

        <% group.users.each do |user| %>
          <%= render "user", user: user %>
        <% end %>
      <% end %>
    `

    expectError('Prefer `<%= render partial: "user", collection: group.users %>` over rendering a partial once per iteration. Collection rendering builds the partial once instead of for every item.')

    assertOffenses(html)
  })
})
