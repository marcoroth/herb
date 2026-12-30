import dedent from "dedent"
import { beforeAll, describe, expect, test } from "vitest"

import { PartialIndex } from "@herb-tools/analysis"
import { Herb } from "@herb-tools/node-wasm"
import { Linter } from "../../src/linter.js"
import { ActionViewNoStrictLocalsErrorRule } from "../../src/rules/actionview-no-strict-locals-error.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

import type { PartialDeclaration } from "@herb-tools/analysis"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ActionViewNoStrictLocalsErrorRule)

function declaration(file: string, locals: PartialDeclaration["locals"], overrides: Partial<PartialDeclaration> = {}): PartialDeclaration {
  return { file, hasDeclaration: true, hasKeywordRest: false, locals, ...overrides }
}

const partials = new PartialIndex(["app/views"], new Map([
  ["users/card", declaration("app/views/users/_card.html.erb", [
    { name: "user", required: true },
    { name: "size", required: false },
  ])],
  ["users/avatar", declaration("app/views/users/_avatar.html.erb", [
    { name: "user", required: true },
    { name: "shape", required: true },
    { name: "border", required: true },
  ])],
  ["application/flash", declaration("app/views/application/_flash.html.erb", [
    { name: "message", required: true },
  ])],
  ["posts/plain", declaration("app/views/posts/_plain.html.erb", [], { hasDeclaration: false })],
  ["posts/loose", declaration("app/views/posts/_loose.html.erb", [
    { name: "post", required: true },
  ], { hasKeywordRest: true })],
]))

const context = { fileName: "app/views/posts/index.html.erb", partials }

