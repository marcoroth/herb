# frozen_string_literal: true

require_relative "../test_helper"

module Analyze
  class CaseTest < Minitest::Spec
    include SnapshotUtils

    test "case statement" do
      assert_parsed_snapshot(<<~HTML)
        <% case variable %>
        <% when String %>
          String
        <% end %>
      HTML
    end

    test "case statement with multiple when" do
      assert_parsed_snapshot(<<~HTML)
        <% case variable %>
        <% when String %>
          String
        <% when Integer %>
          Integer
        <% end %>
      HTML
    end

    test "case statement with else" do
      assert_parsed_snapshot(<<~HTML)
        <% case variable %>
        <% when String %>
          String
        <% else %>
          else
        <% end %>
      HTML
    end

    test "case statement with multiple when and else" do
      assert_parsed_snapshot(<<~HTML)
        <% case variable %>
        <% when String %>
          String
        <% when Integer %>
          Integer
        <% else %>
          else
        <% end %>
      HTML
    end

    test "case statement wrapped in element" do
      assert_parsed_snapshot(<<~HTML)
        <h1>
          <% case variable %>
          <% when String %>
            String
          <% when Integer %>
            Integer
          <% else %>
            else
          <% end %>
        </h1>
      HTML
    end

    test "nested cases" do
      assert_parsed_snapshot(<<~HTML)
        <% case variable %>
        <% when String %>
          String

          <% case variable %>
          <% when Integer %>
            Integer
          <% end %>
        <% end %>
      HTML
    end

    test "case with children before first when" do
      assert_parsed_snapshot(<<~HTML)
        <% case variable %>
          before when
        <% when String %>
          String
        <% end %>
      HTML
    end

    test "case with block inside when" do
      assert_parsed_snapshot(<<~HTML)
        <% case 1 %>
        <% when 1 %>
          <%= content_tag(:p) do %>
            Yep
          <% end %>
        <% end %>
      HTML
    end

    test "case with multiple blocks in when" do
      assert_parsed_snapshot(<<~HTML)
        <% case status %>
        <% when :active %>
          <%= content_tag(:div) do %>
            Active
          <% end %>
          <%= content_tag(:span) do %>
            Badge
          <% end %>
        <% end %>
      HTML
    end

    test "case with nested blocks in when" do
      assert_parsed_snapshot(<<~HTML)
        <% case level %>
        <% when 1 %>
          <%= content_tag(:div) do %>
            <%= content_tag(:p) do %>
              Nested
            <% end %>
          <% end %>
        <% end %>
      HTML
    end

    test "case with block in multiple when clauses" do
      assert_parsed_snapshot(<<~HTML)
        <% case type %>
        <% when :a %>
          <%= form_for(obj) do |f| %>
            Form A
          <% end %>
        <% when :b %>
          <%= form_for(obj) do |f| %>
            Form B
          <% end %>
        <% end %>
      HTML
    end

    test "case with if statement inside when" do
      assert_parsed_snapshot(<<~HTML)
        <% case status %>
        <% when :active %>
          <% if admin? %>
            Admin view
          <% end %>
        <% end %>
      HTML
    end

    test "case with yield" do
      assert_parsed_snapshot(<<~HTML)
        <% case yield(:a) %>
        <% when 'a' %>
          aaa
        <% end %>
      HTML
    end

    test "case and when split across a CRLF line ending in the same ERB tag" do
      assert_parsed_snapshot("<% case x\r\n   when 1 %>a<% end %>")
    end

    test "complete case inside a block opened in the same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% items.each do |element|
          x = case type
          when "a"
            1
          end %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete case statement with else inside a block opened in the same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% items.each do |element|
          case type
          when "a"
            1
          else
            2
          end %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete case inside a brace block opened in the same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% items.each { |element|
          x = case type
          when "a"
            1
          end %>
          <p>hi</p>
        <% } %>
      HTML
    end

    test "complete case with a heredoc in when inside a block opened in the same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% items.each do |element|
          x = case type
          when "a"
            <<~TEXT
              case when end
            TEXT
          end %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete nested cases inside a block opened in the same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% items.each do |element|
          x = case type
          when "a"
            case kind
            when "b"
              1
            end
          end %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete case with next inside a block opened in the same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% items.each do |element|
          case type
          when nil then next
          end %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete case before a block opener in the same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% x = case type
           when "a"
             1
           end
           items.each do |element| %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete case with return before a block opener in the same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% case type
           when nil then return
           end
           items.each do |element| %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete case before if in the same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% x = case type
           when "a"
             1
           end
           if x %>
          <p>hi</p>
        <% else %>
          <p>bye</p>
        <% end %>
      HTML
    end

    test "complete case before unless in the same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% x = case type
           when "a"
             1
           end
           unless x %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete case before while in the same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% x = case type
           when "a"
             1
           end
           while x %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete case before begin in the same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% x = case type
           when "a"
             1
           end
           begin %>
          <p>hi</p>
        <% rescue %>
          <p>bye</p>
        <% end %>
      HTML
    end

    test "complete case before an open case in the same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% x = case type
           when "a"
             1
           end
           case kind %>
        <% when "b" %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete case before an open case with its first when in the same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% x = case type
           when "a"
             1
           end
           case kind
           when "b" %>
          <p>hi</p>
        <% when "c" %>
          <p>bye</p>
        <% end %>
      HTML
    end

    test "complete case in the predicate of an open case" do
      assert_parsed_snapshot(<<~HTML)
        <% case (case type when "a" then 1 end) %>
        <% when 1 %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete case inside an open case with its first when in the same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% case kind
           when "b"
             x = case type
             when "a"
               1
             end %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete case after when in the same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% case kind %>
        <% when "b"
           x = case type
           when "a"
             1
           end %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete case after else in the same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% if kind %>
          <p>hi</p>
        <% else
           x = case type
           when "a"
             1
           end %>
          <p>bye</p>
        <% end %>
      HTML
    end

    test "complete case after end in the same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% if kind %>
          <p>hi</p>
        <% end
           x = case type
           when "a"
             1
           end %>
      HTML
    end

    test "complete case with yield" do
      assert_parsed_snapshot(<<~HTML)
        <% case type
           when "a" then yield
           end %>
        <p>hi</p>
      HTML
    end

    test "case and first when on a new line in the same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% case x
           when "a" %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "open case with a heredoc in its first when in the same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% case x
           when "a"
             y = <<~TEXT
               end
             TEXT
        %>
          <p>hi</p>
        <% end %>
      HTML
    end
  end
end
