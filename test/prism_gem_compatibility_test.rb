# frozen_string_literal: true

gem "prism", ENV.fetch("PRISM_VERSION") if ENV.key?("PRISM_VERSION")

$LOAD_PATH.unshift File.expand_path("../lib", __dir__)

require "minitest/autorun"
require "minitest/spec"
require "prism"
require "herb"

Minitest::Spec::DSL.send(:alias_method, :test, :it) unless Minitest::Spec::DSL.method_defined?(:test)

class PrismGemCompatibilityTest < Minitest::Spec
  TEMPLATE = <<~ERB
    <% if user %><%= user.name %><% end %>
    <% items.each do |item| %>
      <li class="<%= item.active? ? "on" : "off" %>"><%= link_to(item.title, item) %></li>
    <% end %>
    <p>é</p><% a = 1 %><% b = 2 %><%= a + b + 0 %>
  ERB

  def prism_nodes(template)
    found = []
    queue = [Herb.parse(template, prism_nodes: true).value]

    until queue.empty?
      node = queue.shift
      found << node if node.respond_to?(:prism_node) && node.prism_node
      queue.concat(node.child_nodes.compact) if node.respond_to?(:child_nodes)
    end

    found
  end

  def describe_node(node)
    prism_node = node.deserialized_prism_node
    location = prism_node.location

    [node.class.name.split("::").last, prism_node.type, prism_node.slice, location.start_line, location.start_character_column, location.end_character_column]
  end

  def program_result(template)
    result = Herb::PrismNodes.load_result(template, Herb.parse(template, prism_program: true).value.prism_node)

    { comments: result.comments.map { |comment| describe_comment(comment) }, statements: result.value.statements.body.map { |node| [node.slice, node.location.start_line] } }
  end

  def describe_comment(comment)
    [comment.slice, comment.location.start_line, comment.location.start_column]
  end

  test "loads the prism gem named by PRISM_VERSION" do
    if ENV.key?("PRISM_VERSION")
      assert_equal ENV.fetch("PRISM_VERSION"), Prism::VERSION
      refute_equal Herb.prism_version, Prism::VERSION
    else
      assert_equal Herb.prism_version, Prism::VERSION
    end
  end

  test "deserialized_prism_node returns the same nodes with any prism gem" do
    assert_equal(
      [
        ["ERBIfNode", :if_node, "if user %><%= user.name %><% end", 1, 3, 35],
        ["ERBBlockNode", :call_node, "items.each do |item| %>\n  <li class=\"<%= item.active? ? \"on\" : \"off\" %>\"><%= link_to(item.title, item) %></li>\n<% end", 2, 3, 6],
        ["ERBContentNode", :local_variable_write_node, "a = 1", 5, 11, 16],
        ["ERBContentNode", :local_variable_write_node, "b = 2", 5, 22, 27],
        ["ERBContentNode", :call_node, "a + b + 0", 5, 34, 43],
        ["ERBContentNode", :call_node, "user.name", 1, 17, 26],
        ["ERBContentNode", :call_node, "link_to(item.title, item)", 3, 53, 78],
        ["ERBContentNode", :if_node, "item.active? ? \"on\" : \"off\"", 3, 17, 44]
      ],
      prism_nodes(TEMPLATE).map { |node| describe_node(node) }
    )
  end

  test "load_result returns trailing comments with any prism gem" do
    assert_equal(
      { comments: [["# trailing ", 1, 7]], statements: [["foo", 1], ["bar", 1]] },
      program_result("<% foo # trailing %><%= bar %>")
    )
  end

  test "load_result returns comment-only tags with any prism gem" do
    assert_equal(
      { comments: [["# first ", 1, 3], ["# second ", 1, 17]], statements: [["6 * 7", 1]] },
      program_result("<% # first %><%- # second -%><%= 6 * 7 %>")
    )
  end

  test "load_result keeps template lines with any prism gem" do
    assert_equal(
      { comments: [["# one ", 1, 5]], statements: [["a", 1], ["b", 1], ["c", 2], ["d", 3]] },
      program_result("<% a # one %><% b %>\n<% c %>\n<%= d %>")
    )
  end
end
