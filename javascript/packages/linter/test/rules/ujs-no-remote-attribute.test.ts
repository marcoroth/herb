import dedent from "dedent"
import { beforeAll, describe, expect, test } from "vitest"

import { Herb } from "@herb-tools/node-wasm"

import { UJSNoRemoteAttributeRule } from "../../src/rules/ujs-no-remote-attribute.js"
import { Linter } from "../../src/linter.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectWarning, assertOffenses } = createLinterTest(UJSNoRemoteAttributeRule)

const ATTRIBUTE_MESSAGE = "`data-remote` is a deprecated `@rails/ujs` attribute. Turbo handles links and form submissions by default, so remove it once the app has migrated from `@rails/ujs` to Turbo."
const OPTION_MESSAGE = "This option renders `data-remote`, a deprecated `@rails/ujs` attribute. Turbo handles links and form submissions by default, so remove it once the app has migrated from `@rails/ujs` to Turbo."
const LOCAL_OPTION_MESSAGE = "This option renders `data-remote`, a deprecated `@rails/ujs` attribute. Use the top-level option `local: true` instead once the app has migrated from `@rails/ujs` to Turbo."

describe("ujs-no-remote-attribute", () => {
  describe("HTML attributes", () => {
    test("passes when the attribute is absent", () => {
      expectNoOffenses(`<a href="/posts">Load posts</a>`)
    })

    test("passes for a near-miss attribute name", () => {
      expectNoOffenses(`<a href="/posts" data-remotes="true">Load posts</a>`)
    })

    test("passes for the attributes owned by the sibling rules", () => {
      expectNoOffenses(`<a href="/posts/1" data-method="delete" data-confirm="Sure?" data-disable-with="Saving...">Delete</a>`)
    })

    test("fails for `data-remote`", () => {
      expectWarning(ATTRIBUTE_MESSAGE, { line: 1, column: 17 })

      assertOffenses(`<a href="/posts" data-remote="true">Load posts</a>`)
    })

    test("fails for a value-less attribute", () => {
      expectWarning(ATTRIBUTE_MESSAGE)

      assertOffenses(`<a href="/posts" data-remote>Load posts</a>`)
    })
  })

  describe("Action View helpers", () => {
    test("passes without the option", () => {
      expectNoOffenses(`<%= link_to "Load posts", posts_path %>`)
    })

    test("fails for the `remote:` option on `link_to`", () => {
      expectWarning(OPTION_MESSAGE)

      assertOffenses(`<%= link_to "Load posts", posts_path, remote: true %>`)
    })

    test("fails for a dynamic `remote:` option on `link_to`", () => {
      expectWarning(OPTION_MESSAGE)

      assertOffenses(`<%= link_to "Load posts", posts_path, remote: remote? %>`)
    })

    test("passes for `remote: false` on `link_to`", () => {
      expectNoOffenses(`<%= link_to "Load posts", posts_path, remote: false %>`)
    })

    test("fails for the `data: { remote: ... }` option on `link_to`", () => {
      expectWarning(OPTION_MESSAGE)

      assertOffenses(`<%= link_to "Load posts", posts_path, data: { remote: true } %>`)
    })

    test("fails for the `remote:` option on `link_to_if`", () => {
      expectWarning(OPTION_MESSAGE)

      assertOffenses(`<%= link_to_if cond, "Load posts", posts_path, remote: true %>`)
    })

    test("fails for the `remote:` option on `link_to_unless`", () => {
      expectWarning(OPTION_MESSAGE)

      assertOffenses(`<%= link_to_unless cond, "Load posts", posts_path, remote: true %>`)
    })

    test("fails for the `remote:` option on `link_to_unless_current`", () => {
      expectWarning(OPTION_MESSAGE)

      assertOffenses(`<%= link_to_unless_current "Load posts", posts_path, remote: true %>`)
    })

    test("fails for the `remote:` option on `form_for`", () => {
      expectWarning(OPTION_MESSAGE)

      assertOffenses(`<%= form_for @post, remote: true do |f| %><% end %>`)
    })

    test("passes for the `remote:` option on `form_with`, which ignores it", () => {
      expectNoOffenses(`<%= form_with model: @post, remote: true do |f| %><% end %>`)
    })

    test("passes for the `remote:` option on `mail_to`, which renders a plain `remote` attribute", () => {
      expectNoOffenses(`<%= mail_to "a@b.com", "Mail", remote: true %>`)
    })

    test("passes for the `remote:` option on `phone_to`, which renders a plain `remote` attribute", () => {
      expectNoOffenses(`<%= phone_to "555-1234", "Call", remote: true %>`)
    })

    test("passes for the `remote:` option on `sms_to`, which renders a plain `remote` attribute", () => {
      expectNoOffenses(`<%= sms_to "555-1234", "Text", remote: true %>`)
    })

    test("fails for the `data: { remote: ... }` option on `form_with`", () => {
      expectWarning(OPTION_MESSAGE)

      assertOffenses(`<%= form_with model: @post, data: { remote: true } do |f| %><% end %>`)
    })

    test("fails for the `remote:` option on `button_to`", () => {
      expectWarning(OPTION_MESSAGE)

      assertOffenses(`<%= button_to "Delete", post_path(@post), remote: true %>`)
    })

    test("fails for the `remote:` option on `form_tag`", () => {
      expectWarning(OPTION_MESSAGE)

      assertOffenses(`<%= form_tag "/posts", remote: true do %><% end %>`)
    })

    test("fails for `data: { remote: ... }` on `tag.a`", () => {
      expectWarning(OPTION_MESSAGE)

      assertOffenses(`<%= tag.a "Load posts", href: posts_path, data: { remote: true } %>`)
    })

    test("fails for literal `local: false` and `local: nil` on `form_with`", () => {
      expectWarning(LOCAL_OPTION_MESSAGE, { line: 1, column: 28 })
      expectWarning(LOCAL_OPTION_MESSAGE, { line: 3, column: 28 })

      assertOffenses(dedent`
        <%= form_with model: @post, local: false do |f| %>
        <% end %>
        <%= form_with model: @post, local: nil %>
      `)
    })

    test("passes for bare `form_with` and other `local:` values", () => {
      expectNoOffenses(dedent`
        <%= form_with %>
        <%= form_with model: @post, local: true %>
        <%= form_with model: @post, local: !modal? %>
      `)
    })

    test("fails for `html: { remote: ... }` on `form_with` and `form_for`", () => {
      expectWarning(LOCAL_OPTION_MESSAGE, { line: 1, column: 36 })
      expectWarning(OPTION_MESSAGE, { line: 2, column: 28 })

      assertOffenses(dedent`
        <%= form_with model: @post, html: { remote: true } %>
        <%= form_for @post, html: { remote: true } %>
      `)
    })

    test("passes for a dynamic `html:` option, `remote: false` in `html:` and other helpers", () => {
      expectNoOffenses(dedent`
        <%= form_with model: @post, html: form_options %>
        <%= form_with model: @post, html: { remote: false } %>
        <%= form_for @post, html: { remote: false } %>
        <%= form_for @post, html: { remote: nil } %>
        <%= form_for @post, local: false %>
        <%= form_tag "/posts", local: false, html: { remote: true } %>
      `)
    })

    test("passes for form options on calls with a receiver", () => {
      expectNoOffenses(dedent`
        <%= presenter.form_with(local: false, html: { remote: true }, remote: true) %>
        <%= presenter.form_for(@post, html: { remote: true }) %>
      `)
    })

    test("passes for the `remote:` option on `tag.form`", () => {
      expectNoOffenses(`<%= tag.form remote: true %>`)
    })

    test("passes for the `remote:` option on `content_tag`", () => {
      expectNoOffenses(`<%= content_tag :form, "Content", remote: true %>`)
    })

    test("passes for the `remote:` option on `tag.attributes`", () => {
      expectNoOffenses(`<form <%= tag.attributes(remote: true) %>></form>`)
    })

    test("passes for a `remote:` keyword on a non-helper call", () => {
      expectNoOffenses(`<%= presenter.build(remote: true) %>`)
    })

    test("passes for a `data:` hash nested in another option", () => {
      expectNoOffenses(`<%= render "form", locals: { data: { remote: true } } %>`)
    })
  })

  describe("conditional expressions", () => {
    test("reports each `form_with` option once with a postfix condition", () => {
      expectWarning(LOCAL_OPTION_MESSAGE, { line: 1, column: 14 })
      expectWarning(LOCAL_OPTION_MESSAGE, { line: 1, column: 36 })

      assertOffenses(`<%= form_with(local: false, html: { remote: enabled? }, remote: true) if enabled? %>`)
    })

    test("reports each form option once in a ternary inside a block", () => {
      expectWarning(LOCAL_OPTION_MESSAGE, { line: 2, column: 27 })
      expectWarning(LOCAL_OPTION_MESSAGE, { line: 2, column: 49 })
      expectWarning(OPTION_MESSAGE, { line: 2, column: 105 })

      assertOffenses(dedent`
        <% posts.each do |post| %>
          <%= enabled? ? form_with(local: false, html: { remote: true }, remote: true) : form_for(@post, html: { remote: true }) %>
        <% end %>
      `)
    })

    test("fails once for a postfix `if`", () => {
      expectWarning(OPTION_MESSAGE, { line: 1, column: 27 })

      assertOffenses(`<%= button_to "D", x_path, remote: true if x %>`)
    })

    test("fails once for a postfix `if` in a block", () => {
      expectWarning(OPTION_MESSAGE, { line: 2, column: 29 })

      assertOffenses(dedent`
        <% xs.each do |x| %>
          <%= button_to "D", x_path, remote: true if x %>
        <% end %>
      `)
    })

    test("fails once for a postfix `unless`", () => {
      expectWarning(OPTION_MESSAGE, { line: 1, column: 27 })

      assertOffenses(`<%= button_to "D", x_path, remote: true unless x %>`)
    })

    test("fails once for a postfix `unless` in a block", () => {
      expectWarning(OPTION_MESSAGE, { line: 2, column: 29 })

      assertOffenses(dedent`
        <% xs.each do |x| %>
          <%= button_to "D", x_path, remote: true unless x %>
        <% end %>
      `)
    })

    test("fails once for a ternary", () => {
      expectWarning(OPTION_MESSAGE, { line: 1, column: 36 })

      assertOffenses(`<%= x ? "a" : (link_to "D", x_path, remote: true) %>`)
    })

    test("fails once for a ternary in a block", () => {
      expectWarning(OPTION_MESSAGE, { line: 2, column: 38 })

      assertOffenses(dedent`
        <% xs.each do |x| %>
          <%= x ? "a" : (link_to "D", x_path, remote: true) %>
        <% end %>
      `)
    })

    test("fails on the line of the option for a ternary over multiple lines", () => {
      expectWarning(OPTION_MESSAGE, { line: 3, column: 23 })

      assertOffenses(dedent`
        <%= x ?
          "a" :
          link_to("D", x_path, remote: true) %>
      `)
    })

    test("fails on the column of the option after multibyte characters in a ternary", () => {
      expectWarning(OPTION_MESSAGE, { line: 1, column: 43 })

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
