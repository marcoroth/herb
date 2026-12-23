import dedent from "dedent"
import { describe, test } from "vitest"
import { RenderGraph } from "@herb-tools/analysis"
import { ActionViewNoSessionInPartialsRule } from "../../src/rules/actionview-no-session-in-partials.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectError, assertOffenses } = createLinterTest(ActionViewNoSessionInPartialsRule)

const READ_REASON = "since `session` is empty when the partial is rendered from a job or a broadcast."
const WRITE_ADVICE = "Change it in the controller instead, since rendering a partial should not change `session` for the requests that follow."

describe("actionview-no-session-in-partials", () => {
  test("flags a symbol lookup and names the local", () => {
    expectError(`Avoid reading \`session[:theme]\` in partials. Pass \`theme\` in as a local instead, ${READ_REASON}`, { line: 1, column: 4, endLine: 1, endColumn: 19 })

    assertOffenses("<%= session[:theme] %>", { fileName: "_theme.html.erb" })
  })

  test("flags a string lookup followed by safe navigation", () => {
    expectError(`Avoid reading \`session["user"]\` in partials. Pass \`user\` in as a local instead, ${READ_REASON}`, [1, 4])

    assertOffenses(`<%= session["user"]&.email %>`, { fileName: "_user.html.erb" })
  })

  test("flags the whole session passed as an argument", () => {
    expectError(`Avoid reading \`session\` in partials. Pass the values the partial needs in as locals, ${READ_REASON}`, [1, 27])

    assertOffenses(`<% if course.grants?(user, session) %><p>Edit</p><% end %>`, { fileName: "_course.html.erb" })
  })

  test("flags session.id", () => {
    expectError(`Avoid reading \`session\` in partials. Pass the values the partial needs in as locals, ${READ_REASON}`, [1, 4])

    assertOffenses("<%= session.id %>", { fileName: "_debug.html.erb" })
  })

  test("flags an assignment", () => {
    expectError(`Avoid changing \`session[:seen]\` in partials. ${WRITE_ADVICE}`, { line: 1, column: 3, endLine: 1, endColumn: 17 })

    assertOffenses("<% session[:seen] = true %>", { fileName: "_banner.html.erb" })
  })

  test("flags conditional and operator assignments", () => {
    expectError(`Avoid changing \`session[:seen]\` in partials. ${WRITE_ADVICE}`, [1, 3])
    expectError(`Avoid changing \`session[:seen]\` in partials. ${WRITE_ADVICE}`, [2, 3])
    expectError(`Avoid changing \`session[:count]\` in partials. ${WRITE_ADVICE}`, [3, 3])

    assertOffenses(dedent`
      <% session[:seen] ||= true %>
      <% session[:seen] &&= false %>
      <% session[:count] += 1 %>
    `, { fileName: "_banner.html.erb" })
  })

  test("flags a multiple assignment", () => {
    expectError(`Avoid changing \`session[:a]\` in partials. ${WRITE_ADVICE}`, [1, 3])

    assertOffenses("<% session[:a], other = values %>", { fileName: "_banner.html.erb" })
  })

  test("flags deleting a key", () => {
    expectError(`Avoid changing \`session\` in partials. ${WRITE_ADVICE}`, [1, 3])

    assertOffenses("<% session.delete(:seen) %>", { fileName: "_banner.html.erb" })
  })

  test("flags a strict locals default after a supplementary character", () => {
    expectError(`Avoid defaulting \`theme\` to \`session[:theme]\` in partials. Make \`theme\` a required local and pass it from the caller, ${READ_REASON}`, [1, 33])

    assertOffenses(dedent`
      <%# locals: (title: "😀", theme: session[:theme]) %>

      <%= title %> <%= theme %>
    `, { fileName: "_theme.html.erb" })
  })

  test("flags changes to a value inside of the session", () => {
    for (const [line, key] of ["a", "cart", "settings", "tags"].entries()) {
      expectError(`Avoid changing \`session[:${key}]\` in partials. ${WRITE_ADVICE}`, [line + 1, 3])
    }

    expectError(`Avoid changing \`session\` in partials. ${WRITE_ADVICE}`, [5, 3])

    assertOffenses(dedent`
      <% session[:a][:b] = 1 %>
      <% session[:cart] << item %>
      <% session[:settings].clear %>
      <% session[:tags][:list] ||= [] %>
      <% session.options[:renew] = true %>
    `, { fileName: "_cart.html.erb" })
  })

  test.each([
    "session[:cart].pop",
    "session[:cart].shift",
    "session[:cart].insert(0, item)",
    "session[:cart].delete_if(&:blank?)",
    "session[:cart].sort!",
    "session[:cart].itself.clear",
    "session.itself[:cart].uniq!",
    "session[:cart].chomp!",
    "session[:cart].deep_symbolize_keys!",
    "session[:cart].first.clear",
    "session[:cart].last[:quantity] = 1",
    "session[:cart].find { |item| item }.clear",
    "session[:cart].dup.first.clear",
    "session[:cart].dup[0].clear",
    "session[:cart][0, 1][0].clear",
    "session[:cart][0, *length].clear",
    "session.to_h[\"cart\"].clear",
    "session.values.first.clear",
  ])("flags %s as a change", (code) => {
    const expression = code.match(/^session(\.itself)?\[:cart\]/)?.[0] ?? "session"

    expectError(`Avoid changing \`${expression}\` in partials. ${WRITE_ADVICE}`, [1, 3])

    assertOffenses(`<% ${code} %>`, { fileName: "_cart.html.erb" })
  })

  test.each([
    "session[:cart].map { |item| item }.clear",
    "session[:cart].dup.clear",
    "session[:cart].first(2).clear",
    "session[:cart].dup[0, 1].clear",
    "session[:cart][0, 1].clear",
    "session[:cart][0..1].clear",
    "session[:cart][1..].clear",
    "session[:cart].try!(:size)",
  ])("treats %s as a read", (code) => {
    expectError(`Avoid reading \`session[:cart]\` in partials. Pass \`cart\` in as a local instead, ${READ_REASON}`, [1, 3])

    assertOffenses(`<% ${code} %>`, { fileName: "_cart.html.erb" })
  })

  test.each([
    "session.to_h.clear",
    "session.to_h[\"cart\"] = []",
    "session.values.clear",
  ])("treats %s as a read of the whole session", (code) => {
    expectError(`Avoid reading \`session\` in partials. Pass the values the partial needs in as locals, ${READ_REASON}`, [1, 3])

    assertOffenses(`<% ${code} %>`, { fileName: "_cart.html.erb" })
  })

  test("flags a lookup next to a general Ruby method", () => {
    expectError(`Avoid reading \`session[:theme]\` in partials. Pass \`theme\` in as a local instead, ${READ_REASON}`, [1, 4])
    expectError(`Avoid reading \`session\` in partials. Pass the values the partial needs in as locals, ${READ_REASON}`, [2, 4])

    assertOffenses(dedent`
      <%= session[:theme] %>
      <%= session.inspect %>
    `, { fileName: "_debug.html.erb" })
  })

  test("flags self.session when a local is named session", () => {
    expectError(`Avoid reading \`self.session[:theme]\` in partials. Pass \`theme\` in as a local instead, ${READ_REASON}`, [3, 4])

    assertOffenses(dedent`
      <%# locals: (session:) %>

      <%= self.session[:theme] %>
      <%= session.title %>
    `, { fileName: "_talk.html.erb" })
  })

  test("does not flag methods the session does not have", () => {
    expectNoOffenses("<%= session.any? %>", { fileName: "_talk.html.erb" })
    expectNoOffenses("<% session.replace(other) %>", { fileName: "_talk.html.erb" })
  })

  test("does not flag strict locals, local variables and block arguments named session", () => {
    expectNoOffenses(dedent`
      <%# locals: (session:) %>

      <%= session[:title] %>
    `, { fileName: "_talk.html.erb" })

    expectNoOffenses(dedent`
      <% session = sessions.first %>
      <%= session[:title] %>
    `, { fileName: "_talk.html.erb" })

    expectNoOffenses(dedent`
      <% sessions.each do |session| %>
        <%= session[:title] %>
      <% end %>
    `, { fileName: "_talk.html.erb" })
  })

  test("does not flag a session that is a record", () => {
    expectNoOffenses(dedent`
      <div id="<%= dom_id(session) %>">
        <%= session.starts_at %>
      </div>
    `, { fileName: "_talk.html.erb" })
  })

  test("does not flag the implicit local of a partial named session", () => {
    expectNoOffenses("<%= dom_id(session) %>", { fileName: "app/views/sessions/_session.html.erb" })
  })

  test("does not flag session when a caller passes it as a local", () => {
    const partial = "app/views/talks/_card.html.erb"
    const callSites = new Map([[partial, [{ caller: "app/views/talks/index.html.erb", locals: ["session"], ancestors: [] }]]])

    expectNoOffenses("<%= dom_id(session) %>", {
      fileName: partial,
      partialCallers: new RenderGraph(callSites, new Map(), new Set(), new Map(), new Set()),
    })
  })

  test("does not flag other receivers, longer names, comments, strings and text", () => {
    expectNoOffenses(dedent`
      <%= talk.session[:title] %>
      <%= session_path %>
      <%# session[:theme] is passed in %>
      <%= "session[:theme]" %>
      <p>session[:theme]</p>
    `, { fileName: "_talk.html.erb" })
  })

  test("does not flag views, layouts and unnamed templates", () => {
    expectNoOffenses("<%= session[:theme] %>", { fileName: "app/views/pages/show.html.erb" })
    expectNoOffenses("<%= session[:theme] %>", { fileName: "app/views/layouts/application.html.erb" })
    expectNoOffenses("<%= session[:theme] %>")
  })
})
