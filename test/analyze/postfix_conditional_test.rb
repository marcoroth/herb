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
  end
end
