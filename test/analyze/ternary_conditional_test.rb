# frozen_string_literal: true

require_relative "../test_helper"

module Analyze
  class TernaryConditionalTest < Minitest::Spec
    include SnapshotUtils

    test "simple ternary" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= condition ? 'yes' : 'no' %>
      HTML
    end

    test "ternary with method calls" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= user.active? ? 'active' : 'inactive' %>
      HTML
    end

    test "ternary inside html element" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <div><%= cond ? 'a' : 'b' %></div>
      HTML
    end

    test "ternary inside attribute value" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <div class="<%= cond ? 'a' : 'b' %>">content</div>
      HTML
    end

    test "ternary inside open tag" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <a <%= cond ? 'aria-current=page' : '' %>>
      HTML
    end

    test "ternary inside attribute value with static prefix" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <div class="container <%= cond ? 'active' : 'inactive' %>">content</div>
      HTML
    end

    test "ternary inside attribute value with static suffix" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <div class="<%= cond ? 'text' : 'hidden' %> mb-4">content</div>
      HTML
    end

    test "ternary inside attribute value with static prefix and suffix" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <div class="container <%= cond ? 'active' : 'inactive' %> mb-4">content</div>
      HTML
    end

    test "multiple ternaries in document" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= first ? 'a' : 'b' %>
        <%= second ? 'c' : 'd' %>
      HTML
    end

    test "ternary with string interpolation" do
      assert_parsed_snapshot(<<~'HTML', transform_conditionals: true)
        <%= cond ? "hello #{name}" : "goodbye" %>
      HTML
    end

    test "ternary with numeric values" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= active ? 1 : 0 %>
      HTML
    end

    test "ternary with nil false branch" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= cond ? 'value' : nil %>
      HTML
    end

    test "ternary with compound condition" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= user.admin? && user.active? ? 'admin' : 'user' %>
      HTML
    end

    test "non-output tag with ternary remains unchanged" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <% x = cond ? 'yes' : 'no' %>
      HTML
    end

    test "ternary with transform_conditionals disabled" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: false)
        <%= condition ? 'yes' : 'no' %>
      HTML
    end

    test "ternary with symbol branches" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= cond ? :active : :inactive %>
      HTML
    end

    test "ternary with branches that would be HTML-escaped" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= cond ? '<b>' : 'a & b' %>
      HTML
    end

    test "ternary with numeric branches that render differently than they are written" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= cond ? 1_000 : 0x1f %>
      HTML
    end

    test "ternary with render calls in both branches" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, transform_conditionals: true, prism_nodes: true)
        <%= user ? render("card", user: user) : render("empty") %>
      HTML
    end

    test "ternary with a render call in parentheses" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, transform_conditionals: true, prism_nodes: true)
        <%= user ? "User" : (render "empty", title: "None") %>
      HTML
    end

    test "ternary with render calls without spaces around the branches" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, transform_conditionals: true, prism_nodes: true)
        <%= user ?render("card"):render("empty") %>
      HTML
    end

    test "ternary with render calls on their own lines after multibyte characters" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, transform_conditionals: true, prism_nodes: true)
        é <%= user ?
        render("é", user: user) :
        render("empty") %>
      HTML
    end

    test "ternary with render calls in a block" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, transform_conditionals: true, prism_nodes: true)
        <% users.each do |user| %>
          <%= user.active? ? render("card", user: user) : render("empty") %>
        <% end %>
      HTML
    end

    test "ternary with render calls and postfix if" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, transform_conditionals: true, prism_nodes: true)
        <%= (user ? render("card") : render("empty")) if visible? %>
      HTML
    end

    test "ternary with a render call as an argument remains a content node" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, transform_conditionals: true, prism_nodes: true)
        <%= user ? wrap(render("card")) : "None" %>
      HTML
    end

    test "ternary with a local variable named render remains a content node" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, transform_conditionals: true, prism_nodes: true)
        <%= (render = title) ? render : "None" %>
      HTML
    end

    test "ternary with a render call with layout and an inline block" do
      assert_parsed_snapshot(<<~HTML, render_nodes: true, transform_conditionals: true)
        <%= visible? ? render(layout: "wrapper") { "body" } : "None" %>
      HTML
    end

    test "ternary with adjacent string literal branches" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= cond ? 'a' 'b' : 'c' %>
      HTML
    end

    test "ternary with adjacent string literals that would be HTML-escaped" do
      assert_parsed_snapshot(<<~HTML, transform_conditionals: true)
        <%= cond ? 'a' '<b>' : 'c' %>
      HTML
    end

    test "ternary with a null byte in adjacent string literals" do
      assert_parsed_snapshot(<<~'HTML', transform_conditionals: true)
        <%= cond ? "a" "\0b" : "c" %>
      HTML
    end
  end
end
