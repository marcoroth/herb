import dedent from "dedent"
import { describe, test, expect, beforeAll } from "vitest"
import { Herb } from "@herb-tools/node-wasm"
import { Linter } from "../../src/linter.js"
import { ActionViewNoRenderOptionShadowingRule } from "../../src/rules/actionview-no-render-option-shadowing.js"

describe("actionview-no-render-option-shadowing autofix", () => {
  beforeAll(async () => {
    await Herb.load()
  })

  const autofix = (input: string) => new Linter(Herb, [ActionViewNoRenderOptionShadowingRule]).autofix(input, { framework: "actionview" })

  test("moves the locals into an explicit `locals:` hash", () => {
    const result = autofix(`<%= render "card", collection: @products %>`)

    expect(result.source).toBe(`<%= render partial: "card", locals: { collection: @products } %>`)
    expect(result.fixed).toHaveLength(1)
    expect(result.unfixed).toHaveLength(0)
  })

  test("moves every local, not only the shadowing one", () => {
    const result = autofix(`<%= render "card", title: @title, body: "Hello" %>`)

    expect(result.source).toBe(`<%= render partial: "card", locals: { title: @title, body: "Hello" } %>`)
    expect(result.fixed).toHaveLength(1)
  })

  test("fixes a call with several shadowing locals once", () => {
    const result = autofix(`<%= render "card", layout: "wide", object: @product %>`)

    expect(result.source).toBe(`<%= render partial: "card", locals: { layout: "wide", object: @product } %>`)
  })

  test("keeps the parentheses of a parenthesized call", () => {
    const result = autofix(`<%= render("card", layout: "wide") %>`)

    expect(result.source).toBe(`<%= render(partial: "card", locals: { layout: "wide" }) %>`)
  })

  test("keeps a keyword splat inside the locals", () => {
    const result = autofix(`<%= render "card", **options, layout: "wide" %>`)

    expect(result.source).toBe(`<%= render partial: "card", locals: { **options, layout: "wide" } %>`)
  })

  test("keeps a hash rocket key inside the locals", () => {
    const result = autofix(`<%= render "card", :layout => "wide" %>`)

    expect(result.source).toBe(`<%= render partial: "card", locals: { :layout => "wide" } %>`)
  })

  test("fixes an interpolated partial name", () => {
    const result = autofix(`<%= render "cards/#{kind}", layout: "wide" %>`)

    expect(result.source).toBe(`<%= render partial: "cards/#{kind}", locals: { layout: "wide" } %>`)
  })

  test("fixes a silent render", () => {
    const result = autofix(`<% render "card", layout: "wide" %>`)

    expect(result.source).toBe(`<% render partial: "card", locals: { layout: "wide" } %>`)
  })

  test("does not fix a render with a block, which the keyword form would render as a layout", () => {
    const input = dedent`
      <%= render "card", layout: "wide" do %>
        Hello
      <% end %>
    `

    const result = autofix(input)

    expect(result.source).toBe(input)
    expect(result.fixed).toHaveLength(0)
  })

  test("does not fix a render whose partial is not a string", () => {
    const input = `<%= render @product, layout: "wide" %>`

    expect(autofix(input).source).toBe(input)
  })
})
