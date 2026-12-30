import dedent from "dedent"
import { describe, test } from "vitest"

import { ActionViewNoControllerStateInPartialsRule } from "../../src/rules/actionview-no-controller-state-in-partials.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ActionViewNoControllerStateInPartialsRule)

describe("actionview-no-controller-state-in-partials", () => {
  test("allows locals in partials", () => {
    assertNoOffenses(dedent`
      <% if show_terms %>
        <p>Terms</p>
      <% end %>
    `, { fileName: "_form.html.erb" })
  })

  test("flags action_name", () => {
    expectOffense("Avoid reading `action_name` in partials. Pass what the partial needs in as a local instead, since the partial otherwise changes depending on which action renders it. If `action_name` is a local that the caller passes in, declare it as a strict local.", { line: 1, column: 6, endLine: 1, endColumn: 17 })

    assertOffenses(dedent`
      <% if action_name == "new" %>
        <p>Terms</p>
      <% end %>
    `, { fileName: "_form.html.erb" })
  })

  test.each(["controller_name", "controller_path", "controller"])("flags %s", name => {
    expectOffense(`Avoid reading \`${name}\` in partials. Pass what the partial needs in as a local instead, since the partial otherwise changes depending on which action renders it. If \`${name}\` is a local that the caller passes in, declare it as a strict local.`, [1, 4])

    assertOffenses(`<%= ${name} %>`, { fileName: "_navigation.html.erb" })
  })

  test("reports a call on controller once", () => {
    expectOffense("Avoid reading `controller.action_name` in partials. Pass what the partial needs in as a local instead, since the partial otherwise changes depending on which action renders it. If `controller` is a local that the caller passes in, declare it as a strict local.", { line: 1, column: 4, endLine: 1, endColumn: 26 })
    expectOffense("Avoid reading `controller.controller_name` in partials. Pass what the partial needs in as a local instead, since the partial otherwise changes depending on which action renders it. If `controller` is a local that the caller passes in, declare it as a strict local.", [2, 4])
    expectOffense("Avoid reading `controller&.controller_path` in partials. Pass what the partial needs in as a local instead, since the partial otherwise changes depending on which action renders it. If `controller` is a local that the caller passes in, declare it as a strict local.", [3, 4])
    expectOffense("Avoid reading `controller.class` in partials. Pass what the partial needs in as a local instead, since the partial otherwise changes depending on which action renders it. If `controller` is a local that the caller passes in, declare it as a strict local.", [4, 4])

    assertOffenses(dedent`
      <%= controller.action_name.humanize %>
      <%= controller.controller_name == "products" %>
      <%= controller&.controller_path %>
      <%= controller.class.name %>
    `, { fileName: "_navigation.html.erb" })
  })

  test("reports a chain on a name without the rest of the chain", () => {
    expectOffense("Avoid reading `controller_name.humanize` in partials. Pass what the partial needs in as a local instead, since the partial otherwise changes depending on which action renders it. If `controller_name` is a local that the caller passes in, declare it as a strict local.", [1, 4])

    assertOffenses("<%= controller_name.humanize.pluralize %>", { fileName: "_pagination.html.erb" })
  })

  test("reports each read in the order of the source", () => {
    expectOffense("Avoid reading `controller_name` in partials. Pass what the partial needs in as a local instead, since the partial otherwise changes depending on which action renders it. If `controller_name` is a local that the caller passes in, declare it as a strict local.", [1, 6])
    expectOffense("Avoid reading `action_name` in partials. Pass what the partial needs in as a local instead, since the partial otherwise changes depending on which action renders it. If `action_name` is a local that the caller passes in, declare it as a strict local.", [1, 39])

    assertOffenses(dedent`
      <% if controller_name == "products" && action_name == "index" %>
        <p>Products</p>
      <% end %>
    `, { fileName: "_navigation.html.erb" })
  })

  test("flags reads as arguments, in arrays and in attribute values", () => {
    expectOffense("Avoid reading `action_name` in partials. Pass what the partial needs in as a local instead, since the partial otherwise changes depending on which action renders it. If `action_name` is a local that the caller passes in, declare it as a strict local.", [1, 29])
    expectOffense("Avoid reading `action_name.in?` in partials. Pass what the partial needs in as a local instead, since the partial otherwise changes depending on which action renders it. If `action_name` is a local that the caller passes in, declare it as a strict local.", [2, 4])
    expectOffense("Avoid reading `controller_name` in partials. Pass what the partial needs in as a local instead, since the partial otherwise changes depending on which action renders it. If `controller_name` is a local that the caller passes in, declare it as a strict local.", [3, 16])

    assertOffenses(dedent`
      <%= ["new", "edit"].include?(action_name) %>
      <%= action_name.in?(["new", "edit"]) %>
      <div class="<%= controller_name %>"></div>
    `, { fileName: "_form.html.erb" })
  })

  test("includes empty parentheses", () => {
    expectOffense("Avoid reading `action_name()` in partials. Pass what the partial needs in as a local instead, since the partial otherwise changes depending on which action renders it.", { line: 1, column: 4, endLine: 1, endColumn: 17 })

    assertOffenses("<%= action_name() %>", { fileName: "_form.html.erb" })
  })

  test("flags the shorthand hash syntax", () => {
    expectOffense("Avoid reading `controller_path` in partials. Pass what the partial needs in as a local instead, since the partial otherwise changes depending on which action renders it. If `controller_path` is a local that the caller passes in, declare it as a strict local.", { line: 1, column: 20, endLine: 1, endColumn: 35 })

    assertOffenses('<%= render("items", controller_path:) %>', { fileName: "_menu.html.erb" })
  })

  test("flags a strict locals default", () => {
    expectOffense("Avoid defaulting `section` to `controller_name` in partials. Make `section` a required local and pass it from the caller, since the partial otherwise changes depending on which action renders it.", [1, 22])

    assertOffenses(dedent`
      <%# locals: (section: controller_name) %>

      <%= section %>
    `, { fileName: "_navigation.html.erb" })
  })

  test("does not suggest a strict local for self.action_name or a strict declaration", () => {
    expectOffense("Avoid reading `self.action_name` in partials. Pass what the partial needs in as a local instead, since the partial otherwise changes depending on which action renders it.", [3, 4])
    expectOffense("Avoid reading `controller_name` in partials. Pass what the partial needs in as a local instead, since the partial otherwise changes depending on which action renders it.", [4, 4])

    assertOffenses(dedent`
      <%# locals: (title:) %>

      <%= self.action_name %>
      <%= controller_name %>
    `, { fileName: "_navigation.html.erb" })
  })

  test("does not flag strict locals with the same name", () => {
    assertNoOffenses(dedent`
      <%# locals: (action_name:, controller: nil) %>

      <%= action_name %>
      <%= controller.title %>
    `, { fileName: "_audit.html.erb" })
  })

  test("still flags controller_name when only action_name is a strict local", () => {
    expectOffense("Avoid reading `controller_name` in partials. Pass what the partial needs in as a local instead, since the partial otherwise changes depending on which action renders it.", [3, 4])

    assertOffenses(dedent`
      <%# locals: (action_name:) %>

      <%= controller_name %> <%= action_name %>
    `, { fileName: "_audit.html.erb" })
  })

  test("does not flag the implicit local of a partial named controller", () => {
    assertNoOffenses("<%= controller.title %>", { fileName: "app/views/controllers/_controller.html.erb" })
  })

  test("does not flag local variables and block arguments", () => {
    assertNoOffenses(dedent`
      <% action_name = audit.label %>
      <%= action_name %>
      <% controllers.each do |controller| %>
        <%= controller.title %>
      <% end %>
    `, { fileName: "_audit.html.erb" })
  })

  test("does not flag other receivers, longer names and options", () => {
    assertNoOffenses(dedent`
      <%= audit.action_name %>
      <%= audit.controller.title %>
      <%= controller_names %>
      <%= render "summary", action_name: audit.label %>
      <%= tag.div data: { controller: "dropdown" } %>
      <%= url_for(controller: "products", action: "index") %>
    `, { fileName: "_audit.html.erb" })
  })

  test("does not flag comments, strings, text and attributes", () => {
    assertNoOffenses(dedent`
      <%# action_name is passed in %>
      <%= "controller_name" %>
      <p>action_name</p>
      <div data-controller="dropdown"></div>
    `, { fileName: "_audit.html.erb" })
  })

  test("does not flag views, layouts and unnamed templates", () => {
    assertNoOffenses("<%= action_name %>", { fileName: "app/views/products/show.html.erb" })
    assertNoOffenses("<%= controller_name %>", { fileName: "app/views/layouts/application.html.erb" })
    assertNoOffenses("<%= controller_name %>")
  })
})
