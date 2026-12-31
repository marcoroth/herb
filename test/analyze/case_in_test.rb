# frozen_string_literal: true

require_relative "../test_helper"

module Analyze
  class CaseInTest < Minitest::Spec
    include SnapshotUtils

    test "case in statement" do
      assert_parsed_snapshot(<<~HTML)
        <% case variable %>
        <% in [Integer] %>
          Integer
        <% else %>
          else
        <% end %>
      HTML
    end

    test "case in statement with multiple in" do
      assert_parsed_snapshot(<<~HTML)
        <% case variable %>
        <% in [String] %>
          String
        <% in [Integer] %>
          Integer
        <% end %>
      HTML
    end

    test "case in statement with else" do
      assert_parsed_snapshot(<<~HTML)
        <% case variable %>
        <% in [String] %>
          String
        <% else %>
          else
        <% end %>
      HTML
    end

    test "case in statement with multiple in and else" do
      assert_parsed_snapshot(<<~HTML)
        <% case variable %>
        <% in [String] %>
          String
        <% in [Integer] %>
          Integer
        <% else %>
          else
        <% end %>
      HTML
    end

    test "case in statement wrapped in element" do
      assert_parsed_snapshot(<<~HTML)
        <h1>
          <% case variable %>
          <% in [String] %>
            String
          <% in [Integer] %>
            Integer
          <% else %>
            else
          <% end %>
        </h1>
      HTML
    end

    test "nested cases ins" do
      assert_parsed_snapshot(<<~HTML)
        <% case variable %>
        <% in [String] %>
          String

          <% case variable %>
          <% in [Integer] %>
            Integer
          <% end %>
        <% end %>
      HTML
    end

    test "case in with children before first in" do
      assert_parsed_snapshot(<<~HTML)
        <% case variable %>
          before in
        <% in [String] %>
          String
        <% end %>
      HTML
    end

    test "case in with block inside in clause" do
      assert_parsed_snapshot(<<~HTML)
        <% case result %>
        <% in { status: :success } %>
          <%= content_tag(:div) do %>
            Success!
          <% end %>
        <% end %>
      HTML
    end

    test "case in with multiple blocks in in clause" do
      assert_parsed_snapshot(<<~HTML)
        <% case data %>
        <% in { type: :alert } %>
          <%= content_tag(:div) do %>
            Alert
          <% end %>
          <%= content_tag(:span) do %>
            Icon
          <% end %>
        <% end %>
      HTML
    end

    test "case in with if statement inside in clause" do
      assert_parsed_snapshot(<<~HTML)
        <% case value %>
        <% in [Integer] %>
          <% if positive? %>
            Positive
          <% end %>
        <% end %>
      HTML
    end

    test "case in with a capture in a hash pattern" do
      assert_parsed_snapshot(<<~HTML)
        <% case value %>
        <% in { title: String => title } %>
          Match
        <% end %>
      HTML
    end

    test "case in with a capture in a hash pattern and an if guard" do
      assert_parsed_snapshot(<<~HTML)
        <% case value %>
        <% in { title: String => title } if title.present? %>
          Match
        <% end %>
      HTML
    end

    test "case in with a capture in a hash pattern and an unless guard" do
      assert_parsed_snapshot(<<~HTML)
        <% case value %>
        <% in { title: String => title } unless title.empty? %>
          Match
        <% end %>
      HTML
    end

    test "case in with a block in the guard of a hash pattern with a capture" do
      assert_parsed_snapshot(<<~HTML)
        <% case value %>
        <% in { title: String => title } if title.chars.any? { |char| char == "a" } %>
          Match
        <% end %>
      HTML
    end

    test "case in with captures in an array pattern" do
      assert_parsed_snapshot(<<~HTML)
        <% case value %>
        <% in [Integer => first, *] %>
          Match
        <% end %>
      HTML
    end

    test "case in with a capture in a find pattern" do
      assert_parsed_snapshot(<<~HTML)
        <% case value %>
        <% in [*, Integer => number, *] %>
          Match
        <% end %>
      HTML
    end

    test "case in with a hash pattern with a capture inside a find pattern" do
      assert_parsed_snapshot(<<~HTML)
        <% case value %>
        <% in [*, { title: String => title }, *] %>
          Match
        <% end %>
      HTML
    end

    test "case in with a capture in a nested hash pattern" do
      assert_parsed_snapshot(<<~HTML)
        <% case value %>
        <% in { post: { title: String => title } } %>
          Match
        <% end %>
      HTML
    end

    test "case in with captures in multiple nested hash patterns" do
      assert_parsed_snapshot(<<~HTML)
        <% case value %>
        <% in [{ title: String => title }, { count: Integer => count }] %>
          Match
        <% end %>
      HTML
    end

    test "case in with keyword named keys in a hash pattern with captures" do
      assert_parsed_snapshot(<<~HTML)
        <% case value %>
        <% in { begin: Integer => first, end: Integer => last } %>
          Match
        <% end %>
      HTML
    end

    test "case in with a capture in a hash pattern and then" do
      assert_parsed_snapshot(<<~HTML)
        <% case value %>
        <% in { title: String => title } then %>
          Match
        <% end %>
      HTML
    end

    test "case in with a capture in a hash pattern, a guard and then" do
      assert_parsed_snapshot(<<~HTML)
        <% case value %>
        <% in { title: String => title } if title.present? then %>
          Match
        <% end %>
      HTML
    end

    test "case in with a capture in a hash pattern and a body after then" do
      assert_parsed_snapshot(<<~HTML)
        <% case value %>
        <% in { title: String => title } then log(title) %>
          Match
        <% end %>
      HTML
    end

    test "case in with captures in a multi-line hash pattern" do
      assert_parsed_snapshot(<<~HTML)
        <% case value %>
        <% in {
          title: String => title,
          count: Integer => count
        } %>
          Match
        <% end %>
      HTML
    end

    test "case in with a capture in a hash pattern and end in same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% case value %>
        <% in { title: String => title } then log(title)
        end %>
      HTML
    end

    test "case in with a capture in a hash pattern and another in clause in same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% case value %>
        <% in Integer then log(1); in { title: String => title } %>
          Match
        <% end %>
      HTML
    end

    test "case in with a capture in a hash pattern and else in same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% case value %>
        <% in { title: String => title } then log(title); else %>
          Other
        <% end %>
      HTML
    end

    test "complete case in inside a block opened in the same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% items.each do |element|
          x = case type
          in String
            1
          end %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete case in before if in the same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% x = case type
           in String
             1
           end
           if x %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete case in before an open case with its first in in the same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% x = case type
           in String
             1
           end
           case kind
           in Integer %>
          <p>hi</p>
        <% in Float %>
          <p>bye</p>
        <% end %>
      HTML
    end

    test "complete case before an open case in with its first in in the same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% x = case type
           when "a"
             1
           end
           case kind
           in Integer %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete case in before an open case with its first when in the same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% x = case type
           in String
             1
           end
           case kind
           when "b" %>
          <p>hi</p>
        <% end %>
      HTML
    end

    test "complete case in after in in the same ERB tag" do
      assert_parsed_snapshot(<<~HTML)
        <% case kind %>
        <% in Integer
           x = case type
           in String
             1
           end %>
          <p>hi</p>
        <% end %>
      HTML
    end
  end
end
