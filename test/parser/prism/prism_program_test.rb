# frozen_string_literal: true

require_relative "../../test_helper"

module Parser
  module Prism
    class PrismProgramTest < Minitest::Spec
      include SnapshotUtils

      test "expression tag with string" do
        assert_parsed_snapshot(%(<%= "hello" %>), prism_program: true)
      end

      test "expression tag with method call" do
        assert_parsed_snapshot(%(<%= user.name %>), prism_program: true)
      end

      test "expression tag with instance variable" do
        assert_parsed_snapshot(%(<%= @name %>), prism_program: true)
      end

      test "expression tag with chained method call" do
        assert_parsed_snapshot(%(<%= user.posts.count %>), prism_program: true)
      end

      test "expression tag with method call and arguments" do
        assert_parsed_snapshot(%(<%= link_to "Home", root_path %>), prism_program: true)
      end

      test "expression tag with ternary" do
        assert_parsed_snapshot(%(<%= admin? ? "Yes" : "No" %>), prism_program: true)
      end

      test "expression tag with string interpolation" do
        assert_parsed_snapshot('<%= "hello #{name}" %>', prism_program: true)
      end

      test "multiple expressions" do
        assert_parsed_snapshot(%(<%= first %><%= second %>), prism_program: true)
      end

      test "non-output tag with assignment" do
        assert_parsed_snapshot(%(<% x = 1 %>), prism_program: true)
      end

      test "non-output tag with method call" do
        assert_parsed_snapshot(%(<% render partial: "header" %>), prism_program: true)
      end

      test "if statement" do
        assert_parsed_snapshot(%(<% if true %><%= "yes" %><% end %>), prism_program: true)
      end

      test "if/else statement" do
        assert_parsed_snapshot(%(<% if admin? %><%= "admin" %><% else %><%= "user" %><% end %>), prism_program: true)
      end

      test "if/elsif/else statement" do
        assert_parsed_snapshot(%(<% if a? %>A<% elsif b? %>B<% else %>C<% end %>), prism_program: true)
      end

      test "unless statement" do
        assert_parsed_snapshot(%(<% unless hidden? %><%= content %><% end %>), prism_program: true)
      end

      test "unless/else statement" do
        assert_parsed_snapshot(%(<% unless admin? %><%= "restricted" %><% else %><%= "welcome" %><% end %>), prism_program: true)
      end

      test "each block" do
        assert_parsed_snapshot(%(<% items.each do |item| %><%= item %><% end %>), prism_program: true)
      end

      test "each_with_index block" do
        assert_parsed_snapshot(%(<% items.each_with_index do |item, index| %><%= item %><% end %>), prism_program: true)
      end

      test "map block" do
        assert_parsed_snapshot(%(<% items.map do |item| %><%= item.name %><% end %>), prism_program: true)
      end

      test "times block" do
        assert_parsed_snapshot(%(<% 3.times do |i| %><%= i %><% end %>), prism_program: true)
      end

      test "while loop" do
        assert_parsed_snapshot(%(<% while running? %><%= status %><% end %>), prism_program: true)
      end

      test "until loop" do
        assert_parsed_snapshot(%(<% until done? %><%= progress %><% end %>), prism_program: true)
      end

      test "for loop" do
        assert_parsed_snapshot(%(<% for item in items %><%= item %><% end %>), prism_program: true)
      end

      test "case/when" do
        assert_parsed_snapshot(%(<% case role %><% when "admin" %><%= "Admin" %><% when "user" %><%= "User" %><% end %>), prism_program: true)
      end

      test "case/when/else" do
        assert_parsed_snapshot(%(<% case status %><% when :active %>Active<% when :inactive %>Inactive<% else %>Unknown<% end %>), prism_program: true)
      end

      test "case/in pattern matching" do
        assert_parsed_snapshot(%(<% case data %><% in { name: } %><%= name %><% end %>), prism_program: true)
      end

      test "begin/rescue" do
        assert_parsed_snapshot(%(<% begin %><%= dangerous_call %><% rescue %><%= "error" %><% end %>), prism_program: true)
      end

      test "begin/rescue/ensure" do
        assert_parsed_snapshot(%(<% begin %><%= risky %><% rescue => e %><%= e.message %><% ensure %><%= cleanup %><% end %>), prism_program: true)
      end

      test "nested if inside each" do
        assert_parsed_snapshot(%(<% items.each do |item| %><% if item.visible? %><%= item.name %><% end %><% end %>), prism_program: true)
      end

      test "expression inside HTML" do
        assert_parsed_snapshot(%(<div class="<%= css_class %>"><%= content %></div>), prism_program: true)
      end

      test "prism_nodes and prism_program combined: if statement" do
        assert_parsed_snapshot(%(<% if true %><%= "yes" %><% end %>), prism_nodes: true, prism_program: true)
      end

      test "a trailing comment ends at its tag and keeps the code after it" do
        assert_equal(
          {
            comments: [["# trailing ", 1, 7]],
            statements: [["foo", 1, 3], ["bar", 1, 24]],
          },
          program_summary("<% foo # trailing %><%= bar %>\n")
        )
      end

      test "a trailing comment ends at its tag at the end of a line" do
        assert_equal(
          {
            comments: [["# note ", 1, 9]],
            statements: [["x = 1", 1, 3]],
          },
          program_summary("<% x = 1 # note %>\n<p>hi</p>\n")
        )
      end

      test "a comment-only tag alone on its line ends at its tag" do
        assert_equal(
          {
            comments: [["# alone ", 1, 3]],
            statements: [["value", 2, 4]],
          },
          program_summary("<% # alone %>\n<%= value %>\n")
        )
      end

      test "a comment-only tag inside markup is a comment" do
        assert_equal(
          {
            comments: [["# inline ", 1, 8]],
            statements: [],
          },
          program_summary("<div><% # inline %></div>\n")
        )
      end

      test "a comment-only tag followed by code keeps the code" do
        assert_equal(
          {
            comments: [["# first ", 1, 3], ["# second ", 1, 17]],
            statements: [["6 * 7", 1, 33]],
          },
          program_summary("<% # first %><%- # second -%><%= 6 * 7 %>\n")
        )
      end

      test "lines after a comment that ends at its tag keep their numbers" do
        assert_equal(
          {
            comments: [["# one ", 1, 5]],
            statements: [["a", 1, 3], ["b", 1, 16], ["c", 2, 3], ["d", 3, 4]],
          },
          program_summary("<% a # one %><% b %>\n<% c %>\n<%= d %>\n")
        )
      end

      test "a comment on its own line inside a multi-line tag is unchanged" do
        assert_equal(
          {
            comments: [["# first", 2, 2]],
            statements: [["y = 2", 3, 2]],
          },
          program_summary("<%\n  # first\n  y = 2\n%>\n")
        )
      end

      test "escaped and output tags with a comment stay out of the program" do
        assert_equal(
          {
            comments: [],
            statements: [["value", 2, 4]],
          },
          program_summary("<%% # not ruby %>\n<%= value %><%= # hidden %>\n")
        )
      end

      private

      def program_summary(source)
        document = Herb.parse(source, prism_program: true).value
        result = ::Prism.load(source, document.prism_node)

        {
          comments: result.comments.map { |comment| location_summary(comment.location) },
          statements: result.value.statements.body.map { |statement| location_summary(statement.location) },
        }
      end

      def location_summary(location)
        [location.slice, location.start_line, location.start_column]
      end
    end
  end
end
