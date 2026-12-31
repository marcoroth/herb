import dedent from "dedent"
import { describe, test } from "vitest"
import { ActionViewNoLocalAssignsRule } from "../../src/rules/actionview-no-local-assigns.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ActionViewNoLocalAssignsRule)

describe("actionview-no-local-assigns", () => {
  test("passes for a template without local_assigns", () => {
    assertNoOffenses(`<h1><%= title %></h1>`, { fileName: "_card.html.erb" })
  })

  test("passes for a local variable named local_assigns", () => {
    assertNoOffenses(dedent`
      <% local_assigns = { title: "Hello" } %>
      <%= local_assigns[:title] %>
    `, { fileName: "_card.html.erb" })
  })

  test("passes for local_assigns called on a receiver", () => {
    assertNoOffenses(`<%= presenter.local_assigns[:title] %>`, { fileName: "_card.html.erb" })
  })

  test("passes for local_assigns inside an ERB comment", () => {
    assertNoOffenses(`<%# local_assigns[:title] %>`, { fileName: "_card.html.erb" })
  })

  test("passes for local_assigns inside a String", () => {
    assertNoOffenses(`<%= "local_assigns[:title]" %>`, { fileName: "_card.html.erb" })
  })

  test("fails for a lookup with a Symbol key", () => {
    expectOffense("`local_assigns[:title]` reads a local the template does not declare. Declare `title: nil` in a `<%# locals: (...) %>` declaration at the top of the template and read `title` instead.", [1, 4])

    assertOffenses(`<%= local_assigns[:title] %>`, { fileName: "_card.html.erb" })
  })

  test("fails for fetch with a default and names it in the declaration", () => {
    expectOffense("`local_assigns.fetch(:alerts, [])` reads a local the template does not declare. Declare `alerts: []` in a `<%# locals: (...) %>` declaration at the top of the template and read `alerts` instead.")

    assertOffenses(dedent`
      <% local_assigns.fetch(:alerts, []).each do |alert| %>
        <p><%= alert %></p>
      <% end %>
    `, { fileName: "_card.html.erb" })
  })

  test("fails for fetch without a default and declares the local as required", () => {
    expectOffense("`local_assigns.fetch(:user)` reads a local the template does not declare. Declare `user:` in a `<%# locals: (...) %>` declaration at the top of the template and read `user` instead.")

    assertOffenses(`<%= local_assigns.fetch(:user).name %>`, { fileName: "_card.html.erb" })
  })

  test("fails for fetch with a block default without quoting the block", () => {
    expectOffense("`local_assigns.fetch(:alerts) { [] }` reads a local the template does not declare. Declare `alerts` with that default value in a `<%# locals: (...) %>` declaration at the top of the template and read `alerts` instead.")

    assertOffenses(`<%= local_assigns.fetch(:alerts) { [] } %>`, { fileName: "_card.html.erb" })
  })

  test("fails for fetch with a multi-line default without quoting it", () => {
    expectOffense("`local_assigns` reads a local the template does not declare. Declare `alerts` with that default value in a `<%# locals: (...) %>` declaration at the top of the template and read `alerts` instead.")

    assertOffenses(dedent`
      <% alerts = local_assigns.fetch(:alerts, Alert.where(
        active: true
      )) %>
      <%= alerts.size %>
    `, { fileName: "_card.html.erb" })
  })

  test("fails for dig and keeps the remaining keys", () => {
    expectOffense("`local_assigns.dig(:user, :name)` reads a local the template does not declare. Declare `user: nil` in a `<%# locals: (...) %>` declaration at the top of the template and read `user&.dig(:name)` instead.")
    expectOffense("`local_assigns.dig(:user)` reads a local the template does not declare. Declare `user: nil` in a `<%# locals: (...) %>` declaration at the top of the template and read `user` instead.")

    assertOffenses(dedent`
      <%= local_assigns.dig(:user, :name) %>
      <%= local_assigns.dig(:user) %>
    `, { fileName: "_card.html.erb" })
  })

  test("fails for presence checks without telling to read the local", () => {
    expectOffense("`local_assigns.key?(:size)` checks for a local the template does not declare. Declare `size: nil` in a `<%# locals: (...) %>` declaration at the top of the template, and keep the check only if it needs to tell an omitted `size` from one passed as `nil`.")
    expectOffense("`local_assigns.has_key?(:admin)` checks for a local the template does not declare. Declare `admin: nil` in a `<%# locals: (...) %>` declaration at the top of the template, and keep the check only if it needs to tell an omitted `admin` from one passed as `nil`.")
    expectOffense("`local_assigns.include?(:footer)` checks for a local the template does not declare. Declare `footer: nil` in a `<%# locals: (...) %>` declaration at the top of the template, and keep the check only if it needs to tell an omitted `footer` from one passed as `nil`.")
    expectOffense("`local_assigns.member?(:header)` checks for a local the template does not declare. Declare `header: nil` in a `<%# locals: (...) %>` declaration at the top of the template, and keep the check only if it needs to tell an omitted `header` from one passed as `nil`.")

    assertOffenses(dedent`
      <% if local_assigns.key?(:size) %><span></span><% end %>
      <% if local_assigns.has_key?(:admin) %><span></span><% end %>
      <% if local_assigns.include?(:footer) %><span></span><% end %>
      <% if local_assigns.member?(:header) %><span></span><% end %>
    `, { fileName: "_card.html.erb" })
  })

  test("fails for a lookup with a dynamic key", () => {
    expectOffense("`local_assigns` is used in a template without a strict locals declaration. Declare the locals the template takes in a `<%# locals: (...) %>` declaration at the top of the template, so Rails raises when a caller passes one it does not list.", [1, 4])

    assertOffenses(`<%= local_assigns[key] %>`, { fileName: "_card.html.erb" })
  })

  test("fails for a lookup with a String key", () => {
    expectOffense("`local_assigns` is used in a template without a strict locals declaration. Declare the locals the template takes in a `<%# locals: (...) %>` declaration at the top of the template, so Rails raises when a caller passes one it does not list.")

    assertOffenses(`<%= local_assigns["title"] %>`, { fileName: "_card.html.erb" })
  })

  test("fails for forwarding local_assigns to another partial", () => {
    expectOffense("`local_assigns` is used in a template without a strict locals declaration. Declare the locals the template takes in a `<%# locals: (...) %>` declaration at the top of the template, so Rails raises when a caller passes one it does not list.", [1, 20])

    assertOffenses(`<%= render "row", **local_assigns %>`, { fileName: "_card.html.erb" })
  })

  test("fails for pattern matching on local_assigns", () => {
    expectOffense("`local_assigns` is used in a template without a strict locals declaration. Declare the locals the template takes in a `<%# locals: (...) %>` declaration at the top of the template, so Rails raises when a caller passes one it does not list.")

    assertOffenses(dedent`
      <% local_assigns => { headline: } %>
      <h1><%= headline %></h1>
    `, { fileName: "_card.html.erb" })
  })

  test("fails for iterating over local_assigns", () => {
    expectOffense("`local_assigns` is used in a template without a strict locals declaration. Declare the locals the template takes in a `<%# locals: (...) %>` declaration at the top of the template, so Rails raises when a caller passes one it does not list.")

    assertOffenses(dedent`
      <% local_assigns.each do |name, value| %>
        <dt><%= name %></dt><dd><%= value %></dd>
      <% end %>
    `, { fileName: "_card.html.erb" })
  })

  test("fails once per read", () => {
    expectOffense("`local_assigns[:title]` reads a local the template does not declare. Declare `title: nil` in a `<%# locals: (...) %>` declaration at the top of the template and read `title` instead.", [1, 4])
    expectOffense("`local_assigns[:title]` reads a local the template does not declare. Declare `title: nil` in a `<%# locals: (...) %>` declaration at the top of the template and read `title` instead.", [2, 4])
    expectOffense("`local_assigns` is used in a template without a strict locals declaration. Declare the locals the template takes in a `<%# locals: (...) %>` declaration at the top of the template, so Rails raises when a caller passes one it does not list.", [3, 4])

    assertOffenses(dedent`
      <%= local_assigns[:title] %>
      <%= local_assigns[:title] %>
      <%= local_assigns.size %>
    `, { fileName: "_card.html.erb" })
  })

  test("fails in templates that are not partials", () => {
    expectOffense("`local_assigns[:title]` reads a local the template does not declare. Declare `title: nil` in a `<%# locals: (...) %>` declaration at the top of the template and read `title` instead.")

    assertOffenses(`<%= local_assigns[:title] %>`, { fileName: "app/views/posts/show.html.erb" })
  })

  test("fails in layouts", () => {
    expectOffense("`local_assigns[:title]` reads a local the template does not declare. Declare `title: nil` in a `<%# locals: (...) %>` declaration at the top of the template and read `title` instead.")

    assertOffenses(`<title><%= local_assigns[:title] %></title>`, { fileName: "app/views/layouts/application.html.erb" })
  })

  test("fails for a declaration written as a plain ERB comment", () => {
    expectOffense("`local_assigns[:title]` reads a local the template does not declare. Declare `title: nil` in a `<%# locals: (...) %>` declaration at the top of the template and read `title` instead.")

    assertOffenses(dedent`
      <% # locals: (title:) %>
      <%= local_assigns[:title] %>
    `, { fileName: "_card.html.erb" })
  })

  describe("with a strict locals declaration", () => {
    test("leaves lookups of required locals to actionview-no-redundant-local-assigns", () => {
      assertNoOffenses(dedent`
        <%# locals: (title:) %>

        <h1><%= local_assigns[:title] %></h1>
        <% if local_assigns.key?(:title) %><span></span><% end %>
      `, { fileName: "_card.html.erb" })
    })

    test("leaves lookups of undeclared locals to actionview-no-redundant-local-assigns", () => {
      assertNoOffenses(dedent`
        <%# locals: (title:) %>

        <%= local_assigns[:subtitle] %>
      `, { fileName: "_card.html.erb" })
    })

    test("fails for a value lookup of an optional local", () => {
      expectOffense("`local_assigns[:size]` reads strict local `size` through `local_assigns`. Read `size` instead, which uses the declared default when a caller omits `size`.", [3, 4])

      assertOffenses(dedent`
        <%# locals: (size: nil) %>

        <%= local_assigns[:size] %>
      `, { fileName: "_card.html.erb" })
    })

    test("fails for a presence check of an optional local", () => {
      expectOffense("`local_assigns.key?(:size)` checks whether a caller passed strict local `size`, which the declaration cannot express. Check `!size.nil?` instead when an omitted `size` and one passed as `nil` can be treated the same, or keep it with a `herb:disable` comment if the template needs to tell them apart.")

      assertOffenses(dedent`
        <%# locals: (title:, size: nil) %>

        <h1><%= title %></h1>
        <% if local_assigns.key?(:size) %>
          <span><%= size %></span>
        <% end %>
      `, { fileName: "_card.html.erb" })
    })

    test("fails for a lookup of an undeclared local when the declaration has keyword rest", () => {
      expectOffense("`local_assigns[:extra]` reads a local the template does not declare. Declare `extra: nil` in the template's `locals:` declaration and read `extra` instead.")

      assertOffenses(dedent`
        <%# locals: (title:, **) %>

        <%= local_assigns[:extra] %>
      `, { fileName: "_card.html.erb" })
    })

    test("fails for forwarding local_assigns", () => {
      expectOffense("`local_assigns` is used next to a strict locals declaration. Read the declared locals by name, or keep it with a `herb:disable` comment where it forwards every local on purpose.", [3, 20])

      assertOffenses(dedent`
        <%# locals: (user:, **) %>

        <%= render "row", **local_assigns %>
      `, { fileName: "_card.html.erb" })
    })

    test("fails for local_assigns next to an empty declaration", () => {
      expectOffense("`local_assigns` is used next to a strict locals declaration. Read the declared locals by name, or keep it with a `herb:disable` comment where it forwards every local on purpose.")

      assertOffenses(dedent`
        <%# locals: () %>

        <%= local_assigns.inspect %>
      `, { fileName: "_card.html.erb" })
    })

    test("fails for lookups of required locals in templates that are not partials", () => {
      expectOffense("`local_assigns[:title]` reads strict local `title` through `local_assigns`. Read `title` instead.")
      expectOffense("`local_assigns.key?(:title)` checks for strict local `title`, which is required, so the check is always `true`. Remove the condition, or give `title` a default value to make it optional.")

      assertOffenses(dedent`
        <%# locals: (title:) %>

        <h1><%= local_assigns[:title] %></h1>
        <% if local_assigns.key?(:title) %><span></span><% end %>
      `, { fileName: "app/views/posts/show.html.erb" })
    })
  })
})
