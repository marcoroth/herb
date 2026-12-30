import { beforeAll, describe, expect, test } from "vitest"

import { Herb } from "@herb-tools/node-wasm"

import { UJSPreferTurboConfirmRule } from "../../src/rules/ujs-prefer-turbo-confirm.js"
import { UJSPreferTurboMethodRule } from "../../src/rules/ujs-prefer-turbo-method.js"
import { Linter } from "../../src/linter.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(UJSPreferTurboMethodRule)

describe("ujs-prefer-turbo-method", () => {
  describe("HTML attributes", () => {
    test("passes for elements without deprecated attributes", () => {
      assertNoOffenses(`<a href="/posts/1">Delete</a>`)
    })

    test("passes for the Turbo equivalent", () => {
      assertNoOffenses(`<a href="/posts/1" data-turbo-method="delete">Delete</a>`)
    })

    test("passes for a near-miss attribute name", () => {
      assertNoOffenses(`<a href="/posts/1" data-methods="delete" data-controller="confirm">Delete</a>`)
    })

    test("passes for the attributes owned by the sibling rules", () => {
      assertNoOffenses(`<a href="/posts/1" data-confirm="Sure?" data-disable-with="Saving..." data-remote="true">Delete</a>`)
    })

    test("fails for `data-method`", () => {
      expectOffense("`data-method` is a deprecated `@rails/ujs` attribute. Use `data-turbo-method` instead, which only works once the app has migrated from `@rails/ujs` to Turbo.", { line: 1, column: 19 })

      assertOffenses(`<a href="/posts/1" data-method="delete">Delete</a>`)
    })
  })

  describe("`link_to` helper", () => {
    test("passes for the Turbo equivalent", () => {
      assertNoOffenses(`<%= link_to "Delete", post_path(@post), data: { turbo_method: :delete } %>`)
    })

    test("fails for the `method:` option", () => {
      expectOffense("This option renders `data-method`, a deprecated `@rails/ujs` attribute. Use `data: { turbo_method: ... }` instead, which renders `data-turbo-method` and only works once the app has migrated from `@rails/ujs` to Turbo.", { line: 1, column: 40 })

      assertOffenses(`<%= link_to "Delete", post_path(@post), method: :delete %>`)
    })

    test("fails for the `data: { method: ... }` option", () => {
      expectOffense("This option renders `data-method`, a deprecated `@rails/ujs` attribute. Use `data: { turbo_method: ... }` instead, which renders `data-turbo-method` and only works once the app has migrated from `@rails/ujs` to Turbo.")

      assertOffenses(`<%= link_to "Delete", post_path(@post), data: { method: :delete } %>`)
    })

    test("fails for the block form", () => {
      expectOffense("This option renders `data-method`, a deprecated `@rails/ujs` attribute. Use `data: { turbo_method: ... }` instead, which renders `data-turbo-method` and only works once the app has migrated from `@rails/ujs` to Turbo.")

      assertOffenses(`<%= link_to post_path(@post), method: :delete do %>Delete<% end %>`)
    })

    test("fails for `link_to_if`", () => {
      expectOffense("This option renders `data-method`, a deprecated `@rails/ujs` attribute. Use `data: { turbo_method: ... }` instead, which renders `data-turbo-method` and only works once the app has migrated from `@rails/ujs` to Turbo.")

      assertOffenses(`<%= link_to_if cond, "Delete", post_path(@post), method: :delete %>`)
    })

    test("fails for `mail_to`", () => {
      expectOffense("This option renders `data-method`, a deprecated `@rails/ujs` attribute. Use `data: { turbo_method: ... }` instead, which renders `data-turbo-method` and only works once the app has migrated from `@rails/ujs` to Turbo.")

      assertOffenses(`<%= mail_to "support@example.com", "Mail", method: :post %>`)
    })

    // `phone_to` and `sms_to` come from deriving the helper set off the Action View
    // registry rather than hardcoding it. They pass `html_options` straight through
    // to `link_to`, so a `method:` option on them renders `data-method` too.
    test("fails for `phone_to`", () => {
      expectOffense("This option renders `data-method`, a deprecated `@rails/ujs` attribute. Use `data: { turbo_method: ... }` instead, which renders `data-turbo-method` and only works once the app has migrated from `@rails/ujs` to Turbo.")

      assertOffenses(`<%= phone_to "555-1234", "Call", method: :post %>`)
    })

    test("fails for `sms_to`", () => {
      expectOffense("This option renders `data-method`, a deprecated `@rails/ujs` attribute. Use `data: { turbo_method: ... }` instead, which renders `data-turbo-method` and only works once the app has migrated from `@rails/ujs` to Turbo.")

      assertOffenses(`<%= sms_to "555-1234", "Text", method: :post %>`)
    })
  })

  describe("other Action View helpers", () => {
    test("passes for the `method:` option on `button_to`, which renders a real form", () => {
      assertNoOffenses(`<%= button_to "Delete", post_path(@post), method: :delete %>`)
    })

    test("passes for the `method:` option on `form_with`", () => {
      assertNoOffenses(`<%= form_with model: @post, method: :patch do |f| %><% end %>`)
    })

    test("passes for a `method:` keyword on a non-helper call", () => {
      assertNoOffenses(`<%= presenter.build(method: :delete) %>`)
    })

    test("passes for a `data:` hash nested in another option", () => {
      assertNoOffenses(`<%= render "form", locals: { data: { method: :delete } } %>`)
    })
  })

  describe("with the raw linter", () => {
    beforeAll(async () => {
      await Herb.load()
    })

    test("tags offenses as deprecated", () => {
      const linter = new Linter(Herb, [UJSPreferTurboMethodRule])
      const result = linter.lint(`<a href="/posts/1" data-method="delete">Delete</a>`)

      expect(result.offenses).toHaveLength(1)
      expect(result.offenses[0].tags).toEqual(["deprecated"])
      expect(result.offenses[0].severity).toBe("warning")
    })

    test("reports the `method:` option only once", () => {
      const linter = new Linter(Herb, [UJSPreferTurboMethodRule])
      const result = linter.lint(`<%= link_to "Delete", post_path(@post), method: :delete %>`)

      expect(result.offenses).toHaveLength(1)
    })

    test("reports the `data: { method: ... }` option only once", () => {
      const linter = new Linter(Herb, [UJSPreferTurboMethodRule])
      const result = linter.lint(`<%= link_to "Delete", post_path(@post), data: { method: :delete } %>`)

      expect(result.offenses).toHaveLength(1)
    })

    test("each sibling UJS rule reports its own attribute", () => {
      const linter = new Linter(Herb, [UJSPreferTurboMethodRule, UJSPreferTurboConfirmRule])
      const result = linter.lint(`<a href="/posts/1" data-confirm="Are you sure?" data-method="delete">Delete</a>`)

      const byRule = Object.fromEntries(result.offenses.map(offense => [offense.rule, offense]))

      expect(result.offenses).toHaveLength(2)

      expect(byRule["ujs-prefer-turbo-confirm"].location.start.column).toBe(19)
      expect(byRule["ujs-prefer-turbo-method"].location.start.column).toBe(48)
    })
  })
})
