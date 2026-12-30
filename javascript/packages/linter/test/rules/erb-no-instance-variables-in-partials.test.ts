import dedent from "dedent"
import { describe, test } from "vitest"
import { ERBNoInstanceVariablesInPartialsRule } from "../../src/rules/erb-no-instance-variables-in-partials.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ERBNoInstanceVariablesInPartialsRule)

describe("ERBNoInstanceVariablesInPartialsRule", () => {
  test("allows local variables in partials", () => {
    assertNoOffenses(dedent`
      <div>
        <%= post.title %>
      </div>
    `, { fileName: "_card.html.erb" })
  })

  test("allows local variables passed to partials", () => {
    assertNoOffenses(dedent`
      <div>
        <%= user.name %>
        <%= title %>
      </div>
    `, { fileName: "_user_card.html.erb" })
  })

  test("flags instance variables in partials", () => {
    expectOffense("Avoid using instance variables in partials. Use the local variable `post` instead of `@post` and pass it in via `locals`.", [2, 6])

    assertOffenses(dedent`
      <div>
        <%= @post.title %>
      </div>
    `, { fileName: "_card.html.erb" })
  })

  test("flags multiple instance variables in partials", () => {
    expectOffense("Avoid using instance variables in partials. Use the local variable `post` instead of `@post` and pass it in via `locals`.", [2, 6])
    expectOffense("Avoid using instance variables in partials. Use the local variable `user` instead of `@user` and pass it in via `locals`.", [3, 6])

    assertOffenses(dedent`
      <div>
        <%= @post.title %>
        <%= @user.name %>
      </div>
    `, { fileName: "_card.html.erb" })
  })

  test("flags instance variables in silent ERB tags in partials", () => {
    expectOffense("Avoid using instance variables in partials. Use the local variable `posts` instead of `@posts` and pass it in via `locals`.", [1, 3])

    assertOffenses(dedent`
      <% @posts.each do |post| %>
        <div><%= post.title %></div>
      <% end %>
    `, { fileName: "_list.html.erb" })
  })

  test("does not flag instance variables in non-partial files", () => {
    assertNoOffenses(dedent`
      <div>
        <%= @post.title %>
      </div>
    `, { fileName: "show.html.erb" })
  })

  test("does not flag instance variables in layout files", () => {
    assertNoOffenses(dedent`
      <!DOCTYPE html>
      <html>
        <body><%= @content %></body>
      </html>
    `, { fileName: "application.html.erb" })
  })

  test("does not flag when filename is not provided", () => {
    assertNoOffenses(dedent`
      <div>
        <%= @post.title %>
      </div>
    `, { fileName: undefined })
  })

  test("flags instance variables in deeply nested partials path", () => {
    expectOffense("Avoid using instance variables in partials. Use the local variable `user` instead of `@user` and pass it in via `locals`.", [1, 4])

    assertOffenses(dedent`
      <%= @user.name %>
    `, { fileName: "app/views/users/_profile.html.erb" })
  })

  test("does not flag class variables", () => {
    assertNoOffenses(dedent`
      <%= @@counter %>
    `, { fileName: "_card.html.erb" })
  })

  test("does not flag email addresses in text", () => {
    assertNoOffenses(dedent`
      <p>Contact us</p>
    `, { fileName: "_footer.html.erb" })
  })

  test("flags instance variable writes in partials", () => {
    expectOffense("Avoid setting instance variables in partials. Assign the local variable `record` instead of `@record`.", [1, 3])

    assertOffenses(dedent`
      <% @record = "hello" %>
    `, { fileName: "_form.html.erb" })
  })

  test("flags instance variables in if conditions", () => {
    expectOffense("Avoid using instance variables in partials. Use the local variable `show` instead of `@show` and pass it in via `locals`.", [1, 6])

    assertOffenses(dedent`
      <% if @show %>
        <p>Visible</p>
      <% end %>
    `, { fileName: "_toggle.html.erb" })
  })

  test("reports the correct location when preceded by a multi-byte character", () => {
    expectOffense("Avoid using instance variables in partials. Use the local variable `show` instead of `@show` and pass it in via `locals`.", [2, 6])

    assertOffenses(dedent`
      <%# é %>
      <% if @show %>
        <p>Visible</p>
      <% end %>
    `, { fileName: "_toggle.html.erb" })
  })

  describe("control flow @ruby/prism drops from traversal", () => {
    test("reports instance variables inside a case/when branch", () => {
      expectOffense("Avoid using instance variables in partials. Use the local variable `user` instead of `@user` and pass it in via `locals`.")

      assertOffenses(dedent`
        <% case kind %>
        <% when :admin %>
          <%= @user %>
        <% end %>
      `, { fileName: "_card.html.erb" })
    })

    test("reports instance variables inside a case/in branch", () => {
      expectOffense("Avoid using instance variables in partials. Use the local variable `user` instead of `@user` and pass it in via `locals`.")

      assertOffenses(dedent`
        <% case [kind, active] %>
        <% in [:admin, true] %>
          <%= @user %>
        <% end %>
      `, { fileName: "_card.html.erb" })
    })

    test("reports instance variables assigned by a multiple assignment", () => {
      expectOffense("Avoid setting instance variables in partials. Assign the local variable `first` instead of `@first`.")
      expectOffense("Avoid setting instance variables in partials. Assign the local variable `second` instead of `@second`.")

      assertOffenses(dedent`
        <% @first, @second = 1, 2 %>
      `, { fileName: "_card.html.erb" })
    })
  })
})
