# frozen_string_literal: true

require_relative "../../test_helper"

module Parser
  module Prism
    class PrismNodesTest < Minitest::Spec
      include SnapshotUtils

      test "expression tag with string" do
        assert_parsed_snapshot(%(<%= "hello" %>), prism_nodes: true)
      end

      test "expression tag with String" do
        assert_parsed_snapshot(%(<%= "String" %>), prism_nodes: true)
      end

      test "expression tag with method call" do
        assert_parsed_snapshot(%(<%= user.name %>), prism_nodes: true)
      end

      test "expression tag with instance variable" do
        assert_parsed_snapshot(%(<%= @name %>), prism_nodes: true)
      end

      test "expression tag with chained method call" do
        assert_parsed_snapshot(%(<%= user.posts.count %>), prism_nodes: true)
      end

      test "expression tag with method call and arguments" do
        assert_parsed_snapshot(%(<%= link_to "Home", root_path %>), prism_nodes: true)
      end

      test "expression tag with ternary" do
        assert_parsed_snapshot(%(<%= admin? ? "Yes" : "No" %>), prism_nodes: true)
      end

      test "expression tag with arithmetic" do
        assert_parsed_snapshot(%(<%= 1 + 2 %>), prism_nodes: true)
      end

      test "expression tag with string interpolation" do
        assert_parsed_snapshot('<%= "hello #{name}" %>', prism_nodes: true)
      end

      test "non-output tag with assignment" do
        assert_parsed_snapshot(%(<% x = 1 %>), prism_nodes: true)
      end

      test "non-output tag with method call" do
        assert_parsed_snapshot(%(<% render partial: "header" %>), prism_nodes: true)
      end

      test "if statement" do
        assert_parsed_snapshot(%(<% if true %><%= "yes" %><% end %>), prism_nodes: true)
      end

      test "if/else statement" do
        assert_parsed_snapshot(%(<% if admin? %><%= "admin" %><% else %><%= "user" %><% end %>), prism_nodes: true)
      end

      test "if/elsif/else statement" do
        assert_parsed_snapshot(%(<% if a? %>A<% elsif b? %>B<% else %>C<% end %>), prism_nodes: true)
      end

      test "if with predicate method" do
        assert_parsed_snapshot(%(<% if user.admin? %><%= user.name %><% end %>), prism_nodes: true)
      end

      test "unless statement" do
        assert_parsed_snapshot(%(<% unless hidden? %><%= content %><% end %>), prism_nodes: true)
      end

      test "unless/else statement" do
        assert_parsed_snapshot(%(<% unless admin? %><%= "restricted" %><% else %><%= "welcome" %><% end %>), prism_nodes: true)
      end

      test "each block" do
        assert_parsed_snapshot(%(<% items.each do |item| %><%= item %><% end %>), prism_nodes: true)
      end

      test "each_with_index block" do
        assert_parsed_snapshot(%(<% items.each_with_index do |item, index| %><%= item %><% end %>), prism_nodes: true)
      end

      test "map block" do
        assert_parsed_snapshot(%(<% items.map do |item| %><%= item.name %><% end %>), prism_nodes: true)
      end

      test "times block" do
        assert_parsed_snapshot(%(<% 3.times do |i| %><%= i %><% end %>), prism_nodes: true)
      end

      test "while loop" do
        assert_parsed_snapshot(%(<% while running? %><%= status %><% end %>), prism_nodes: true)
      end

      test "until loop" do
        assert_parsed_snapshot(%(<% until done? %><%= progress %><% end %>), prism_nodes: true)
      end

      test "for loop" do
        assert_parsed_snapshot(%(<% for item in items %><%= item %><% end %>), prism_nodes: true)
      end

      test "case/when" do
        assert_parsed_snapshot(%(<% case role %><% when "admin" %><%= "Admin" %><% when "user" %><%= "User" %><% end %>), prism_nodes: true)
      end

      test "case/when/else" do
        assert_parsed_snapshot(%(<% case status %><% when :active %>Active<% when :inactive %>Inactive<% else %>Unknown<% end %>), prism_nodes: true)
      end

      test "case/in pattern matching" do
        assert_parsed_snapshot(%(<% case data %><% in { name: } %><%= name %><% end %>), prism_nodes: true)
      end

      test "begin/rescue" do
        assert_parsed_snapshot(%(<% begin %><%= dangerous_call %><% rescue %><%= "error" %><% end %>), prism_nodes: true)
      end

      test "begin/rescue/ensure" do
        assert_parsed_snapshot(%(<% begin %><%= risky %><% rescue => e %><%= e.message %><% ensure %><%= cleanup %><% end %>), prism_nodes: true)
      end

      test "nested if inside each" do
        assert_parsed_snapshot(%(<% items.each do |item| %><% if item.visible? %><%= item.name %><% end %><% end %>), prism_nodes: true)
      end

      test "expression inside HTML" do
        assert_parsed_snapshot(%(<div class="<%= css_class %>"><%= content %></div>), prism_nodes: true)
      end

      test "lambda block" do
        assert_parsed_snapshot(%(<%= -> { "hello" }.call %>), prism_nodes: true)
      end

      test "Prism structural locations use one-based lines" do
        assert_parsed_snapshot("<% if true %>\n<%= User %>\n<% end %>", prism_nodes: true)
      end

      test "Prism expression locations use one-based lines" do
        assert_parsed_snapshot("<p>Hello</p>\n<%= User %>\n", prism_nodes: true)
      end

      test "yield" do
        assert_parsed_snapshot(%(<%= yield %>), prism_nodes: true)
      end

      test "yield with arguments" do
        assert_parsed_snapshot(%(<%= yield :header, user %>), prism_nodes: true)
      end

      test "yield inside if" do
        assert_parsed_snapshot("<% if show? %><%= yield :header %><% end %>", prism_nodes: true)
      end

      test "yield inside block" do
        assert_parsed_snapshot("<% items.each do |item| %><%= yield item %><% end %>", prism_nodes: true)
      end

      test "block in an assignment" do
        assert_parsed_snapshot(%(<% content = capture do %><%= render "card" %><% end %>), prism_nodes: true)
      end

      test "block in a method argument" do
        assert_parsed_snapshot(%(<% wrap(capture do %><%= render "card" %><% end) %>), prism_nodes: true)
      end

      test "if in an assignment" do
        assert_parsed_snapshot(%(<% content = if card? %><%= render "card" %><% end %>), prism_nodes: true)
      end

      test "elsif with a block in its condition" do
        assert_parsed_snapshot(%(<% if a %>1<% elsif items.any? { |item| item } %>2<% end %>), prism_nodes: true)
      end

      test "block used as a receiver" do
        assert_parsed_snapshot(%(<% capture do %><%= render "card" %><% end.strip %>), prism_nodes: true)
      end

      test "block in a keyword argument" do
        assert_parsed_snapshot(%(<% wrap(body: capture do %><%= render "card" %><% end) %>), prism_nodes: true)
      end

      test "block in an output tag argument" do
        assert_parsed_snapshot(%(<%= wrap(capture do %><%= render "card" %><% end) %>), prism_nodes: true)
      end

      test "block in an instance variable assignment" do
        assert_parsed_snapshot(%(<% @content = capture do %><%= render "card" %><% end %>), prism_nodes: true)
      end

      test "block in an or-assignment" do
        assert_parsed_snapshot(%(<% @content ||= capture do %><%= render "card" %><% end %>), prism_nodes: true)
      end

      test "nested blocks in assignments" do
        assert_parsed_snapshot(%(<% outer = capture do %><% inner = capture do %><%= render "card" %><% end %><% end %>), prism_nodes: true)
      end

      test "block with rescue and ensure in an assignment" do
        assert_parsed_snapshot(%(<% content = capture do %><%= render "card" %><% rescue %><%= render "error" %><% ensure %><%= cleanup %><% end %>), prism_nodes: true)
      end

      test "lambda in an assignment" do
        assert_parsed_snapshot(%(<% card = -> do %><%= render "card" %><% end %>), prism_nodes: true)
      end

      test "unless in an assignment" do
        assert_parsed_snapshot(%(<% content = unless admin? %><%= render "card" %><% else %><%= render "other" %><% end %>), prism_nodes: true)
      end

      test "case in an assignment" do
        assert_parsed_snapshot(%(<% content = case kind %><% when :card %><%= render "card" %><% else %><%= render "other" %><% end %>), prism_nodes: true)
      end

      test "pattern match in an assignment" do
        assert_parsed_snapshot(%(<% content = case kind %><% in :card %><%= render "card" %><% end %>), prism_nodes: true)
      end

      test "while in an assignment" do
        assert_parsed_snapshot(%(<% result = while next? %><%= render "card" %><% end %>), prism_nodes: true)
      end

      test "begin in an assignment" do
        assert_parsed_snapshot(%(<% result = begin %><%= render "card" %><% rescue %><%= render "error" %><% end %>), prism_nodes: true)
      end

      test "block in an assignment with deep prism nodes" do
        assert_parsed_snapshot(%(<% content = capture do %><%= render "card" %><% end %>), prism_nodes: true, prism_nodes_deep: true)
      end

      test "brace block inside a single tag" do
        assert_parsed_snapshot(%(<%= items.map { |item| item.name }.join %><%= after %>), prism_nodes: true)
      end

      test "heredoc that spans tags" do
        assert_parsed_snapshot(%(<% foo(<<~TEXT) %><%= bar %>\n<%= "\#{name}" %>\n<% TEXT\n%>), prism_nodes: true)
      end

      test "heredoc and a block in the same tag" do
        assert_parsed_snapshot(%(<%\n  foo(<<~TEXT, items.map { |item| item }); bar\n    \#{name}\n  TEXT\n%><%= after %>), prism_nodes: true)
      end

      test "elsif with an ERB tag in its condition block" do
        assert_parsed_snapshot(%(<% if a %>1<% elsif items.any? do |item| %><%= render "card" %><% end %>2<% end %>), prism_nodes: true)
      end

      test "elsif chain" do
        assert_parsed_snapshot(%(<% if a %>1<% elsif (b = 2) %><%= c %><% elsif d %>3<% end %>), prism_nodes: true)
      end

      test "when conditions" do
        assert_parsed_snapshot(%(<% case a %><% when 1, (b = 2) %><%= c %><% when 3 %>3<% end %>), prism_nodes: true)
      end

      test "in patterns" do
        assert_parsed_snapshot(%(<% case a %><% in [b] if b %><%= c %><% in { d: } %>3<% end %>), prism_nodes: true)
      end

      test "rescue clauses" do
        assert_parsed_snapshot(%(<% begin %>1<% rescue ArgumentError => error %><%= error %><% rescue %>3<% end %>), prism_nodes: true)
      end

      test "rescue clause in a block" do
        assert_parsed_snapshot(%(<% capture do %>1<% rescue => error %><%= error %><% end %>), prism_nodes: true)
      end

      test "case and its first condition in the same tag" do
        assert_parsed_snapshot(%(<% case a when 1 %>1<% when 2 %>2<% end %>), prism_nodes: true)
      end

      test "branch clauses with deep prism nodes" do
        assert_parsed_snapshot(%(<% case a %><% when 1 %><%= b %><% end %>), prism_nodes: true, prism_nodes_deep: true)
      end

      test "transformed postfix if" do
        assert_parsed_snapshot(%(<%= button_to "D", x_path, remote: true if x %>), transform_conditionals: true, prism_nodes: true)
      end

      test "transformed postfix unless" do
        assert_parsed_snapshot(%(<%= button_to "D", x_path, remote: true unless x %>), transform_conditionals: true, prism_nodes: true)
      end

      test "transformed ternary" do
        assert_parsed_snapshot(%(<%= x ? "a" : (link_to "D", x_path, remote: true) %>), transform_conditionals: true, prism_nodes: true)
      end

      test "transformed ternary with calls in both branches" do
        assert_parsed_snapshot(%(<%= x ? a(1) : b(2) %>), transform_conditionals: true, prism_nodes: true)
      end

      test "transformed ternary with a postfix if" do
        assert_parsed_snapshot(%(<%= a ? b(1) : c(2) if d %>), transform_conditionals: true, prism_nodes: true)
      end

      test "transformed postfix if in an attribute value" do
        assert_parsed_snapshot(%(<div class="<%= active(1) if x %>"></div>), transform_conditionals: true, prism_nodes: true)
      end

      test "transformed postfix if over multiple lines after multibyte characters" do
        assert_parsed_snapshot(%(é <%= foo(1,\n  2) if\n  x %>), transform_conditionals: true, prism_nodes: true)
      end

      test "transformed postfix if without a closing tag" do
        assert_parsed_snapshot(%(<%= foo(1) if x), transform_conditionals: true, prism_nodes: true)
      end

      test "transformed postfix if with deep prism nodes" do
        assert_parsed_snapshot(%(<%= foo(1) if x %>), transform_conditionals: true, prism_nodes: true, prism_nodes_deep: true)
      end

      test "transformed conditionals in a block" do
        assert_parsed_snapshot(%(<% xs.each do |x| %><%= a(1) if x %><%= b(2) unless x %><%= x ? c(3) : d(4) %><%= e %><% end %>), transform_conditionals: true, prism_nodes: true)
      end
    end
  end
end
