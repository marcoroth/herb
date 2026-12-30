# frozen_string_literal: true

require_relative "test_helper"
require "minitest/mock"

class PrismNodesTest < Minitest::Spec
  TEMPLATE = <<~ERB
    <% if user %><%= user.name %><% end %>
    <% items.each do |item| %>
      <li class="<%= item.active? ? "on" : "off" %>"><%= link_to(item.title, item) %></li>
    <% end %>
    <% a = 1 %><% b = 2 %><%= a + b + 0 %>
  ERB

  def prism_nodes(template, **)
    found = []
    queue = [Herb.parse(template, prism_nodes: true, prism_program: true, **).value]

    until queue.empty?
      node = queue.shift
      found << node if node.respond_to?(:prism_node) && node.prism_node
      queue.concat(node.child_nodes.compact) if node.respond_to?(:child_nodes)
    end

    found
  end

  def loaded(template, **options)
    prism_nodes(template, **options).map { |node| Prism.load(node.source, node.prism_node).value.inspect }
  end

  def reparsed(template, ast_compatible:, **options)
    Herb::PrismNodes.stub(:serialization_compatible?, false) do
      Herb::PrismNodes.stub(:ast_compatible?, ast_compatible) do
        prism_nodes(template, **options).map { |node| node.deserialized_prism_node.inspect }
      end
    end
  end

  test "a long method chain doesn't overflow the stack" do
    refute_empty prism_nodes("<% value = call#{".call" * 200_000} %>")
  end

  test "reparsing finds the same nodes by node id" do
    assert_equal loaded(TEMPLATE), reparsed(TEMPLATE, ast_compatible: true)
  end

  test "reparsing finds the same nodes by range and type" do
    assert_equal loaded(TEMPLATE), reparsed(TEMPLATE, ast_compatible: false)
  end

  test "reparsing finds the same nodes with prism_nodes_deep" do
    assert_equal loaded(TEMPLATE, prism_nodes_deep: true), reparsed(TEMPLATE, ast_compatible: true, prism_nodes_deep: true)
  end

  CONDITIONALS_TEMPLATE = <<~ERB
    <%= a(1) if x %>
    <%= b(2) unless x %>
    <%= x ? c(3) : d(4) %>
    <%= x ? e(5) : f(6) if y %>
    <% items.each do |item| %><%= g(7) if item %><%= item ? "h" : i(8) %><% end %>
  ERB

  test "reparsing finds the same transformed conditionals by node id" do
    options = { transform_conditionals: true }

    assert_equal loaded(CONDITIONALS_TEMPLATE, **options), reparsed(CONDITIONALS_TEMPLATE, ast_compatible: true, **options)
  end

  test "reparsing finds the same transformed conditionals by range and type" do
    options = { transform_conditionals: true }

    assert_equal loaded(CONDITIONALS_TEMPLATE, **options), reparsed(CONDITIONALS_TEMPLATE, ast_compatible: false, **options)
  end

  test "reparsing finds the same transformed conditionals with prism_nodes_deep" do
    options = { transform_conditionals: true, prism_nodes_deep: true }

    assert_equal loaded(CONDITIONALS_TEMPLATE, **options), reparsed(CONDITIONALS_TEMPLATE, ast_compatible: true, **options)
  end

  test "reparsing keeps the template line numbers across same-line tags" do
    lines = Herb::PrismNodes.stub(:serialization_compatible?, false) do
      prism_nodes(TEMPLATE).map { |node| node.deserialized_prism_node.location.start_line }
    end

    assert_equal [1, 1, 2, 5, 5, 5, 1, 3, 3], lines
  end

  MULTIBYTE_TEMPLATE = <<~ERB
    <p>é</p><%= foo %>
    <div title="ü"><% if bar %>ä<%= baz %>ö<% end %></div>
  ERB

  def locations(nodes)
    nodes.flat_map do |root|
      queue = [root]
      found = []

      until queue.empty?
        node = queue.shift
        found << [node.type, node.slice, node.location.start_character_column, node.location.end_character_column]
        queue.concat(node.compact_child_nodes)
      end

      found
    end
  end

  test "reparsed nodes slice and count columns in the template" do
    expected = locations(prism_nodes(MULTIBYTE_TEMPLATE).map { |node| Prism.load(node.source, node.prism_node).value })

    actual = Herb::PrismNodes.stub(:serialization_compatible?, false) do
      locations(prism_nodes(MULTIBYTE_TEMPLATE).map(&:deserialized_prism_node))
    end

    assert_equal expected, actual
  end

  def program_result(template, reparse:)
    blob = Herb.parse(template, prism_program: true).value.prism_node

    Herb::PrismNodes.stub(:serialization_compatible?, !reparse) do
      summarize(Herb::PrismNodes.load_result(template, blob))
    end
  end

  def summarize(result)
    {
      comments: result.comments.map { |comment| [comment.slice, comment.location.start_line, comment.location.start_column] },
      statements: result.value.statements.body.map { |node| [node.slice, node.location.start_line] },
    }
  end

  test "load_result returns trailing comments and statements from a reparse" do
    template = "<% foo # trailing %><%= bar %>"

    assert_equal(
      { comments: [["# trailing ", 1, 7]], statements: [["foo", 1], ["bar", 1]] },
      program_result(template, reparse: true)
    )
    assert_equal program_result(template, reparse: false), program_result(template, reparse: true)
  end

  test "load_result returns comment-only tags from a reparse" do
    template = "<% # first %><%- # second -%><%= 6 * 7 %>"

    assert_equal(
      { comments: [["# first ", 1, 3], ["# second ", 1, 17]], statements: [["6 * 7", 1]] },
      program_result(template, reparse: true)
    )
    assert_equal program_result(template, reparse: false), program_result(template, reparse: true)
  end

  test "load_result keeps template lines from a reparse" do
    template = "<% a # one %><% b %>\n<% c %>\n<%= d %>"

    assert_equal(
      { comments: [["# one ", 1, 5]], statements: [["a", 1], ["b", 1], ["c", 2], ["d", 3]] },
      program_result(template, reparse: true)
    )
    assert_equal program_result(template, reparse: false), program_result(template, reparse: true)
  end

  test "load_result raises for the prism_node of a tag" do
    blob = prism_nodes("<% foo %>").last.prism_node

    [true, false].each do |compatible|
      error = Herb::PrismNodes.stub(:serialization_compatible?, compatible) do
        assert_raises(ArgumentError) { Herb::PrismNodes.load_result("<% foo %>", blob) }
      end

      assert_equal "load_result takes the prism_node of a DocumentNode, use load for call_node", error.message
    end
  end

  test "load_result raises a version mismatch error when the program has no reference" do
    blob = String.new(Herb.parse("<%= foo %>", prism_program: true).value.prism_node)

    Herb::PrismNodes.stub(:serialization_compatible?, false) do
      assert_raises(Herb::PrismNodes::VersionMismatchError) { Herb::PrismNodes.load_result("<%= foo %>", blob) }
    end
  end

  def document_result(template, reparse:)
    Herb::PrismNodes.stub(:serialization_compatible?, !reparse) do
      Herb.parse(template, prism_program: true).value.deserialized_prism_result
    end
  end

  test "deserialized_prism_result returns the program with its comments" do
    template = "<% foo # trailing %><%= bar %>\n<% # only %>"
    expected = { comments: [["# trailing ", 1, 7], ["# only ", 2, 3]], statements: [["foo", 1], ["bar", 1]] }

    assert_equal expected, summarize(document_result(template, reparse: false))
    assert_equal expected, summarize(document_result(template, reparse: true))
  end

  test "deserialized_prism_result returns the Ruby syntax errors" do
    template = "\n<%= foo) %>"

    [false, true].each do |reparse|
      errors = document_result(template, reparse: reparse).errors

      refute_empty errors
      assert_equal [[2, 7]], errors.map { |error| [error.location.start_line, error.location.start_column] }.uniq
    end
  end

  test "deserialized_prism_result is nil without prism_program" do
    assert_nil Herb.parse("<%= foo %>").value.deserialized_prism_result
    assert_nil Herb.parse("<%= foo %>", prism_nodes: true).value.deserialized_prism_result
  end

  test "deserialized_prism_result returns an empty program for an empty template" do
    [false, true].each do |reparse|
      result = document_result("", reparse: reparse)

      assert_empty result.errors
      assert_equal({ comments: [], statements: [] }, summarize(result))
    end
  end

  test "raises a version mismatch error when the node has no reference" do
    blob = String.new(prism_nodes("<%= foo %>").last.prism_node)

    error = Herb::PrismNodes.stub(:serialization_compatible?, false) do
      assert_raises(Herb::PrismNodes::VersionMismatchError) { Herb::PrismNodes.load("<%= foo %>", blob) }
    end

    ast_version = Prism.const_defined?(:AST_VERSION) ? Prism::AST_VERSION : "unknown"

    assert_equal(
      "Herb serialized this Prism node with libprism #{Herb.prism_version} (AST version #{Herb.prism_ast_version}), " \
      "but the loaded prism gem is #{Prism::VERSION} (AST version #{ast_version}) and the node could not be found " \
      "by re-parsing its source. Use prism #{Herb.prism_version}, or another release with AST version #{Herb.prism_ast_version}.",
      error.message
    )
  end
end
