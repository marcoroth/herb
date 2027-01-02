import dedent from "dedent"
import { describe, test } from "vitest"

import { ERBNoSplitConditionalValueRule } from "../../src/rules/erb-no-split-conditional-value.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectWarning, assertOffenses } = createLinterTest(ERBNoSplitConditionalValueRule)

const suggestionMessage = (keyword: string, suggestion: string) =>
  `Avoid splitting the value of \`${keyword}\` over several ERB tags. Text between the tags can replace the value. Use \`${suggestion}\` instead, or move it to a helper method.`

const ternaryMessage = (keyword: string) =>
  `Avoid splitting the value of \`${keyword}\` over several ERB tags. Text between the tags can replace the value. Use a ternary in a single ERB tag, or move it to a helper method.`

const singleTagMessage = (keyword: string) =>
  `Avoid splitting the value of \`${keyword}\` over several ERB tags. Text between the tags can replace the value. Write it in a single ERB tag, or move it to a helper method.`

const markupMessage = (keyword: string) =>
  `Avoid rendering markup inside \`${keyword}\` when its value is used. The markup is output in place instead of being collected into the value. Render it where the value is used, or collect it with a helper like \`capture\`.`

describe("erb-no-split-conditional-value", () => {
  test("passes for a ternary", () => {
    expectNoOffenses(dedent`
      <% title = admin? ? t(".admin") : t(".home") %>
      <h1><%= title %></h1>
    `)
  })

  test("passes for conditionals in a single ERB tag", () => {
    expectNoOffenses(dedent`
      <% title = if admin?
           t(".admin")
         else
           t(".home")
         end %>

      <% color = case status when "active" then "green" else "gray" end %>
    `)
  })

  test("passes for a conditional that renders markup", () => {
    expectNoOffenses(dedent`
      <% if admin? %>
        <h1>Admin</h1>
      <% else %>
        <h1>Home</h1>
      <% end %>
    `)
  })

  test("passes for an assignment in every branch", () => {
    expectNoOffenses(dedent`
      <% if admin? %>
        <% title = t(".admin") %>
      <% else %>
        <% title = t(".home") %>
      <% end %>
    `)
  })

  test("passes for a conditional inside a captured block", () => {
    expectNoOffenses(dedent`
      <% title = capture do %>
        <% if admin? %>
          <b>Admin</b>
        <% else %>
          Home
        <% end %>
      <% end %>
    `)
  })

  test("passes for a ternary with a captured block", () => {
    expectNoOffenses(dedent`
      <% body = lazy? ? nil : capture do %>
        <p>Body</p>
      <% end %>
    `)
  })

  test("passes for a modifier after an assigned block", () => {
    expectNoOffenses(dedent`
      <% body = capture do %>
        <p>Body</p>
      <% end if show? %>
    `)
  })

  test("passes for a conditional that a block returns", () => {
    expectNoOffenses(dedent`
      <%= card do %>
        <% if admin? %>
          <% t(".admin") %>
        <% end %>
      <% end %>
    `)
  })

  test("passes for a conditional after a logical operator", () => {
    expectNoOffenses(dedent`
      <% show? && if admin? %>
        <p>Admin</p>
      <% end %>
    `)
  })

  test("fails for an assigned if and else", () => {
    expectWarning(suggestionMessage("if", `<% title = admin? ? t(".admin") : t(".home") %>`), [1, 11])

    assertOffenses(dedent`
      <% title = if admin? %>
        <% t(".admin") %>
      <% else %>
        <% t(".home") %>
      <% end %>
    `)
  })

  test("fails for an assigned unless and else", () => {
    expectWarning(suggestionMessage("unless", `<% @title = admin? ? t(".admin") : t(".home") %>`), [1, 12])

    assertOffenses(dedent`
      <% @title = unless admin? %>
        <% t(".home") %>
      <% else %>
        <% t(".admin") %>
      <% end %>
    `)
  })

  test("fails for an assigned if without else", () => {
    expectWarning(suggestionMessage("if", `<% title = admin? ? t(".admin") : nil %>`), [1, 11])

    assertOffenses(dedent`
      <% title = if admin? %>
        <% t(".admin") %>
      <% end %>
    `)
  })

  test("fails once for an assigned if with elsif", () => {
    expectWarning(singleTagMessage("if"), [1, 10])

    assertOffenses(dedent`
      <% link = if web? %>
        <% web_url %>
      <% elsif epub? %>
        <% epub_url %>
      <% else %>
        <% root_url %>
      <% end %>
    `)
  })

  test("fails once for nested conditionals", () => {
    expectWarning(singleTagMessage("if"), [1, 10])

    assertOffenses(dedent`
      <% link = if web? %>
        <% if admin? %>
          <% admin_url %>
        <% else %>
          <% web_url %>
        <% end %>
      <% else %>
        <% root_url %>
      <% end %>
    `)
  })

  test("fails for a branch with several statements", () => {
    expectWarning(singleTagMessage("if"), [1, 11])

    assertOffenses(dedent`
      <% title = if admin? %>
        <% name = current_user.name %>
        <% t(".admin", name: name) %>
      <% else %>
        <% t(".home") %>
      <% end %>
    `)
  })

  test("fails for an assigned case", () => {
    expectWarning(singleTagMessage("case"), [1, 16])

    assertOffenses(dedent`
      <% attributes = case kind %>
      <% when "primary" %>
        <% { action: "click->controller#primary" } %>
      <% when "secondary" %>
        <% { action: "click->controller#secondary" } %>
      <% end %>
    `)
  })

  test("fails for assigned pattern matching", () => {
    expectWarning(singleTagMessage("case"), [1, 11])

    assertOffenses(dedent`
      <% title = case user %>
      <% in { admin: true } %>
        <% "Admin" %>
      <% else %>
        <% "Home" %>
      <% end %>
    `)
  })

  test("fails for an assigned begin", () => {
    expectWarning(singleTagMessage("begin"), [1, 10])

    assertOffenses(dedent`
      <% data = begin %>
        <% load_data %>
      <% rescue %>
        <% {} %>
      <% end %>
    `)
  })

  test("fails for a conditional in parentheses", () => {
    expectWarning(suggestionMessage("if", `<% title = (admin? ? "Admin" : "Home").upcase %>`), [1, 12])

    assertOffenses(dedent`
      <% title = (if admin? %>
        <% "Admin" %>
      <% else %>
        <% "Home" %>
      <% end).upcase %>
    `)
  })

  test("fails for a conditional that is passed to a method", () => {
    expectWarning(suggestionMessage("if", `<%= tag(inline? ? :span : :div) %>`), [1, 8])

    assertOffenses(dedent`
      <%= tag(if inline? %>
        <% :span %>
      <% else %>
        <% :div %>
      <% end) %>
    `)
  })

  test("fails for a conditional on a single line", () => {
    expectWarning(suggestionMessage("if", `<% title = admin? ? "Admin" : "Home" %>`), [1, 14])

    assertOffenses(dedent`
      <p><% title = if admin? %><% "Admin" %><% else %><% "Home" %><% end %></p>
    `)
  })

  test("fails for text in a branch", () => {
    expectWarning(markupMessage("if"), [1, 11])

    assertOffenses(dedent`
      <% title = if admin? %>
        <b>Admin</b>
      <% else %>
        <% "Home" %>
      <% end %>
    `)
  })

  test("fails for an output tag in a branch", () => {
    expectWarning(markupMessage("if"), [1, 11])

    assertOffenses(dedent`
      <% title = if admin? %>
        <%= t(".admin") %>
      <% else %>
        <%= t(".home") %>
      <% end %>
    `)
  })

  test("doesn't report markup that a nested block can collect", () => {
    expectWarning(ternaryMessage("if"), [1, 11])

    assertOffenses(dedent`
      <% title = if admin? %>
        <% capture do %>
          <b>Admin</b>
        <% end %>
      <% else %>
        <% "Home" %>
      <% end %>
    `)
  })

  test("reports the right location after non-ASCII text", () => {
    expectWarning(suggestionMessage("if", `<% title = admin? ? "é" : "ü" %>`), [2, 11])

    assertOffenses(dedent`
      <p>Grüezi 👋</p>
      <% title = if admin? %>
        <% "é" %>
      <% else %>
        <% "ü" %>
      <% end %>
    `)
  })

  test("fails for every split conditional", () => {
    expectWarning(suggestionMessage("if", `<% a = one? ? 1 : 2 %>`), [1, 7])
    expectWarning(singleTagMessage("case"), [7, 7])

    assertOffenses(dedent`
      <% a = if one? %>
        <% 1 %>
      <% else %>
        <% 2 %>
      <% end %>

      <% b = case kind %>
      <% when 1 %>
        <% 3 %>
      <% end %>
    `)
  })

  test("suggests nil for an unless without else", () => {
    expectWarning(suggestionMessage("unless", `<% title = admin? ? nil : t(".home") %>`), [1, 11])

    assertOffenses(dedent`
      <% title = unless admin? %>
        <% t(".home") %>
      <% end %>
    `)
  })

  test("suggests parentheses around calls without them", () => {
    expectWarning(suggestionMessage("if", `<% title = (can? :edit, post) ? (t ".admin") : (t ".home") %>`), [1, 11])

    assertOffenses(dedent`
      <% title = if can? :edit, post %>
        <% t ".admin" %>
      <% else %>
        <% t ".home" %>
      <% end %>
    `)
  })

  test("suggests parentheses around operators that bind looser than a ternary", () => {
    expectWarning(suggestionMessage("if", `<% title = (signed_in? and admin?) ? "Admin" : (name = "Home") %>`), [1, 11])

    assertOffenses(dedent`
      <% title = if signed_in? and admin? %>
        <% "Admin" %>
      <% else %>
        <% name = "Home" %>
      <% end %>
    `)
  })

  test("suggests no parentheses around operators that bind tighter than a ternary", () => {
    expectWarning(suggestionMessage("if", `<% title = signed_in? && !guest? ? first + last : count == 1 %>`), [1, 11])

    assertOffenses(dedent`
      <% title = if signed_in? && !guest? %>
        <% first + last %>
      <% else %>
        <% count == 1 %>
      <% end %>
    `)
  })

  test("suggests parentheses around a ternary that is an operand", () => {
    expectWarning(suggestionMessage("if", `<% title = name || (admin? ? "Admin" : "Home") %>`), [1, 19])

    assertOffenses(dedent`
      <% title = name || if admin? %>
        <% "Admin" %>
      <% else %>
        <% "Home" %>
      <% end %>
    `)
  })

  test("suggests the trim markers of the first and last tag", () => {
    expectWarning(suggestionMessage("if", `<%- title = admin? ? "Admin" : "Home" -%>`), [1, 12])

    assertOffenses(dedent`
      <%- title = if admin? -%>
        <%- "Admin" -%>
      <%- else -%>
        <%- "Home" -%>
      <%- end -%>
    `)
  })

  test("doesn't suggest a rewrite for a branch with a heredoc", () => {
    expectWarning(ternaryMessage("if"), [1, 11])

    assertOffenses(dedent`
      <% title = if admin? %>
        <% <<~TEXT
          Admin
        TEXT
        %>
      <% else %>
        <% "Home" %>
      <% end %>
    `)
  })

  test("doesn't suggest a rewrite for a branch on several lines", () => {
    expectWarning(ternaryMessage("if"), [1, 13])

    assertOffenses(dedent`
      <% options = if admin? %>
        <% {
          role: "admin"
        } %>
      <% else %>
        <% {} %>
      <% end %>
    `)
  })

  test("suggests parentheses around negated calls without parentheses", () => {
    expectWarning(suggestionMessage("if", `<% title = (!allowed? user) ? "Yes" : (!allowed? admin) %>`), [1, 11])

    assertOffenses(dedent`
      <% title = if !allowed? user %>
        <% "Yes" %>
      <% else %>
        <% !allowed? admin %>
      <% end %>
    `)
  })

  test("suggests no parentheses around other negated calls", () => {
    expectWarning(suggestionMessage("if", `<% title = !allowed?(user) ? "Yes" : !admin? %>`), [1, 11])

    assertOffenses(dedent`
      <% title = if !allowed?(user) %>
        <% "Yes" %>
      <% else %>
        <% !admin? %>
      <% end %>
    `)
  })

  test("doesn't suggest a rewrite that reads a local variable before its assignment", () => {
    expectWarning(ternaryMessage("unless"), [1, 11])

    assertOffenses(dedent`
      <% title = unless admin? %>
        <% name = "Home" %>
      <% else %>
        <% name %>
      <% end %>
    `)
  })

  test("doesn't suggest a rewrite that assigns a local variable before a method call", () => {
    expectWarning(ternaryMessage("unless"), [1, 11])

    assertOffenses(dedent`
      <% title = unless admin? %>
        <% name %>
      <% else %>
        <% name = "Admin" %>
      <% end %>
    `)
  })

  test("suggests parentheses around calls to methods with an emoji name", () => {
    expectWarning(suggestionMessage("if", `<% title = (🍎 user) ? "Yes" : "No" %>`), [1, 11])

    assertOffenses(dedent`
      <% title = if 🍎 user %>
        <% "Yes" %>
      <% else %>
        <% "No" %>
      <% end %>
    `)
  })

  test("suggests parentheses around operator methods that are called with a dot", () => {
    expectWarning(suggestionMessage("if", `<% title = (count.== 1) ? "One" : "Many" %>`), [1, 11])

    assertOffenses(dedent`
      <% title = if count.== 1 %>
        <% "One" %>
      <% else %>
        <% "Many" %>
      <% end %>
    `)
  })

  test("fails for a conditional in the default of a lambda parameter", () => {
    expectWarning(suggestionMessage("if", `<% greet = ->(name = (admin? ? "Admin" : "User")) { name } %>`), [1, 21])

    assertOffenses(dedent`
      <% greet = ->(name = if admin? %>
        <% "Admin" %>
      <% else %>
        <% "User" %>
      <% end) { name } %>
    `)
  })
})
