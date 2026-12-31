import dedent from "dedent"
import { describe, test } from "vitest"

import { ActionViewNoRenderOptionShadowingRule } from "../../src/rules/actionview-no-render-option-shadowing.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ActionViewNoRenderOptionShadowingRule)

const RENDER_OPTIONS = [
  "collection",
  "layout",
  "object",
  "as",
  "spacer_template",
  "cached",
  "template",
  "file",
  "inline",
  "plain",
  "html",
  "body",
  "renderable",
  "formats",
  "variants",
  "handlers",
]

describe("actionview-no-render-option-shadowing", () => {
  test.each(RENDER_OPTIONS)("flags a local named after the `%s:` render option", (name) => {
    expectOffense(`\`${name}:\` is passed to the partial as a local, but \`${name}:\` is also a \`render\` option. The shorthand \`render "partial", ...\` form turns every keyword into a local, while \`render partial: "...", ...\` reads the same keyword as the option, so the call means something different depending on how it is written. Pass it in an explicit \`locals: { ${name}: ... }\` hash so it can only be read as a local.`)

    assertOffenses(`<%= render "card", ${name}: value %>`)
  })

  test("reports the offense on the keyword", () => {
    expectOffense('`layout:` is passed to the partial as a local, but `layout:` is also a `render` option. The shorthand `render "partial", ...` form turns every keyword into a local, while `render partial: "...", ...` reads the same keyword as the option, so the call means something different depending on how it is written. Pass it in an explicit `locals: { layout: ... }` hash so it can only be read as a local.', [1, 19])

    assertOffenses(`<%= render "card", layout: "wide" %>`)
  })

  test("flags every shadowing local in one call", () => {
    expectOffense('`spacer_template:` is passed to the partial as a local, but `spacer_template:` is also a `render` option. The shorthand `render "partial", ...` form turns every keyword into a local, while `render partial: "...", ...` reads the same keyword as the option, so the call means something different depending on how it is written. Pass it in an explicit `locals: { spacer_template: ... }` hash so it can only be read as a local.')
    expectOffense('`formats:` is passed to the partial as a local, but `formats:` is also a `render` option. The shorthand `render "partial", ...` form turns every keyword into a local, while `render partial: "...", ...` reads the same keyword as the option, so the call means something different depending on how it is written. Pass it in an explicit `locals: { formats: ... }` hash so it can only be read as a local.')

    assertOffenses(`<%= render "card", spacer_template: "sep", formats: [:html] %>`)
  })

  test("flags a shadowing local alongside an ordinary one", () => {
    expectOffense('`body:` is passed to the partial as a local, but `body:` is also a `render` option. The shorthand `render "partial", ...` form turns every keyword into a local, while `render partial: "...", ...` reads the same keyword as the option, so the call means something different depending on how it is written. Pass it in an explicit `locals: { body: ... }` hash so it can only be read as a local.')

    assertOffenses(`<%= render "card", title: @title, body: "Hello" %>`)
  })

  test("flags a shadowing local in a silent render", () => {
    expectOffense('`layout:` is passed to the partial as a local, but `layout:` is also a `render` option. The shorthand `render "partial", ...` form turns every keyword into a local, while `render partial: "...", ...` reads the same keyword as the option, so the call means something different depending on how it is written. Pass it in an explicit `locals: { layout: ... }` hash so it can only be read as a local.')

    assertOffenses(`<% render "card", layout: "wide" %>`)
  })

  test("points a render with a block at the `layout:` form", () => {
    expectOffense('`layout:` is passed to the partial as a local, but `layout:` is also a `render` option. The shorthand `render "partial", ... do` form turns every keyword into a local, while `render layout: "...", ... do` reads the same keyword as the option, so the call means something different depending on how it is written. Pass it in an explicit `locals: { layout: ... }` hash so it can only be read as a local.')

    assertOffenses(dedent`
      <%= render "card", layout: "wide" do %>
        Hello
      <% end %>
    `)
  })

  test("does not flag a block render that already uses the `layout:` form", () => {
    assertNoOffenses(dedent`
      <%= render layout: "card", locals: { body: "Hello" } do %>
        Hello
      <% end %>
    `)
  })

  test("flags a render nested in markup", () => {
    expectOffense('`layout:` is passed to the partial as a local, but `layout:` is also a `render` option. The shorthand `render "partial", ...` form turns every keyword into a local, while `render partial: "...", ...` reads the same keyword as the option, so the call means something different depending on how it is written. Pass it in an explicit `locals: { layout: ... }` hash so it can only be read as a local.')

    assertOffenses(dedent`
      <div class="page">
        <%= render "card", layout: "wide" %>
      </div>
    `)
  })

  test("does not flag `status:`, `location:` or `content_type:`, which `render` ignores in a view", () => {
    assertNoOffenses(`<%= render "card", status: :ok, location: "/", content_type: "text/plain" %>`)
  })

  test("does not flag render options used as options", () => {
    assertNoOffenses(`<%= render partial: "card", layout: "wide" %>`)
  })

  test("does not flag a collection render in the keyword form", () => {
    assertNoOffenses(`<%= render partial: "card", collection: @products, as: :item %>`)
  })

  test("does not flag ordinary locals", () => {
    assertNoOffenses(`<%= render "card", title: "Hi", user: @user %>`)
  })

  test("does not flag a render without locals", () => {
    assertNoOffenses(`<%= render "card" %>`)
  })

  test("does not flag a local whose name merely starts with an option name", () => {
    assertNoOffenses(`<%= render "card", layout_name: "wide", collection_size: 3 %>`)
  })

  test("does not flag an option name inside an explicit locals hash", () => {
    assertNoOffenses(`<%= render partial: "card", locals: { object: @product } %>`)
  })

  test("does not flag option names inside an explicit locals hash alongside others", () => {
    assertNoOffenses(`<%= render partial: "card", locals: { layout: "wide", collection: @items } %>`)
  })
})
