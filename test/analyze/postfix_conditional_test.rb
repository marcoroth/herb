# frozen_string_literal: true

require_relative "../test_helper"

module Analyze
  class PostfixConditionalTest < Minitest::Spec
    include SnapshotUtils

    test "string literal with postfix if" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= 'aria-current=page' if selected %>
      HTML
    end

    test "string literal with postfix unless" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= 'text' unless hidden? %>
      HTML
    end

    test "symbol with postfix if" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= :active if selected %>
      HTML
    end

    test "variable with postfix if" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= hello if condition? %>
      HTML
    end

    test "method call with postfix unless" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= complex_method(arg) unless disabled? %>
      HTML
    end

    test "no postfix remains unchanged" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= 'text' %>
      HTML
    end

    test "non-output tag remains unchanged" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <% something if condition %>
      HTML
    end

    test "inside open tag context" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <a href="/" <%= 'aria-current=page' if selected %>>About</a>
      HTML
    end

    test "block if remains unchanged" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= if condition then 'yes' end %>
      HTML
    end

    test "multiple statements remains unchanged" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= x = 1; x if condition %>
      HTML
    end

    test "postfix with complex body expression" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= render(partial: 'header') if show_header? %>
      HTML
    end

    test "postfix with string interpolation" do
      assert_parsed_snapshot(<<~'HTML', transform_conditionals: true)
        <%= "hello #{name}" if greeting? %>
      HTML
    end

    test "inside attribute value" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <div class="<%= 'active' if selected %>">content</div>
      HTML
    end

    test "method chain with postfix if" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= user.name.upcase if user.present? %>
      HTML
    end

    test "compound condition with postfix if" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= 'admin' if user.admin? && user.active? %>
      HTML
    end

    test "multiple postfix tags in document" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= 'first' if show_first? %>
        <%= 'second' unless hide_second? %>
      HTML
    end

    test "postfix inside html element body" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <div><%= 'text' if visible? %></div>
      HTML
    end

    test "erb comment remains unchanged" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%# 'text' if condition %>
      HTML
    end

    test "escaped erb tag remains unchanged" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%%= 'text' if condition %>
      HTML
    end

    test "numeric literal with postfix if" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= 42 if show_count? %>
      HTML
    end

    test "array literal with postfix if" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= [1, 2, 3] if show_list? %>
      HTML
    end

    test "hash literal with postfix unless" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= { key: 'value' } unless empty? %>
      HTML
    end

    test "postfix with negated condition" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= 'text' if !hidden %>
      HTML
    end

    test "option disabled leaves postfix unchanged" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: false)
        <%= 'text' if condition %>
      HTML
    end

    test "tag helper call with postfix if without action_view_helpers" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true, action_view_helpers: false)
        <%= tag.div("hello", class: "container") if show? %>
      HTML
    end

    test "tag helper call with postfix unless without action_view_helpers" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true, action_view_helpers: false)
        <%= tag.p("content") unless hidden? %>
      HTML
    end

    test "content_tag call with postfix if without action_view_helpers" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true, action_view_helpers: false)
        <%= content_tag(:span, "text", class: "highlight") if visible? %>
      HTML
    end

    test "link_to call with postfix if without action_view_helpers" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true, action_view_helpers: false)
        <%= link_to("Home", root_path) if show_link? %>
      HTML
    end

    test "ternary with postfix if" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= (condition? ? "true" : "false") if another_condition? %>
      HTML
    end

    test "ternary with postfix unless" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= (condition? ? "true" : "false") unless hidden? %>
      HTML
    end

    test "ternary without spaces around branches with postfix if" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= (condition? ? "true":"false") if another_condition? %>
      HTML
    end

    test "postfix with a body that would be HTML-escaped" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= '<b>' if selected %>
      HTML
    end

    test "body and condition over multiple lines" do
      assert_parsed_snapshot("<%= foo(1,\n  2) if\n  x %>", transform_conditionals: true)
    end

    test "multibyte characters in the body" do
      assert_parsed_snapshot(%(<p>é</p><%= "é" + a if b %>), transform_conditionals: true)
    end

    test "string literal on its own line" do
      assert_parsed_snapshot("<%=\n  'é' if x %>", transform_conditionals: true)
    end

    test "tag helper on its own line" do
      assert_parsed_snapshot("<%=\n  link_to 'é', x_path, class: 'a' if x %>", action_view_helpers: true)
    end

    test "render call with postfix if" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, transform_conditionals: true, prism_nodes: true)
        <%= render "card" if visible? %>
      HTML
    end

    test "render call with postfix unless" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, transform_conditionals: true, prism_nodes: true)
        <%= render "card" unless hidden? %>
      HTML
    end

    test "render call with locals and postfix if over multiple lines after multibyte characters" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, transform_conditionals: true, prism_nodes: true)
        é <%= render partial: "é/card",
          locals: { title: "é", user: user } if
          visible? %>
      HTML
    end

    test "render calls with postfix conditionals in a block" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, transform_conditionals: true, prism_nodes: true)
        <% users.each do |user| %>
          <%= render "card", user: user if user.active? %>
          <%= render "empty" unless user.active? %>
        <% end %>
      HTML
    end

    test "render call with postfix if in a regular if" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, transform_conditionals: true, prism_nodes: true)
        <% if user %>
          <%= render "card" if visible? %>
        <% end %>
      HTML
    end

    test "render call with postfix if in an attribute value" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, transform_conditionals: true)
        <div class="<%= render "classes" if visible? %>"></div>
      HTML
    end

    test "render call with postfix if and deep prism nodes" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, transform_conditionals: true, prism_nodes: true, prism_nodes_deep: true)
        <%= render "card" if visible? %>
      HTML
    end

    test "render call with postfix if and action_view_helpers" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, action_view_helpers: true)
        <%= render "card" if visible? %>
      HTML
    end

    test "render call with an inline block and postfix if" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, transform_conditionals: true)
        <%= render("card") { |card| card.title } if visible? %>
      HTML
    end

    test "render call without arguments and postfix if" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, transform_conditionals: true)
        <%= render if visible? %>
      HTML
    end

    test "render call with postfix if without render_nodes" do
      assert_parsed_snapshot(<<~HTML, render_nodes: false, transform_conditionals: true)
        <%= render "card" if visible? %>
      HTML
    end

    test "render call with postfix if without transform_conditionals" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, transform_conditionals: false)
        <%= render "card" if visible? %>
      HTML
    end

    test "local variable named render with postfix if remains a content node" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, transform_conditionals: true, prism_nodes: true)
        <% render = title %>
        <%= render if visible? %>
      HTML
    end

    test "render call with arguments and postfix if next to a local variable named render" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, transform_conditionals: true, prism_nodes: true)
        <% render = title %>
        <%= render "card", title: render if visible? %>
      HTML
    end

    test "render call with layout, an inline block and postfix if" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, transform_conditionals: true)
        <%= render(layout: "wrapper") { "body" } if visible? %>
      HTML
    end

    test "render call with layout, a block argument and postfix if" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, transform_conditionals: true)
        <%= render(layout: "wrapper", &block) if visible? %>
      HTML
    end

    test "render call with layout, no block and postfix if reports an error" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, transform_conditionals: true)
        <%= render(layout: "wrapper") if visible? %>
      HTML
    end

    test "postfix if with a literal in an unquoted attribute value" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <div title=<%= "a b" if visible? %>></div>
      HTML
    end

    test "postfix if with a literal in a quoted attribute value" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <div title="<%= "a b" if visible? %>"></div>
      HTML
    end

    test "postfix if reading a local assigned in the body" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true, transform_conditionals: true)
        <%= x = 'a' if x.nil? %>
      HTML
    end

    test "postfix unless reading a local assigned in the body" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true, transform_conditionals: true)
        <%= x = 'a' unless x %>
      HTML
    end

    test "postfix if reading a local assigned with an operator in the body" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true, transform_conditionals: true)
        <%= (x ||= 'a') if x.nil? %>
      HTML
    end

    test "postfix if reading a local assigned with multiple assignment in the body" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true, transform_conditionals: true)
        <%= (x, y = 'a', 'b').first if x.nil? %>
      HTML
    end

    test "postfix if reading a local assigned in a ternary in the body" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true, transform_conditionals: true)
        <%= (x = 'a') ? 'b' : 'c' if x.nil? %>
      HTML
    end

    test "postfix if reading a local assigned in a helper option" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true, transform_conditionals: true)
        <%= tag.div(id: (x = 'a')) if x.nil? %>
      HTML
    end

    test "postfix if assigning a local the body calls as a method" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true, transform_conditionals: true)
        <%= x if (x = y) %>
      HTML
    end

    test "postfix if with a local assigned in the body and an unrelated condition" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true, transform_conditionals: true)
        <%= x = 'a' if y %>
      HTML
    end

    test "postfix if with the same block parameter in the body and the condition" do
      assert_parsed_snapshot(<<~HTML, action_view_helpers: true, transform_conditionals: true)
        <%= z.map { |x| x }.first if z.any? { |x| x } %>
      HTML
    end
  end
end
