import dedent from "dedent"
import { describe, test } from "vitest"

import { ERBNoUnusedExpressionsRule } from "../../src/rules/erb-no-unused-expressions.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { expectNoOffenses, expectError, expectWarning, assertOffenses } = createLinterTest(ERBNoUnusedExpressionsRule)

describe("ERBNoUnusedExpressionsRule", () => {
  describe("valid cases", () => {
    test("passes for output tags with method calls", () => {
      expectNoOffenses(dedent`
        <%= @user.name %>
        <%= helper_method(arg) %>
        <%= foo.bar.baz %>
      `)
    })

    test("passes for output tags with variables", () => {
      expectNoOffenses(dedent`
        <%= @user %>
        <%= @title %>
      `)
    })

    test("passes for assignments", () => {
      expectNoOffenses(dedent`
        <% @name = @user.name %>
        <% title = "Hello" %>
        <% @users = User.all %>
      `)
    })

    test("passes for operator assignments", () => {
      expectNoOffenses(dedent`
        <% @count += 1 %>
        <% @name ||= "default" %>
        <% @value &&= transform(@value) %>
      `)
    })

    test("passes for attribute writers", () => {
      expectNoOffenses(dedent`
        <% row_data.index = 1 %>
        <% row_data[:index] = 2 %>
        <% row_data = 3 %>
        <% self.title = "Hello" %>
        <% form.object.name = @user.name %>
      `)
    })

    test("passes for attribute operator assignments", () => {
      expectNoOffenses(dedent`
        <% row_data.index += 1 %>
        <% row_data.index ||= 0 %>
        <% row_data[:index] &&= 1 %>
      `)
    })

    test("passes for control flow", () => {
      expectNoOffenses(dedent`
        <% if logged_in? %>
          <p>Welcome!</p>
        <% end %>
      `)
    })

    test("passes for unless control flow", () => {
      expectNoOffenses(dedent`
        <% unless admin? %>
          <p>Not authorized</p>
        <% end %>
      `)
    })

    test("passes for case control flow", () => {
      expectNoOffenses(dedent`
        <% case role %>
        <% when "admin" %>
          <p>Admin</p>
        <% end %>
      `)
    })

    test("passes for iterators with blocks", () => {
      expectNoOffenses(dedent`
        <% @users.each do |user| %>
          <%= user.name %>
        <% end %>
      `)
    })

    test("passes for method calls with curly brace blocks", () => {
      expectNoOffenses(dedent`
        <% @users.each { |user| %>
          <%= user.name %>
        <% } %>
      `)
    })

    test("passes for content_for with block", () => {
      expectNoOffenses(dedent`
        <% content_for :head do %>
          <title>Page Title</title>
        <% end %>
      `)
    })

    test("passes for content_for with arguments", () => {
      expectNoOffenses(dedent`
        <% content_for :title, "Status" %>
        <% content_for :description, page_description %>
      `)
    })

    test("passes for content_for with single argument", () => {
      expectNoOffenses(dedent`
        <% content_for :title %>
      `)
    })

    test("passes for content_for with curly brace block", () => {
      expectNoOffenses(dedent`
        <% content_for(:head) { %>
          <title>Page Title</title>
        <% } %>
      `)
    })

    test("passes for provide with arguments", () => {
      expectNoOffenses(dedent`
        <% provide :title, "Status" %>
        <% provide :description, page_description %>
      `)
    })

    test("passes for flush", () => {
      expectNoOffenses(dedent`
        <% flush %>
      `)
    })

    test("passes for Turbo helpers", () => {
      expectNoOffenses(dedent`
        <% turbo_refreshes_with method: :morph, scroll: :preserve %>
        <% turbo_exempts_page_from_cache %>
        <% turbo_exempts_page_from_preview %>
        <% turbo_page_requires_reload %>
      `)
    })

    test("passes for assert_valid_keys", () => {
      expectNoOffenses(dedent`
        <%
          link.assert_valid_keys(:href, :name, :leading_icon, :target)
          href = link.fetch(:href)
          name = link.fetch(:name)
          icon = link[:leading_icon]
          target = link[:target]
        %>
      `)
    })

    test("passes for ERB comments", () => {
      expectNoOffenses(dedent`
        <%# This is a comment %>
      `)
    })

    test("passes for empty ERB tags", () => {
      expectNoOffenses(dedent`
        <% %>
      `)
    })

    test("passes for render calls (handled by actionview-no-silent-render)", () => {
      expectNoOffenses(dedent`
        <% render partial: "header" %>
        <% render "footer" %>
      `)
    })

    test("passes for method calls on render block locals", () => {
      expectNoOffenses(dedent`
        <%= render BlogComponent.new do |component| %>
          <% component.with_header(classes: "title").with_content("My blog") %>
        <% end %>
      `)
    })

    test("passes for simple method call on render block local", () => {
      expectNoOffenses(dedent`
        <%= render BlogComponent.new do |component| %>
          <% component.with_header %>
        <% end %>
      `)
    })

    test("passes for slot setter taking a helper in a brace block", () => {
      expectNoOffenses(dedent`
        <%= render CardComponent.new do |card| %>
          <% card.with_header { tag.h3("Title") } %>
        <% end %>
      `)
    })

    test("passes for multiple block locals in render", () => {
      expectNoOffenses(dedent`
        <%= render TableComponent.new do |table, index| %>
          <% table.with_header %>
          <% index.to_s %>
        <% end %>
      `)
    })

    test("passes for method calls on outer block local inside nested render block", () => {
      expectNoOffenses(dedent`
        <%= render LayoutComponent.new do |layout| %>
          <%= render CardComponent.new do |card| %>
            <% layout.with_sidebar %>
            <% card.with_header %>
          <% end %>
        <% end %>
      `)
    })

    test("passes for slot setters on a builder yielded by a nested slot block", () => {
      expectNoOffenses(dedent`
        <%= render ListComponent.new do |list| %>
          <% list.with_item do |item| %>
            <% item.with_icon("home") %>
          <% end %>
        <% end %>
      `)
    })

    test("passes for deeply nested slot builders", () => {
      expectNoOffenses(dedent`
        <%= render(Ui::Page::Component.new(styles: "overflow-auto")) do |c| %>
          <% c.with_header do |h| %>
            <% h.with_title_content "Data Sources" %>
            <% h.with_description_content "Manage your data sources" %>
            <% h.with_action_button(text: "Integrations", url: integrations_path, variant: :secondary) %>
          <% end %>
        <% end %>
      `)
    })

    test("passes for slot setters on a builder yielded by an assigned component", () => {
      expectNoOffenses(dedent`
        <% component = CardComponent.new %>
        <% component.with_header do |header| %>
          <% header.with_title("Hello") %>
        <% end %>
      `)
    })

    test("passes for slot builder locals shadowing across sibling slot blocks", () => {
      expectNoOffenses(dedent`
        <%= render ListComponent.new do |list| %>
          <% list.with_item do |item| %>
            <% item.with_icon("home") %>
          <% end %>

          <% list.with_footer do |footer| %>
            <% footer.with_link("More") %>
          <% end %>
        <% end %>
      `)
    })

    test("passes for slot setters on a builder yielded by a wrapper helper block", () => {
      expectNoOffenses(dedent`
        <%= card_component do |card| %>
          <% card.with_title("Title") %>
        <% end %>
      `)
    })

    test("passes for chained slot setters on a builder yielded by a wrapper helper block", () => {
      expectNoOffenses(dedent`
        <%= card_component(variant: :compact) do |card| %>
          <% card.with_header(classes: "title").with_body("Body") %>
        <% end %>
      `)
    })

    test("passes for slot setters on a builder yielded by a nested wrapper helper block", () => {
      expectNoOffenses(dedent`
        <%= render LayoutComponent.new do |layout| %>
          <%= card_component do |card| %>
            <% card.with_title("Title") %>
          <% end %>

          <% layout.with_sidebar %>
        <% end %>
      `)
    })

    test("passes for slot setters on a slot builder nested inside a wrapper helper block", () => {
      expectNoOffenses(dedent`
        <%= card_component do |card| %>
          <% card.with_header do |header| %>
            <% header.with_title("Title") %>
          <% end %>
        <% end %>
      `)
    })

    test("passes for shovel operator", () => {
      expectNoOffenses(dedent`
        <% @items << item %>
        <% hello << "hello" %>
      `)
    })

    test("passes for mutation methods", () => {
      expectNoOffenses(dedent`
        <% @items.push(item) %>
        <% @items.append(item) %>
        <% @items.pop %>
        <% @items.shift %>
        <% @items.unshift(item) %>
        <% @items.delete(item) %>
        <% @items.clear %>
        <% @items.replace(other) %>
        <% @items.insert(0, item) %>
        <% @items.concat(other) %>
        <% @items.prepend(item) %>
      `)
    })

    test("passes for bang methods", () => {
      expectNoOffenses(dedent`
        <% @items.sort! %>
        <% @items.uniq! %>
        <% @items.compact! %>
        <% @items.flatten! %>
        <% @items.reverse! %>
        <% @items.reject! { |item| item.nil? } %>
      `)
    })

    test("passes for debug output calls (handled by erb-no-debug-output)", () => {
      expectNoOffenses(dedent`
        <% puts "hello" %>
        <% p @user %>
        <% pp @user %>
        <% print "debug" %>
        <% warn "message" %>
        <% debug @user %>
        <% byebug %>
        <% binding.pry %>
        <% binding.irb %>
      `)
    })

    test("passes for eval calls (handled by erb-no-eval)", () => {
      expectNoOffenses(dedent`
        <% eval(code) %>
        <% binding.eval("user") %>
        <% helper.instance_eval(code) %>
      `)
    })

    test("passes for sleep calls (handled by erb-no-sleep)", () => {
      expectNoOffenses(dedent`
        <% sleep %>
        <% sleep 1 %>
        <% Kernel.sleep(0.5) %>
      `)
    })
  })

  describe("invalid cases", () => {
    test("fails for bare method call on instance variable", () => {
      expectError(
        "Avoid unused expressions in silent ERB tags. `<% @user.name %>` is evaluated but its return value is discarded. Use `<%= @user.name %>` to output the value or remove the expression.",
      )

      assertOffenses(dedent`
        <% @user.name %>
      `)
    })

    test("fails for comparison operators that end in an equals sign", () => {
      expectError("Avoid unused expressions in silent ERB tags. `<% @user.role == \"admin\" %>` is evaluated but its return value is discarded. Use `<%= @user.role == \"admin\" %>` to output the value or remove the expression.")
      expectError("Avoid unused expressions in silent ERB tags. `<% @count <= 10 %>` is evaluated but its return value is discarded. Use `<%= @count <= 10 %>` to output the value or remove the expression.")
      expectError("Avoid unused expressions in silent ERB tags. `<% @name =~ /admin/ %>` is evaluated but its return value is discarded. Use `<%= @name =~ /admin/ %>` to output the value or remove the expression.")

      assertOffenses(dedent`
        <% @user.role == "admin" %>
        <% @count <= 10 %>
        <% @name =~ /admin/ %>
      `)
    })

    test("fails for bare method call with arguments", () => {
      expectError(
        "Avoid unused expressions in silent ERB tags. `<% helper_method(arg) %>` is evaluated but its return value is discarded. Use `<%= helper_method(arg) %>` to output the value or remove the expression.",
      )

      assertOffenses(dedent`
        <% helper_method(arg) %>
      `)
    })

    test("fails for chained method calls", () => {
      expectError(
        "Avoid unused expressions in silent ERB tags. `<% foo.bar.baz %>` is evaluated but its return value is discarded. Use `<%= foo.bar.baz %>` to output the value or remove the expression.",
      )

      assertOffenses(dedent`
        <% foo.bar.baz %>
      `)
    })

    test("fails for bare instance variable read", () => {
      expectError(
        "Avoid unused expressions in silent ERB tags. `<% @user %>` is evaluated but its return value is discarded. Use `<%= @user %>` to output the value or remove the expression.",
      )

      assertOffenses(dedent`
        <% @user %>
      `)
    })

    test("fails for bare class variable read", () => {
      expectError(
        "Avoid unused expressions in silent ERB tags. `<% @@count %>` is evaluated but its return value is discarded. Use `<%= @@count %>` to output the value or remove the expression.",
      )

      assertOffenses(dedent`
        <% @@count %>
      `)
    })

    test("fails for bare global variable read", () => {
      expectError(
        "Avoid unused expressions in silent ERB tags. `<% $global %>` is evaluated but its return value is discarded. Use `<%= $global %>` to output the value or remove the expression.",
      )

      assertOffenses(dedent`
        <% $global %>
      `)
    })

    test("fails for bare constant read", () => {
      expectError(
        "Avoid unused expressions in silent ERB tags. `<% CONSTANT %>` is evaluated but its return value is discarded. Use `<%= CONSTANT %>` to output the value or remove the expression.",
      )

      assertOffenses(dedent`
        <% CONSTANT %>
      `)
    })

    test("fails for bare constant path", () => {
      expectError(
        "Avoid unused expressions in silent ERB tags. `<% Foo::Bar %>` is evaluated but its return value is discarded. Use `<%= Foo::Bar %>` to output the value or remove the expression.",
      )

      assertOffenses(dedent`
        <% Foo::Bar %>
      `)
    })

    test("fails for bare method call without receiver", () => {
      expectError(
        "Avoid unused expressions in silent ERB tags. `<% some_method %>` is evaluated but its return value is discarded. Use `<%= some_method %>` to output the value or remove the expression.",
      )

      assertOffenses(dedent`
        <% some_method %>
      `)
    })

    test("fails for multiple unused expressions", () => {
      expectError(
        "Avoid unused expressions in silent ERB tags. `<% @user.name %>` is evaluated but its return value is discarded. Use `<%= @user.name %>` to output the value or remove the expression.",
      )
      expectError(
        "Avoid unused expressions in silent ERB tags. `<% @title %>` is evaluated but its return value is discarded. Use `<%= @title %>` to output the value or remove the expression.",
      )

      assertOffenses(dedent`
        <% @user.name %>
        <% @title %>
      `)
    })

    test("fails for method call on constant", () => {
      expectError(
        "Avoid unused expressions in silent ERB tags. `<% User.count %>` is evaluated but its return value is discarded. Use `<%= User.count %>` to output the value or remove the expression.",
      )

      assertOffenses(dedent`
        <% User.count %>
      `)
    })

    test("still fails for non-block-local calls inside render block", () => {
      expectError(
        "Avoid unused expressions in silent ERB tags. `<% @user.name %>` is evaluated but its return value is discarded. Use `<%= @user.name %>` to output the value or remove the expression.",
      )

      assertOffenses(dedent`
        <%= render BlogComponent.new do |component| %>
          <% @user.name %>
        <% end %>
      `)
    })

    test("still fails for bare block local read inside render block", () => {
      expectError(
        "Avoid unused expressions in silent ERB tags. `<% component %>` is evaluated but its return value is discarded. Use `<%= component %>` to output the value or remove the expression.",
      )

      assertOffenses(dedent`
        <%= render BlogComponent.new do |component| %>
          <% component %>
        <% end %>
      `)
    })

    test("still fails for calls on an arbitrary (non-slot) block local", () => {
      expectError(
        "Avoid unused expressions in silent ERB tags. `<% x.slot_setter(\"d\") %>` is evaluated but its return value is discarded. Use `<%= x.slot_setter(\"d\") %>` to output the value or remove the expression.",
      )

      assertOffenses(dedent`
        <% plain_method do |x| %>
          <% x.slot_setter("d") %>
        <% end %>
      `)
    })

    test("still fails for a bare block local read inside a wrapper helper block", () => {
      expectError(
        "Avoid unused expressions in silent ERB tags. `<% card %>` is evaluated but its return value is discarded. Use `<%= card %>` to output the value or remove the expression.",
      )

      assertOffenses(dedent`
        <%= card_component do |card| %>
          <% card %>
        <% end %>
      `)
    })

    test("still fails for slot setters on a receiver that is not a block local inside a wrapper helper block", () => {
      expectError(
        "Avoid unused expressions in silent ERB tags. `<% @card.with_title(\"Title\") %>` is evaluated but its return value is discarded. Use `<%= @card.with_title(\"Title\") %>` to output the value or remove the expression.",
      )

      assertOffenses(dedent`
        <%= card_component do |card| %>
          <% @card.with_title("Title") %>
        <% end %>
      `)
    })

    test("still fails for slot setters on a block local outside its block", () => {
      expectError(
        "Avoid unused expressions in silent ERB tags. `<% card.with_title(\"Title\") %>` is evaluated but its return value is discarded. Use `<%= card.with_title(\"Title\") %>` to output the value or remove the expression.",
      )

      assertOffenses(dedent`
        <%= card_component do |card| %>
          <% card.with_header %>
        <% end %>

        <% card.with_title("Title") %>
      `)
    })

    test("still fails for calls on a receiver other than a slot builder inside a slot block", () => {
      expectError(
        "Avoid unused expressions in silent ERB tags. `<% other_receiver.slot_setter(\"c\") %>` is evaluated but its return value is discarded. Use `<%= other_receiver.slot_setter(\"c\") %>` to output the value or remove the expression.",
      )

      assertOffenses(dedent`
        <%= render Outer.new do |outer| %>
          <% outer.with_item do |item| %>
            <% other_receiver.slot_setter("c") %>
          <% end %>
        <% end %>
      `)
    })

    test("suggests the expression with the original tag closing", () => {
      expectError(
        "Avoid unused expressions in silent ERB tags. `<% helper_method(arg) -%>` is evaluated but its return value is discarded. Use `<%= helper_method(arg) -%>` to output the value or remove the expression.",
      )

      assertOffenses(dedent`
        <% helper_method(arg) -%>
      `)
    })

    test("collapses newlines in the suggestion for multi-line expressions", () => {
      expectError(
        "Avoid unused expressions in silent ERB tags. `<% helper_method( arg ) %>` is evaluated but its return value is discarded. Use `<%= helper_method( arg ) %>` to output the value or remove the expression.",
      )

      assertOffenses(dedent`
        <%
          helper_method(
            arg
          )
        %>
      `)
    })

    test("reports the correct message and location when preceded by a multi-byte character", () => {
      expectError(
        "Avoid unused expressions in silent ERB tags. `<% helper_method(arg) %>` is evaluated but its return value is discarded. Use `<%= helper_method(arg) %>` to output the value or remove the expression.",
        [2, 3],
      )

      assertOffenses(dedent`
        <%# é %>
        <% helper_method(arg) %>
      `)
    })

    test("reports the correct message and location when the multi-byte character is on the same line", () => {
      expectError(
        "Avoid unused expressions in silent ERB tags. `<% link_to('→ next', path) %>` is evaluated but its return value is discarded. Use `<%= link_to('→ next', path) %>` to output the value or remove the expression.",
        [1, 6],
      )

      assertOffenses(`<p><% link_to('→ next', path) %></p>`)
    })
  })

  test("does not flag a bare read of a declared state", () => {
    expectNoOffenses(dedent`
      <%# herb:state (draft: "", pending: false) %>
      <% draft %>
      <% pending? %>
      <input value="<%= draft %>">
    `)
  })

  test("still flags a state name outside its declaring scope", () => {
    expectError("Avoid unused expressions in silent ERB tags. `<% selected %>` is evaluated but its return value is discarded. Use `<%= selected %>` to output the value or remove the expression.")

    assertOffenses(dedent`
      <% @rows.each do |row| %>
        <%# herb:state (selected: false) %>
        <input type="checkbox" checked="<%= selected %>">
      <% end %>
      <% selected %>
    `)
  })

  describe("block return values", () => {
    const summaryError = "Avoid unused expressions in silent ERB tags. `<% stats.summary %>` is evaluated but its return value is discarded. Use `<%= stats.summary %>` to output the value or remove the expression."

    test.each([
      'data = Rails.cache.fetch("key") do',
      "@rows = items.map do |item|",
      "rows ||= items.flat_map do |item|",
      "rows = items.map.with_index do |item, index|",
      "formatter = ->(item) do",
    ])("passes for the last expression of `%s`", (call) => {
      expectNoOffenses(dedent`
        <% ${call} %>
          <% count = 1 %>

          <% stats.summary %>
        <% end %>
      `)
    })

    test("passes for the last expression of a block with a chained call", () => {
      expectNoOffenses(dedent`
        <%= items.map do |item| %>
          <% item.name %>
        <% end.to_sentence %>
      `)
    })

    test("passes for the last expression of a block passed as an argument", () => {
      expectNoOffenses(dedent`
        <% concat(items.sum do |item| %>
          <% item.price %>
        <% end) %>
      `)
    })

    test("passes for the last expression of a block with a fallback", () => {
      expectNoOffenses(dedent`
        <% data = fetch do %>
          <% stats.summary %>
        <% end || {} %>
      `)
    })

    test("passes for reads as the last expression of an assigned block", () => {
      expectNoOffenses(dedent`
        <% user = fetch do %>
          <% @user %>
        <% end %>
        <% limit = fetch do %>
          <% LIMIT %>
        <% end %>
      `)
    })

    test("passes for the last expression of an assigned brace block", () => {
      expectNoOffenses(dedent`
        <% data = fetch { %>
          <% stats.summary %>
        <% } %>
      `)
    })

    test("fails for an expression that isn't last in the block", () => {
      expectError(summaryError, [2, 5])

      assertOffenses(dedent`
        <% data = fetch do %>
          <% stats.summary %>
          <% stats.total %>
        <% end %>
      `)
    })

    test("fails for an expression before the last statement of the same tag", () => {
      expectError(summaryError, [2, 5])

      assertOffenses(dedent`
        <% data = fetch do %>
          <% stats.summary; stats.total %>
        <% end %>
      `)
    })

    test("fails when Ruby precedes the closing keyword", () => {
      expectError(summaryError, [2, 5])

      assertOffenses(dedent`
        <% data = fetch do %>
          <% stats.summary %>
        <% stats.total; end %>
      `)
    })

    test("passes when only a comment tag follows the expression", () => {
      expectNoOffenses(dedent`
        <% data = fetch do %>
          <% stats.summary %>
          <%# note %>
        <% end %>
      `)
    })

    test.each(["Text", "<p></p>", "<%= stats.total %>", ""])("fails when `%s` follows the expression on its own line", (content) => {
      expectError(summaryError, [2, 5])

      assertOffenses(`<% data = fetch do %>\n  <% stats.summary %>\n  ${content}\n<% end %>\n`)
    })

    test.each([
      "result = items.each do |item|",
      "result = items.each_with_index do |item, index|",
      "result = 3.times do",
      "items.each do |item|",
    ])("fails for the last expression of `%s`, which ignores the block's value", (call) => {
      expectError(summaryError, [2, 5])

      assertOffenses(dedent`
        <% ${call} %>
          <% stats.summary %>
        <% end %>
      `)
    })

    test("fails when the result of the block call isn't used", () => {
      expectError(summaryError, [2, 5])
      expectError(summaryError, [5, 5])
      expectError(summaryError, [8, 5])
      expectError(summaryError, [11, 5])

      assertOffenses(dedent`
        <% custom_helper do %>
          <% stats.summary %>
        <% end %>
        <% custom_helper do %>
          <% stats.summary %>
        <% end if visible? %>
        <%= custom_helper do %>
          <% stats.summary %>
        <% end %>
        <% visible? && custom_helper do %>
          <% stats.summary %>
        <% end %>
      `)
    })
  })

  describe("control flow values", () => {
    const callError = (call: string) => `Avoid unused expressions in silent ERB tags. \`<% ${call} %>\` is evaluated but its return value is discarded. Use \`<%= ${call} %>\` to output the value or remove the expression.`

    test("passes for the branches of an assigned conditional", () => {
      expectNoOffenses(dedent`
        <% title = if condition %>
          <% "Option A" %>
        <% else %>
          <% t(".option_b") %>
        <% end %>
        <%= tag.h1 title %>
      `)
    })

    test("passes for the branches of an assigned case", () => {
      expectNoOffenses(dedent`
        <% title = case kind %>
        <% when "primary" %>
          <% t(".primary") %>
        <% else %>
          <% @fallback %>
        <% end %>
      `)
    })

    test("passes for the branches of a conditional at the end of a block with a used result", () => {
      expectNoOffenses(dedent`
        <% rows = items.map do |item| %>
          <% if item.name %>
            <% build_row(item) %>
          <% else %>
            <% empty_row %>
          <% end %>
        <% end %>
      `)
    })

    test("passes for the last expression of a block that ends a block with a used result", () => {
      expectNoOffenses(dedent`
        <% rows = items.map do |item| %>
          <% fetch(item) do %>
            <% build_row(item) %>
          <% end %>
        <% end %>
      `)
    })

    test("fails when text follows a block that ends in the expression", () => {
      expectError(callError("build_row(item)"))

      assertOffenses(dedent`
        <% rows = items.map do |item| %>
          <% fetch(item) do %>
            <% build_row(item) %>
          <% end %>
          Text
        <% end %>
      `)
    })

    test("fails for the branches of a conditional that isn't assigned", () => {
      expectError(callError('t(".option_a")'))
      expectError(callError('t(".option_b")'))

      assertOffenses(dedent`
        <% if condition %>
          <% t(".option_a") %>
        <% else %>
          <% t(".option_b") %>
        <% end %>
      `)
    })

    test("fails for the branches of a conditional in a block with an unused result", () => {
      expectError(callError("card_title"))

      assertOffenses(dedent`
        <%= card_component do %>
          <% if condition %>
            <% card_title %>
          <% end %>
        <% end %>
      `)
    })
  })
})