describe("actionview-no-strict-locals-error", () => {
  test("flags a render call that omits a required local", () => {
    expectOffense("The partial `users/card` requires the `user:` local to be passed. Rails raises an `ActionView::StrictLocalsError` when a required local is missing, so add it to this `render` call.")

    assertOffenses(`<%= render "users/card" %>`, context)
  })

  test("reports the offense on the partial name", () => {
    expectOffense("The partial `users/card` requires the `user:` local to be passed. Rails raises an `ActionView::StrictLocalsError` when a required local is missing, so add it to this `render` call.", [1, 11])

    assertOffenses(`<%= render "users/card" %>`, context)
  })

  test("lists two missing locals", () => {
    expectOffense("The partial `users/avatar` requires the `shape:` and `border:` locals to be passed. Rails raises an `ActionView::StrictLocalsError` when a required local is missing, so add them to this `render` call.")

    assertOffenses(`<%= render "users/avatar", user: user %>`, context)
  })

  test("lists three missing locals", () => {
    expectOffense("The partial `users/avatar` requires the `user:`, `shape:` and `border:` locals to be passed. Rails raises an `ActionView::StrictLocalsError` when a required local is missing, so add them to this `render` call.")

    assertOffenses(`<%= render "users/avatar" %>`, context)
  })

  test("flags the explicit partial form", () => {
    expectOffense("The partial `users/card` requires the `user:` local to be passed. Rails raises an `ActionView::StrictLocalsError` when a required local is missing, so add it to this `render` call.")

    assertOffenses(`<%= render partial: "users/card", locals: { size: 2 } %>`, context)
  })

  test("flags a render nested in markup", () => {
    expectOffense("The partial `users/card` requires the `user:` local to be passed. Rails raises an `ActionView::StrictLocalsError` when a required local is missing, so add it to this `render` call.")

    assertOffenses(dedent`
      <div class="cards">
        <%= render "users/card", size: 2 %>
      </div>
    `, context)
  })

  test("flags a render in a block whose result is assigned", () => {
    expectOffense("The partial `users/card` requires the `user:` local to be passed. Rails raises an `ActionView::StrictLocalsError` when a required local is missing, so add it to this `render` call.")

    assertOffenses(dedent`
      <% content = capture do %>
        <%= render "users/card", size: 2 %>
      <% end %>
    `, context)
  })

  test("does not flag a render call that passes the required local", () => {
    assertNoOffenses(`<%= render "users/card", user: user %>`, context)
  })

  test("does not flag the explicit partial form with the required local", () => {
    assertNoOffenses(`<%= render partial: "users/card", locals: { user: user } %>`, context)
  })

  test("does not flag a missing optional local", () => {
    assertNoOffenses(`<%= render "users/card", user: user %>`, context)
  })

  test("resolves a bare partial name against the rendering template's directory", () => {
    expectOffense("The partial `card` requires the `user:` local to be passed. Rails raises an `ActionView::StrictLocalsError` when a required local is missing, so add it to this `render` call.")

    assertOffenses(`<%= render "card" %>`, { fileName: "app/views/users/show.html.erb", partials })
  })

  test("resolves a bare partial name through the application directory", () => {
    expectOffense("The partial `flash` requires the `message:` local to be passed. Rails raises an `ActionView::StrictLocalsError` when a required local is missing, so add it to this `render` call.")

    assertOffenses(`<%= render "flash" %>`, context)
  })

  test("does not flag a partial without a strict locals declaration", () => {
    assertNoOffenses(`<%= render "posts/plain" %>`, context)
  })

  test("still flags a required local when the declaration has a keyword rest", () => {
    expectOffense("The partial `posts/loose` requires the `post:` local to be passed. Rails raises an `ActionView::StrictLocalsError` when a required local is missing, so add it to this `render` call.")

    assertOffenses(`<%= render "posts/loose" %>`, context)
  })

  test("does not flag a partial that cannot be resolved", () => {
    assertNoOffenses(`<%= render "users/missing" %>`, context)
  })

  test("does not flag a dynamic partial name", () => {
    assertNoOffenses(`<%= render partial_name %>`, context)
  })

  test("does not flag an interpolated partial name", () => {
    assertNoOffenses('<%= render "users/#{kind}" %>', context)
  })

  test("does not flag a keyword splat", () => {
    assertNoOffenses(`<%= render "users/card", **locals %>`, context)
  })

  test("does not flag a splat inside the locals hash", () => {
    assertNoOffenses(`<%= render partial: "users/card", locals: { **locals } %>`, context)
  })

  test("does not flag a locals hash that is not a literal", () => {
    assertNoOffenses(`<%= render partial: "users/card", locals: locals_hash %>`, context)
  })

  test("does not flag a collection render", () => {
    assertNoOffenses(`<%= render partial: "users/card", collection: @users %>`, context)
  })

  test("does not flag an object render", () => {
    assertNoOffenses(`<%= render partial: "users/card", object: @user %>`, context)
  })

  test("does not treat exponentiation as a splat", () => {
    expectOffense("The partial `users/card` requires the `user:` local to be passed. Rails raises an `ActionView::StrictLocalsError` when a required local is missing, so add it to this `render` call.")

    assertOffenses(`<%= render "users/card", size: 2 ** 3 %>`, context)
  })

  test("flags a local the partial does not declare", () => {
    expectOffense("The partial `users/card` does not declare the `color:` local. Rails raises an `ActionView::StrictLocalsError` when a caller passes an undeclared local, so remove it from this `render` call, or add it to the partial's `<%# locals: () %>` declaration.")

    assertOffenses(`<%= render "users/card", user: user, color: "red" %>`, context)
  })

  test("reports the offense on the undeclared local", () => {
    expectOffense("The partial `users/card` does not declare the `color:` local. Rails raises an `ActionView::StrictLocalsError` when a caller passes an undeclared local, so remove it from this `render` call, or add it to the partial's `<%# locals: () %>` declaration.", [1, 37])

    assertOffenses(`<%= render "users/card", user: user, color: "red" %>`, context)
  })

  test("reports each undeclared local separately", () => {
    expectOffense("The partial `users/card` does not declare the `color:` local. Rails raises an `ActionView::StrictLocalsError` when a caller passes an undeclared local, so remove it from this `render` call, or add it to the partial's `<%# locals: () %>` declaration.")
    expectOffense("The partial `users/card` does not declare the `shape:` local. Rails raises an `ActionView::StrictLocalsError` when a caller passes an undeclared local, so remove it from this `render` call, or add it to the partial's `<%# locals: () %>` declaration.")

    assertOffenses(`<%= render "users/card", user: user, color: "red", shape: "round" %>`, context)
  })

  test("flags an undeclared local in the explicit partial form", () => {
    expectOffense("The partial `users/card` does not declare the `color:` local. Rails raises an `ActionView::StrictLocalsError` when a caller passes an undeclared local, so remove it from this `render` call, or add it to the partial's `<%# locals: () %>` declaration.")

    assertOffenses(`<%= render partial: "users/card", locals: { user: user, color: "red" } %>`, context)
  })

  test("reports a missing and an undeclared local from the same call", () => {
    expectOffense("The partial `users/card` requires the `user:` local to be passed. Rails raises an `ActionView::StrictLocalsError` when a required local is missing, so add it to this `render` call.")
    expectOffense("The partial `users/card` does not declare the `color:` local. Rails raises an `ActionView::StrictLocalsError` when a caller passes an undeclared local, so remove it from this `render` call, or add it to the partial's `<%# locals: () %>` declaration.")

    assertOffenses(`<%= render "users/card", color: "red" %>`, context)
  })

  test("does not flag an optional local that the partial declares", () => {
    assertNoOffenses(`<%= render "users/card", user: user, size: 2 %>`, context)
  })

  test("does not flag undeclared locals when the declaration has a keyword rest", () => {
    assertNoOffenses(`<%= render "posts/loose", post: post, anything: 1 %>`, context)
  })

  test("does not flag undeclared locals for a partial without a declaration", () => {
    assertNoOffenses(`<%= render "posts/plain", anything: 1 %>`, context)
  })

  test("does not flag undeclared locals behind a keyword splat", () => {
    assertNoOffenses(`<%= render "users/card", user: user, **extra %>`, context)
  })

  test("does not flag undeclared locals for an unresolvable partial", () => {
    assertNoOffenses(`<%= render "users/missing", anything: 1 %>`, context)
  })

  test("does not flag undeclared locals on a collection render", () => {
    assertNoOffenses(`<%= render partial: "users/card", collection: @users, locals: { anything: 1 } %>`, context)
  })

  test("does not run without a partial index", () => {
    assertNoOffenses(`<%= render "users/card" %>`, { fileName: "app/views/posts/index.html.erb" })
  })

  describe("template variants", () => {
    const variantPartials = new PartialIndex(["app/views"], new Map([
      ["things/item", declaration("app/views/things/_item.html.erb", [
        { name: "a", required: true },
        { name: "b", required: true },
      ])],
    ]))

    variantPartials.update(declaration("app/views/things/_item.html+phone.erb", [
      { name: "a", required: true },
      { name: "c", required: false },
    ]))

    const phone = { fileName: "app/views/things/show.html+phone.erb", partials: variantPartials }
    const base = { fileName: "app/views/things/show.html.erb", partials: variantPartials }

    test("checks a variant caller against the partial of the same variant", () => {
      assertNoOffenses(`<%= render(partial: "things/item", locals: { a: 1 }) %>`, phone)
    })

    test("accepts a local only the variant partial declares", () => {
      assertNoOffenses(`<%= render "things/item", a: 1, c: 2 %>`, phone)
    })

    test("still checks a base caller against the base partial", () => {
      expectOffense("The partial `things/item` requires the `b:` local to be passed. Rails raises an `ActionView::StrictLocalsError` when a required local is missing, so add it to this `render` call.")

      assertOffenses(`<%= render(partial: "things/item", locals: { a: 1 }) %>`, base)
    })

    test("checks a caller of another variant against the base partial", () => {
      expectOffense("The partial `things/item` requires the `b:` local to be passed. Rails raises an `ActionView::StrictLocalsError` when a required local is missing, so add it to this `render` call.")

      assertOffenses(`<%= render(partial: "things/item", locals: { a: 1 }) %>`, { ...phone, fileName: "app/views/things/show.html+tablet.erb" })
    })
  })

  describe("absolute file names", () => {
    const absolute = {
      fileName: "/Users/dev/blog/app/views/users/index.html.erb",
      projectPath: "/Users/dev/blog",
      partials,
    }

    test("resolves an unqualified partial name from an absolute file name", () => {
      expectOffense("The partial `card` requires the `user:` local to be passed. Rails raises an `ActionView::StrictLocalsError` when a required local is missing, so add it to this `render` call.")

      assertOffenses(`<%= render "card" %>`, absolute)
    })

    test("resolves a qualified partial name from an absolute file name", () => {
      expectOffense("The partial `users/card` requires the `user:` local to be passed. Rails raises an `ActionView::StrictLocalsError` when a required local is missing, so add it to this `render` call.")

      assertOffenses(`<%= render "users/card" %>`, absolute)
    })
  })

  describe("declaration frames", () => {
    const located = new PartialIndex(["app/views"], new Map([
      ["users/card", { ...declaration("app/views/users/_card.html.erb", [{ name: "user", required: true }]), location: { line: 1, column: 0 } }],
      ["users/plain", declaration("app/views/users/_plain.html.erb", [{ name: "user", required: true }])],
    ]))

    const locatedContext = { fileName: "app/views/posts/index.html.erb", framework: "actionview" as const, partials: located }

    beforeAll(async () => {
      await Herb.load()
    })

    function offensesFor(source: string) {
      const linter = new Linter(Herb, [ActionViewNoStrictLocalsErrorRule])

      return linter.lint(source, locatedContext).offenses
    }

    test("points a missing local at the declaration it violates", () => {
      const [offense] = offensesFor(`<%= render "users/card" %>`)

      expect(offense.renderedFrom?.frames).toEqual([
        { file: "app/views/users/_card.html.erb", ancestors: [], via: "declaration", location: { line: 1, column: 0 } },
      ])
    })

    test("points an undeclared local at the declaration too", () => {
      const [offense] = offensesFor(`<%= render "users/card", user: @user, extra: 1 %>`)

      expect(offense.message).toContain("does not declare the `extra:` local")
      expect(offense.renderedFrom?.frames[0].file).toBe("app/views/users/_card.html.erb")
      expect(offense.renderedFrom?.frames[0].via).toBe("declaration")
    })

    test("omits the frame when the declaration has no recorded location", () => {
      const [offense] = offensesFor(`<%= render "users/plain" %>`)

      expect(offense.message).toContain("requires the `user:` local")
      expect(offense.renderedFrom).toBeUndefined()
    })
  })
})
