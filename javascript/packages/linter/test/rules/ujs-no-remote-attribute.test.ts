import dedent from "dedent"
import { beforeAll, describe, expect, test } from "vitest"

import { Herb } from "@herb-tools/node-wasm"

import { UJSNoRemoteAttributeRule } from "../../src/rules/ujs-no-remote-attribute.js"
import { Linter } from "../../src/linter.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(UJSNoRemoteAttributeRule)

describe("ujs-no-remote-attribute", () => {
  describe("HTML attributes", () => {
    test("passes when the attribute is absent", () => {
      assertNoOffenses(`<a href="/posts">Load posts</a>`)
    })

    test("passes for a near-miss attribute name", () => {
      assertNoOffenses(`<a href="/posts" data-remotes="true">Load posts</a>`)
    })

    test("passes for the attributes owned by the sibling rules", () => {
      assertNoOffenses(`<a href="/posts/1" data-method="delete" data-confirm="Sure?" data-disable-with="Saving...">Delete</a>`)
    })

    test("fails for `data-remote`", () => {
      expectOffense("`data-remote` is a deprecated `@rails/ujs` attribute. Turbo handles links and form submissions by default, so remove it once the app has migrated from `@rails/ujs` to Turbo.", { line: 1, column: 17 })

      assertOffenses(`<a href="/posts" data-remote="true">Load posts</a>`)
    })

    test("fails for a value-less attribute", () => {
      expectOffense("`data-remote` is a deprecated `@rails/ujs` attribute. Turbo handles links and form submissions by default, so remove it once the app has migrated from `@rails/ujs` to Turbo.")

      assertOffenses(`<a href="/posts" data-remote>Load posts</a>`)
    })
  })

  describe("Action View helpers", () => {
    test("passes without the option", () => {
      assertNoOffenses(`<%= link_to "Load posts", posts_path %>`)
    })

    test("fails for the `remote:` option on `link_to`", () => {
      expectOffense("This option renders `data-remote`, a deprecated `@rails/ujs` attribute. Turbo handles links and form submissions by default, so remove it once the app has migrated from `@rails/ujs` to Turbo.")

      assertOffenses(`<%= link_to "Load posts", posts_path, remote: true %>`)
    })

    test("fails for the `data: { remote: ... }` option on `link_to`", () => {
      expectOffense("This option renders `data-remote`, a deprecated `@rails/ujs` attribute. Turbo handles links and form submissions by default, so remove it once the app has migrated from `@rails/ujs` to Turbo.")

      assertOffenses(`<%= link_to "Load posts", posts_path, data: { remote: true } %>`)
    })

    test("fails for the `remote:` option on `form_with`", () => {
      expectOffense("This option renders `data-remote`, a deprecated `@rails/ujs` attribute. Turbo handles links and form submissions by default, so remove it once the app has migrated from `@rails/ujs` to Turbo.")

      assertOffenses(`<%= form_with model: @post, remote: true do |f| %><% end %>`)
    })

    test("fails for the `remote:` option on `mail_to`", () => {
      expectOffense("This option renders `data-remote`, a deprecated `@rails/ujs` attribute. Turbo handles links and form submissions by default, so remove it once the app has migrated from `@rails/ujs` to Turbo.")

      assertOffenses(`<%= mail_to "a@b.com", "Mail", remote: true %>`)
    })

    // Unlike `method:`, `remote:` applied to real forms too, so the helper set here
    // is derived from every Action View helper rendering an `<a>` or a `<form>`.
    test("fails for the `remote:` option on `button_to`", () => {
      expectOffense("This option renders `data-remote`, a deprecated `@rails/ujs` attribute. Turbo handles links and form submissions by default, so remove it once the app has migrated from `@rails/ujs` to Turbo.")

      assertOffenses(`<%= button_to "Delete", post_path(@post), remote: true %>`)
    })

    test("fails for the `remote:` option on `form_tag`", () => {
      expectOffense("This option renders `data-remote`, a deprecated `@rails/ujs` attribute. Turbo handles links and form submissions by default, so remove it once the app has migrated from `@rails/ujs` to Turbo.")

      assertOffenses(`<%= form_tag "/posts", remote: true do %><% end %>`)
    })

    test("fails for `data: { remote: ... }` on `tag.a`", () => {
      expectOffense("This option renders `data-remote`, a deprecated `@rails/ujs` attribute. Turbo handles links and form submissions by default, so remove it once the app has migrated from `@rails/ujs` to Turbo.")

      assertOffenses(`<%= tag.a "Load posts", href: posts_path, data: { remote: true } %>`)
    })

    test("passes for a `remote:` keyword on a non-helper call", () => {
      assertNoOffenses(`<%= presenter.build(remote: true) %>`)
    })

    test("passes for a `data:` hash nested in another option", () => {
      assertNoOffenses(`<%= render "form", locals: { data: { remote: true } } %>`)
    })
  })

  describe("conditional expressions", () => {
    test("fails once for a postfix `if`", () => {
      expectOffense("This option renders `data-remote`, a deprecated `@rails/ujs` attribute. Turbo handles links and form submissions by default, so remove it once the app has migrated from `@rails/ujs` to Turbo.", { line: 1, column: 27 })

      assertOffenses(`<%= button_to "D", x_path, remote: true if x %>`)
    })

    test("fails once for a postfix `if` in a block", () => {
      expectOffense("This option renders `data-remote`, a deprecated `@rails/ujs` attribute. Turbo handles links and form submissions by default, so remove it once the app has migrated from `@rails/ujs` to Turbo.", { line: 2, column: 29 })

      assertOffenses(dedent`
        <% xs.each do |x| %>
          <%= button_to "D", x_path, remote: true if x %>
        <% end %>
      `)
    })

    test("fails once for a postfix `unless`", () => {
      expectOffense("This option renders `data-remote`, a deprecated `@rails/ujs` attribute. Turbo handles links and form submissions by default, so remove it once the app has migrated from `@rails/ujs` to Turbo.", { line: 1, column: 27 })

      assertOffenses(`<%= button_to "D", x_path, remote: true unless x %>`)
    })

    test("fails once for a postfix `unless` in a block", () => {
      expectOffense("This option renders `data-remote`, a deprecated `@rails/ujs` attribute. Turbo handles links and form submissions by default, so remove it once the app has migrated from `@rails/ujs` to Turbo.", { line: 2, column: 29 })

      assertOffenses(dedent`
        <% xs.each do |x| %>
          <%= button_to "D", x_path, remote: true unless x %>
        <% end %>
      `)
    })

    test("fails once for a ternary", () => {
      expectOffense("This option renders `data-remote`, a deprecated `@rails/ujs` attribute. Turbo handles links and form submissions by default, so remove it once the app has migrated from `@rails/ujs` to Turbo.", { line: 1, column: 36 })

      assertOffenses(`<%= x ? "a" : (link_to "D", x_path, remote: true) %>`)
    })

    test("fails once for a ternary in a block", () => {
      expectOffense("This option renders `data-remote`, a deprecated `@rails/ujs` attribute. Turbo handles links and form submissions by default, so remove it once the app has migrated from `@rails/ujs` to Turbo.", { line: 2, column: 38 })

      assertOffenses(dedent`
        <% xs.each do |x| %>
          <%= x ? "a" : (link_to "D", x_path, remote: true) %>
        <% end %>
      `)
    })

    test("fails on the line of the option for a ternary over multiple lines", () => {
      expectOffense("This option renders `data-remote`, a deprecated `@rails/ujs` attribute. Turbo handles links and form submissions by default, so remove it once the app has migrated from `@rails/ujs` to Turbo.", { line: 3, column: 23 })

      assertOffenses(dedent`
        <%= x ?
          "a" :
          link_to("D", x_path, remote: true) %>
      `)
    })

    test("fails on the column of the option after multibyte characters in a ternary", () => {
      expectOffense("This option renders `data-remote`, a deprecated `@rails/ujs` attribute. Turbo handles links and form submissions by default, so remove it once the app has migrated from `@rails/ujs` to Turbo.", { line: 1, column: 43 })

      assertOffenses(`<%= x == "éé" ? "a" : link_to("D", x_path, remote: true) %>`)
    })
  })

  describe("with the raw linter", () => {
    beforeAll(async () => {
      await Herb.load()
    })

    test("tags offenses as deprecated", () => {
      const linter = new Linter(Herb, [UJSNoRemoteAttributeRule])
      const result = linter.lint(`<a href="/posts" data-remote="true">Load posts</a>`)

      expect(result.offenses).toHaveLength(1)
      expect(result.offenses[0].tags).toEqual(["deprecated"])
      expect(result.offenses[0].severity).toBe("warning")
    })

    test("reports the option only once", () => {
      const linter = new Linter(Herb, [UJSNoRemoteAttributeRule])
      const result = linter.lint(`<%= link_to "Load posts", posts_path, remote: true %>`)

      expect(result.offenses).toHaveLength(1)
    })
  })
})
