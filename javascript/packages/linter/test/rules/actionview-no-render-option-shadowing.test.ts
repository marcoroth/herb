import dedent from "dedent"
import { describe, test } from "vitest"

import { ActionViewNoRenderOptionShadowingRule } from "../../src/rules/actionview-no-render-option-shadowing.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectInfo, assertOffenses } = createLinterTest(ActionViewNoRenderOptionShadowingRule)

const blockMessage = (name: string) => `\`${name}:\` is passed to the partial as a local, but \`${name}:\` is also a \`render\` option. The shorthand \`render "partial", ... do\` form turns every keyword into a local, while \`render layout: "...", ... do\` reads the same keyword as the option, so the call means something different depending on how it is written. Pass it in an explicit \`locals: { ${name}: ... }\` hash so it can only be read as a local.`

const message = (name: string) => `\`${name}:\` is passed to the partial as a local, but \`${name}:\` is also a \`render\` option. The shorthand \`render "partial", ...\` form turns every keyword into a local, while \`render partial: "...", ...\` reads the same keyword as the option, so the call means something different depending on how it is written. Pass it in an explicit \`locals: { ${name}: ... }\` hash so it can only be read as a local.`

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
    expectInfo(message(name))

    assertOffenses(`<%= render "card", ${name}: value %>`)
  })

  test("reports the offense on the keyword", () => {
    expectInfo(message("layout"), [1, 19])

    assertOffenses(`<%= render "card", layout: "wide" %>`)
  })

  test("flags every shadowing local in one call", () => {
    expectInfo(message("spacer_template"))
    expectInfo(message("formats"))

    assertOffenses(`<%= render "card", spacer_template: "sep", formats: [:html] %>`)
  })

  test("flags a shadowing local alongside an ordinary one", () => {
    expectInfo(message("body"))

    assertOffenses(`<%= render "card", title: @title, body: "Hello" %>`)
  })

  test("flags a shadowing local in a silent render", () => {
    expectInfo(message("layout"))

    assertOffenses(`<% render "card", layout: "wide" %>`)
  })

  test("points a render with a block at the `layout:` form", () => {
    expectInfo(blockMessage("layout"))

    assertOffenses(dedent`
      <%= render "card", layout: "wide" do %>
        Hello
      <% end %>
    `)
  })

  test("does not flag a block render that already uses the `layout:` form", () => {
    expectNoOffenses(dedent`
      <%= render layout: "card", locals: { body: "Hello" } do %>
        Hello
      <% end %>
    `)
  })

  test("flags a render nested in markup", () => {
    expectInfo(message("layout"))

    assertOffenses(dedent`
      <div class="page">
        <%= render "card", layout: "wide" %>
      </div>
    `)
  })

  test("does not flag `status:`, `location:` or `content_type:`, which `render` ignores in a view", () => {
    expectNoOffenses(`<%= render "card", status: :ok, location: "/", content_type: "text/plain" %>`)
  })

  test("does not flag render options used as options", () => {
    expectNoOffenses(`<%= render partial: "card", layout: "wide" %>`)
  })

  test("does not flag a collection render in the keyword form", () => {
    expectNoOffenses(`<%= render partial: "card", collection: @products, as: :item %>`)
  })

  test("does not flag ordinary locals", () => {
    expectNoOffenses(`<%= render "card", title: "Hi", user: @user %>`)
  })

  test("does not flag a render without locals", () => {
    expectNoOffenses(`<%= render "card" %>`)
  })

  test("does not flag a local whose name merely starts with an option name", () => {
    expectNoOffenses(`<%= render "card", layout_name: "wide", collection_size: 3 %>`)
  })

  test("does not flag an option name inside an explicit locals hash", () => {
    expectNoOffenses(`<%= render partial: "card", locals: { object: @product } %>`)
  })

  test("does not flag option names inside an explicit locals hash alongside others", () => {
    expectNoOffenses(`<%= render partial: "card", locals: { layout: "wide", collection: @items } %>`)
  })
})
