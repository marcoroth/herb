import dedent from "dedent"
import { describe, test } from "vitest"

import { ERBNoDebugOutputRule } from "../../src/rules/erb-no-debug-output.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(ERBNoDebugOutputRule)

describe("ERBNoDebugOutputRule", () => {
  describe("valid cases", () => {
    test("passes for regular method calls", () => {
      assertNoOffenses(dedent`
        <% render partial: "header" %>
        <% some_method %>
        <% helper_call(arg) %>
      `)
    })

    test("passes for output tags", () => {
      assertNoOffenses(dedent`
        <%= content_tag(:p, "Hello") %>
        <%= link_to "Home", root_path %>
      `)
    })

    test("passes for control flow", () => {
      assertNoOffenses(dedent`
        <% if logged_in? %>
          <p>Welcome!</p>
        <% end %>
      `)
    })

    test("passes for assignments", () => {
      assertNoOffenses(dedent`
        <% name = "hello" %>
        <% @title = "Hello" %>
      `)
    })

    test("passes for method calls with a receiver", () => {
      assertNoOffenses(dedent`
        <% $stdout.puts "hello" %>
        <% logger.print "debug info" %>
        <% object.p %>
      `)
    })

    test("passes for p used as a tag helper", () => {
      assertNoOffenses(dedent`
        <%= content_tag(:p, "paragraph") %>
      `)
    })

    test("passes for iterators and blocks", () => {
      assertNoOffenses(dedent`
        <% @items.each do |item| %>
          <%= item.name %>
        <% end %>
      `)
    })
  })

  describe("invalid cases", () => {
    test("fails for puts in silent tag", () => {
      expectOffense('Avoid using `puts "hello"` in ERB templates. Remove the debug output or use `<%= ... %>` to display content.')

      assertOffenses(dedent`
        <% puts "hello" %>
      `)
    })

    test("fails for p in silent tag", () => {
      expectOffense("Avoid using `p @user` in ERB templates. Remove the debug output or use `<%= ... %>` to display content.")

      assertOffenses(dedent`
        <% p @user %>
      `)
    })

    test("fails for print in silent tag", () => {
      expectOffense('Avoid using `print "debug"` in ERB templates. Remove the debug output or use `<%= ... %>` to display content.')

      assertOffenses(dedent`
        <% print "debug" %>
      `)
    })

    test("fails for puts in output tag", () => {
      expectOffense('Avoid using `puts "hello"` in ERB templates. Remove the debug output or use `<%= ... %>` to display content.')

      assertOffenses(dedent`
        <%= puts "hello" %>
      `)
    })

    test("fails for p in output tag", () => {
      expectOffense("Avoid using `p @user` in ERB templates. Remove the debug output or use `<%= ... %>` to display content.")

      assertOffenses(dedent`
        <%= p @user %>
      `)
    })

    test("fails for print in output tag", () => {
      expectOffense('Avoid using `print "debug"` in ERB templates. Remove the debug output or use `<%= ... %>` to display content.')

      assertOffenses(dedent`
        <%= print "debug" %>
      `)
    })

    test("fails for pp in silent tag", () => {
      expectOffense("Avoid using `pp @user` in ERB templates. Remove the debug output or use `<%= ... %>` to display content.")

      assertOffenses(dedent`
        <% pp @user %>
      `)
    })

    test("fails for pp in output tag", () => {
      expectOffense("Avoid using `pp @user` in ERB templates. Remove the debug output or use `<%= ... %>` to display content.")

      assertOffenses(dedent`
        <%= pp @user %>
      `)
    })

    test("fails for warn in silent tag", () => {
      expectOffense('Avoid using `warn "something went wrong"` in ERB templates. Remove the debug output or use `<%= ... %>` to display content.')

      assertOffenses(dedent`
        <% warn "something went wrong" %>
      `)
    })

    test("fails for debug in output tag", () => {
      expectOffense("Avoid using `debug @user` in ERB templates. Remove the debug output or use `<%= ... %>` to display content.")

      assertOffenses(dedent`
        <%= debug @user %>
      `)
    })

    test("fails for debug in silent tag", () => {
      expectOffense("Avoid using `debug @user` in ERB templates. Remove the debug output or use `<%= ... %>` to display content.")

      assertOffenses(dedent`
        <% debug @user %>
      `)
    })

    test("fails for byebug", () => {
      expectOffense("Avoid using `byebug` in ERB templates. Remove the debug output or use `<%= ... %>` to display content.")

      assertOffenses(dedent`
        <% byebug %>
      `)
    })

    test("fails for binding.pry", () => {
      expectOffense("Avoid using `binding.pry` in ERB templates. Remove the debug output or use `<%= ... %>` to display content.")

      assertOffenses(dedent`
        <% binding.pry %>
      `)
    })

    test("fails for binding.irb", () => {
      expectOffense("Avoid using `binding.irb` in ERB templates. Remove the debug output or use `<%= ... %>` to display content.")

      assertOffenses(dedent`
        <% binding.irb %>
      `)
    })

    test("fails for puts with no arguments", () => {
      expectOffense("Avoid using `puts` in ERB templates. Remove the debug output or use `<%= ... %>` to display content.")

      assertOffenses(dedent`
        <% puts %>
      `)
    })

    test("fails for multiple debug calls", () => {
      expectOffense('Avoid using `puts "hello"` in ERB templates. Remove the debug output or use `<%= ... %>` to display content.')
      expectOffense("Avoid using `p @user` in ERB templates. Remove the debug output or use `<%= ... %>` to display content.")

      assertOffenses(dedent`
        <% puts "hello" %>
        <% p @user %>
      `)
    })

    test("fails for puts with multiple arguments", () => {
      expectOffense('Avoid using `puts "name:", @user.name` in ERB templates. Remove the debug output or use `<%= ... %>` to display content.')

      assertOffenses(dedent`
        <% puts "name:", @user.name %>
      `)
    })

    test("fails for p with interpolated string", () => {
      expectOffense('Avoid using `p "User: #{@user.name}"` in ERB templates. Remove the debug output or use `<%= ... %>` to display content.')

      assertOffenses(dedent`
        <% p "User: #{@user.name}" %>
      `)
    })

    test("fails for debug output inside conditionals", () => {
      expectOffense("Avoid using `puts @user` in ERB templates. Remove the debug output or use `<%= ... %>` to display content.")

      assertOffenses(dedent`
        <% if debug? %>
          <% puts @user %>
        <% end %>
      `)
    })

    test("fails for binding.irb used as a condition", () => {
      expectOffense("Avoid using `binding.irb` in ERB templates. Remove the debug output or use `<%= ... %>` to display content.")

      assertOffenses(dedent`
        <% if binding.irb %>
          1
        <% end %>
      `)
    })

    test("fails for binding.pry used as a condition", () => {
      expectOffense("Avoid using `binding.pry` in ERB templates. Remove the debug output or use `<%= ... %>` to display content.")

      assertOffenses(dedent`
        <% if binding.pry %>
          1
        <% end %>
      `)
    })

    test("reports the correct message and location when preceded by a multi-byte character", () => {
      expectOffense(
        "Avoid using `binding.pry` in ERB templates. Remove the debug output or use `<%= ... %>` to display content.",
        [2, 3],
      )

      assertOffenses(dedent`
        <%# é %>
        <% binding.pry %>
      `)
    })
  })
})
