# frozen_string_literal: true

require_relative "../test_helper"

module Analyze
  class CompleteControlFlowTest < Minitest::Spec
    include SnapshotUtils

    test "complete if before a block opener" do
      assert_parsed_snapshot(<<~HTML)
        <% x = if a
             1
           end
           items.each do |element| %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete if with elsif and else before a block opener" do
      assert_parsed_snapshot(<<~HTML)
        <% if a
             1
           elsif b
             2
           else
             3
           end
           items.each do |element| %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete unless before a block opener" do
      assert_parsed_snapshot(<<~HTML)
        <% unless a
             1
           end
           items.each do |element| %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete while before a block opener" do
      assert_parsed_snapshot(<<~HTML)
        <% while a
             1
           end
           items.each do |element| %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete until before a block opener" do
      assert_parsed_snapshot(<<~HTML)
        <% until a
             1
           end
           items.each do |element| %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete for before a block opener" do
      assert_parsed_snapshot(<<~HTML)
        <% for a in b
             1
           end
           items.each do |element| %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete begin with rescue before a block opener" do
      assert_parsed_snapshot(<<~HTML)
        <% begin
             1
           rescue
             2
           end
           items.each do |element| %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "method definition with an implicit begin before a block opener" do
      assert_parsed_snapshot(<<~HTML)
        <% def foo
             1
           rescue
             2
           end
           items.each do |element| %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete if before a brace block opener" do
      assert_parsed_snapshot(<<~HTML)
        <% if a then b end
           items.each { |element| %>
          <p>hi</p>
        <% } %>
      HTML
    end

    test "complete if before a lambda opener" do
      assert_parsed_snapshot(<<~HTML)
        <% if a then b end
           callback = ->(element) do %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete begin before if with else" do
      assert_parsed_snapshot(<<~HTML)
        <% x ||= begin
             1
           end
           if x %>
          <p>hi</p>
        <% else %>
          <p>bye</p>
        <% end %>
      HTML
    end

    test "complete if before while" do
      assert_parsed_snapshot(<<~HTML)
        <% if a
             1
           end
           while x %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete if before case" do
      assert_parsed_snapshot(<<~HTML)
        <% if a
             1
           end
           case x %>
        <% when 1 %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete if with then before if" do
      assert_parsed_snapshot(<<~HTML)
        <% if a then b end
           if x %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete if before if with then" do
      assert_parsed_snapshot(<<~HTML)
        <% if a
             1
           end
           if x then %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete if inside an open if" do
      assert_parsed_snapshot(<<~HTML)
        <% if a
             if b
               1
             end %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "postfix if before a block opener" do
      assert_parsed_snapshot(<<~HTML)
        <% y = 1 if a
           items.each do |element| %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "postfix unless before a block opener" do
      assert_parsed_snapshot(<<~HTML)
        <% y = 1 unless a
           items.each do |element| %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "postfix while before a block opener" do
      assert_parsed_snapshot(<<~HTML)
        <% y += 1 while a
           items.each do |element| %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "postfix until before a block opener" do
      assert_parsed_snapshot(<<~HTML)
        <% y += 1 until a
           items.each do |element| %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "begin with postfix while before a block opener" do
      assert_parsed_snapshot(<<~HTML)
        <% begin
             y
           end while a
           items.each do |element| %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "next with postfix if before a block opener inside a block" do
      assert_parsed_snapshot(<<~HTML)
        <% groups.each do |items| %>
          <% next if items.empty?
             items.each do |element| %>
            <p>hi</p>
          <% end %>
        <% end %>
      HTML
    end

    test "return with postfix unless before if" do
      assert_parsed_snapshot(<<~HTML)
        <% return unless a
           if x %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "ternary before a block opener" do
      assert_parsed_snapshot(<<~HTML)
        <% y = a ? 1 : 2
           items.each do |element| %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "yield before a block opener" do
      assert_parsed_snapshot(<<~HTML)
        <% foo(yield)
           items.each do |element| %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "yield before if" do
      assert_parsed_snapshot(<<~HTML)
        <% x = yield
           if x %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "yield with postfix if" do
      assert_parsed_snapshot(<<~HTML)
        <%= yield if a %>
      HTML
    end

    test "complete if with yield" do
      assert_parsed_snapshot(<<~HTML)
        <% if a
             yield
           end %>
      HTML
    end

    test "complete begin with yield" do
      assert_parsed_snapshot(<<~HTML)
        <% begin
             yield
           end %>
      HTML
    end

    test "complete while with yield" do
      assert_parsed_snapshot(<<~HTML)
        <% while a
             yield
           end %>
      HTML
    end

    test "assignment before a block opener" do
      assert_parsed_snapshot(<<~HTML)
        <% x = 1
           items.each do |element| %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "block opener assigned to a variable" do
      assert_parsed_snapshot(<<~HTML)
        <% result = items.map do |element| %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete block with other parameters before a block opener" do
      assert_parsed_snapshot(<<~HTML)
        <% groups.each { |group| group }
           form_with(model: post) do |form| %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "yield as an argument of a call with a block" do
      assert_parsed_snapshot(<<~HTML)
        <%= foo(yield) do |element| %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "block opened inside the arguments of an unclosed call" do
      assert_parsed_snapshot(<<~HTML)
        <% concat(items.sum do |item| %>
          <% item.price %>
        <% end) %>
      HTML
    end

    test "block opened inside an unclosed array" do
      assert_parsed_snapshot(<<~HTML)
        <% list = [items.map do |item| %>
          <p>hi</p>
        <% end] %>
      HTML
    end

    test "duplicated block parameter after an assignment is reported once" do
      assert_parsed_snapshot(<<~HTML)
        <% x = 1
           items.each do |item, item| %>
          <p>hi</p>
        <% end %>
      HTML
    end
  end
end
