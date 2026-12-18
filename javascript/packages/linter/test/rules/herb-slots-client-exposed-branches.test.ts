import dedent from "dedent"
import { describe, test } from "vitest"
import { HerbSlotsClientExposedBranchesRule } from "../../src/rules/herb-slots-client-exposed-branches.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectInfo, assertOffenses } = createLinterTest(HerbSlotsClientExposedBranchesRule)

const message = (tag: string) => `\`${tag}\` reads no \`herb:state\`, so \`herb:slots client\` sends the static markup of every branch to every visitor, whatever the condition decides. Move markup that only some visitors may see into a partial rendered from the branch, or declare \`herb:slots server\`. See https://herb-tools.dev/language/slots#what-client-mode-sends.`

describe("herb-slots-client-exposed-branches", () => {
  test("ignores a template without a slots directive", () => {
    expectNoOffenses(dedent`
      <% if admin %>
        <a href="/admin">Admin</a>
      <% end %>
    `)
  })

  test("ignores a server mode template", () => {
    expectNoOffenses(dedent`
      <%# herb:slots server %>
      <% if admin %>
        <a href="/admin">Admin</a>
      <% end %>
    `)
  })

  test("flags a conditional on a local whose branch holds markup", () => {
    expectInfo(message("<% if admin %>"), { line: 2, column: 0 })

    assertOffenses(dedent`
      <%# herb:slots client %>
      <% if admin %>
        <a href="/admin">Admin</a>
        <%= render "admin/tools" %>
      <% end %>
    `)
  })

  test("flags a conditional on the current user", () => {
    expectInfo(message("<% if current_user&.owner?(@post) %>"))

    assertOffenses(dedent`
      <%# herb:slots client %>
      <div>
        <% if current_user&.owner?(@post) %>
          <%= link_to "Edit", edit_post_path(@post) %>
          <span class="badge">Owner</span>
        <% end %>
      </div>
    `)
  })

  test("flags a branch that holds only text", () => {
    expectInfo(message("<% if @admin %>"))

    assertOffenses(dedent`
      <%# herb:slots client %>
      <p><% if @admin %>Welcome back, admin<% end %></p>
    `)
  })

  test("flags a branch that holds only an HTML comment", () => {
    expectInfo(message("<% unless @admin %>"))

    assertOffenses(dedent`
      <%# herb:slots client %>
      <div><% unless @admin %><!-- internal note --><% end %></div>
    `)
  })

  test("flags markup in the else branch, once per conditional", () => {
    expectInfo(message("<% if @admin %>"))

    assertOffenses(dedent`
      <%# herb:slots client %>
      <% if @admin %>
        <%= render "admin/tools" %>
      <% elsif @moderator %>
        <%= render "moderator/tools" %>
      <% else %>
        <p>Guest</p>
      <% end %>
    `)
  })

  test("flags a case whose subject reads no state", () => {
    expectInfo(message("<% case @role %>"))

    assertOffenses(dedent`
      <%# herb:slots client %>
      <% case @role %>
      <% when :admin %>
        <a href="/admin">Admin</a>
      <% else %>
        <%= render "guest" %>
      <% end %>
    `)
  })

  test("flags each nested conditional on its own, because each parks its own branches", () => {
    expectInfo(message("<% if @signed_in %>"))
    expectInfo(message("<% if @admin %>"))

    assertOffenses(dedent`
      <%# herb:slots client %>
      <% if @signed_in %>
        <nav>
          <% if @admin %>
            <a href="/admin">Admin</a>
          <% end %>
        </nav>
      <% end %>
    `)
  })

  test("flags only the inner conditional when the outer branch holds nothing else", () => {
    expectInfo(message("<% if @admin %>"))

    assertOffenses(dedent`
      <%# herb:slots client %>
      <% if @signed_in %>
        <% if @admin %>
          <a href="/admin">Admin</a>
        <% end %>
      <% end %>
    `)
  })

  test("flags markup inside a loop or block in the branch", () => {
    expectInfo(message("<% if @admin %>"))
    expectInfo(message("<% if @show_link %>"))

    assertOffenses(dedent`
      <%# herb:slots client %>
      <ul>
        <% if @admin %>
          <% @secrets.each do |secret| %>
            <li>Secret</li>
          <% end %>
        <% end %>
      </ul>
      <% if @show_link %>
        <%= link_to "/admin" do %>
          <b>Admin</b>
        <% end %>
      <% end %>
    `)
  })

  test("flags a conditional inside a block", () => {
    expectInfo(message("<% if @admin %>"))

    assertOffenses(dedent`
      <%# herb:slots client %>
      <%= link_to "/home" do %>
        <% if @admin %><b>Admin</b><% end %>
      <% end %>
    `)
  })

  test("flags a conditional whose first arm reads no state", () => {
    expectInfo(message("<% if @admin %>"))

    assertOffenses(dedent`
      <%# herb:state (open: false) %>
      <%# herb:slots client %>
      <% if @admin %>
        <p>Admin</p>
      <% elsif open %>
        <p>Open</p>
      <% end %>
    `)
  })

  test("reads the first slots directive, as the engine does", () => {
    expectInfo(message("<% if @admin %>"))

    assertOffenses(dedent`
      <%# herb:slots client %>
      <%# herb:slots server %>
      <% if @admin %><p>Admin</p><% end %>
    `)
  })

  test("allows a conditional that reads a state", () => {
    expectNoOffenses(dedent`
      <%# herb:state (open: false, tab: "posts") %>
      <%# herb:slots client %>
      <% if open %>
        <p>Open</p>
      <% end %>
      <% unless open? %>
        <p>Closed</p>
      <% end %>
      <% case tab %>
      <% when "posts" %>
        <p>Posts</p>
      <% end %>
    `)
  })

  test("allows a conditional that reads a state declared in its item scope", () => {
    expectNoOffenses(dedent`
      <%# herb:slots client %>
      <% @todos.each do |todo| %>
        <%# herb:state (done: false) %>
        <% if done %>
          <s>Done</s>
        <% end %>
      <% end %>
    `)
  })

  test("allows a branch whose content is only Ruby output", () => {
    expectNoOffenses(dedent`
      <%# herb:slots client %>
      <% if @admin %>
        <%= render "admin/tools" %>
      <% else %>
        <%= @guest_message %>
      <% end %>
    `)
  })

  test("allows an empty or comment-only branch", () => {
    expectNoOffenses(dedent`
      <%# herb:slots client %>
      <% if @admin %>
        <%# nothing for now %>
      <% end %>
      <% if @moderator %><% end %>
    `)
  })

  test("allows a conditional inside an attribute value or an open tag", () => {
    expectNoOffenses(dedent`
      <%# herb:slots client %>
      <div class="<% if @admin %>admin<% end %>" <% if @hidden %>hidden<% end %>>Content</div>
    `)
  })

  test("allows a conditional inside a script or style element", () => {
    expectNoOffenses(dedent`
      <%# herb:slots client %>
      <script>
        <% if @admin %>window.admin = true<% end %>
      </script>
      <style>
        <% if @admin %>.admin { display: block; }<% end %>
      </style>
    `)
  })
})
