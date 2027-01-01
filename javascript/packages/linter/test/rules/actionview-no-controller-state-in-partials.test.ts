import dedent from "dedent"
import { describe, test } from "vitest"

import { ActionViewNoControllerStateInPartialsRule } from "../../src/rules/actionview-no-controller-state-in-partials.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectWarning, assertOffenses } = createLinterTest(ActionViewNoControllerStateInPartialsRule)

const REASON = "since the partial otherwise changes depending on which action renders it."

function readMessage(expression: string, localName?: string): string {
  const advice = localName ? ` If \`${localName}\` is a local that the caller passes in, declare it as a strict local.` : ""

  return `Avoid reading \`${expression}\` in partials. Pass what the partial needs in as a local instead, ${REASON}${advice}`
}

describe("actionview-no-controller-state-in-partials", () => {
  test("allows locals in partials", () => {
    expectNoOffenses(dedent`
      <% if show_terms %>
        <p>Terms</p>
      <% end %>
    `, { fileName: "_form.html.erb" })
  })

  test("flags action_name", () => {
    expectWarning(readMessage("action_name", "action_name"), { line: 1, column: 6, endLine: 1, endColumn: 17 })

    assertOffenses(dedent`
      <% if action_name == "new" %>
        <p>Terms</p>
      <% end %>
    `, { fileName: "_form.html.erb" })
  })

  test.each(["controller_name", "controller_path", "controller"])("flags %s", name => {
    expectWarning(readMessage(name, name), [1, 4])

    assertOffenses(`<%= ${name} %>`, { fileName: "_navigation.html.erb" })
  })

  test("reports a call on controller once", () => {
    expectWarning(readMessage("controller.action_name", "controller"), { line: 1, column: 4, endLine: 1, endColumn: 26 })
    expectWarning(readMessage("controller.controller_name", "controller"), [2, 4])
    expectWarning(readMessage("controller&.controller_path", "controller"), [3, 4])
    expectWarning(readMessage("controller.class", "controller"), [4, 4])

    assertOffenses(dedent`
      <%= controller.action_name.humanize %>
      <%= controller.controller_name == "products" %>
      <%= controller&.controller_path %>
      <%= controller.class.name %>
    `, { fileName: "_navigation.html.erb" })
  })

  test("reports a chain on a name without the rest of the chain", () => {
    expectWarning(readMessage("controller_name.humanize", "controller_name"), [1, 4])

    assertOffenses("<%= controller_name.humanize.pluralize %>", { fileName: "_pagination.html.erb" })
  })

  test("reports each read in the order of the source", () => {
    expectWarning(readMessage("controller_name", "controller_name"), [1, 6])
    expectWarning(readMessage("action_name", "action_name"), [1, 39])

    assertOffenses(dedent`
      <% if controller_name == "products" && action_name == "index" %>
        <p>Products</p>
      <% end %>
    `, { fileName: "_navigation.html.erb" })
  })

  test("flags reads as arguments, in arrays and in attribute values", () => {
    expectWarning(readMessage("action_name", "action_name"), [1, 29])
    expectWarning(readMessage("action_name.in?", "action_name"), [2, 4])
    expectWarning(readMessage("controller_name", "controller_name"), [3, 16])

    assertOffenses(dedent`
      <%= ["new", "edit"].include?(action_name) %>
      <%= action_name.in?(["new", "edit"]) %>
      <div class="<%= controller_name %>"></div>
    `, { fileName: "_form.html.erb" })
  })

  test("includes empty parentheses", () => {
    expectWarning(readMessage("action_name()"), { line: 1, column: 4, endLine: 1, endColumn: 17 })

    assertOffenses("<%= action_name() %>", { fileName: "_form.html.erb" })
  })

  test("flags the shorthand hash syntax", () => {
    expectWarning(readMessage("controller_path", "controller_path"), { line: 1, column: 20, endLine: 1, endColumn: 35 })

    assertOffenses('<%= render("items", controller_path:) %>', { fileName: "_menu.html.erb" })
  })

  test("flags a strict locals default", () => {
    expectWarning(`Avoid defaulting \`section\` to \`controller_name\` in partials. Make \`section\` a required local and pass it from the caller, ${REASON}`, [1, 22])

    assertOffenses(dedent`
      <%# locals: (section: controller_name) %>

      <%= section %>
    `, { fileName: "_navigation.html.erb" })
  })

  test("does not suggest a strict local for self.action_name or a strict declaration", () => {
    expectWarning(readMessage("self.action_name"), [3, 4])
    expectWarning(readMessage("controller_name"), [4, 4])

    assertOffenses(dedent`
      <%# locals: (title:) %>

      <%= self.action_name %>
      <%= controller_name %>
    `, { fileName: "_navigation.html.erb" })
  })

  test("does not flag strict locals with the same name", () => {
    expectNoOffenses(dedent`
      <%# locals: (action_name:, controller: nil) %>

      <%= action_name %>
      <%= controller.title %>
    `, { fileName: "_audit.html.erb" })
  })

  test("still flags controller_name when only action_name is a strict local", () => {
    expectWarning(readMessage("controller_name"), [3, 4])

    assertOffenses(dedent`
      <%# locals: (action_name:) %>

      <%= controller_name %> <%= action_name %>
    `, { fileName: "_audit.html.erb" })
  })

  test("does not flag the implicit local of a partial named controller", () => {
    expectNoOffenses("<%= controller.title %>", { fileName: "app/views/controllers/_controller.html.erb" })
  })

  test("does not flag local variables and block arguments", () => {
    expectNoOffenses(dedent`
      <% action_name = audit.label %>
      <%= action_name %>
      <% controllers.each do |controller| %>
        <%= controller.title %>
      <% end %>
    `, { fileName: "_audit.html.erb" })
  })

  test("does not flag other receivers, longer names and options", () => {
    expectNoOffenses(dedent`
      <%= audit.action_name %>
      <%= audit.controller.title %>
      <%= controller_names %>
      <%= render "summary", action_name: audit.label %>
      <%= tag.div data: { controller: "dropdown" } %>
      <%= url_for(controller: "products", action: "index") %>
    `, { fileName: "_audit.html.erb" })
  })

  test("does not flag comments, strings, text and attributes", () => {
    expectNoOffenses(dedent`
      <%# action_name is passed in %>
      <%= "controller_name" %>
      <p>action_name</p>
      <div data-controller="dropdown"></div>
    `, { fileName: "_audit.html.erb" })
  })

  test("does not flag views, layouts and unnamed templates", () => {
    expectNoOffenses("<%= action_name %>", { fileName: "app/views/products/show.html.erb" })
    expectNoOffenses("<%= controller_name %>", { fileName: "app/views/layouts/application.html.erb" })
    expectNoOffenses("<%= controller_name %>")
  })
})
