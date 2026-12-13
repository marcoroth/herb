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

  test "reparsing finds the same nodes by node id" do
    assert_equal loaded(TEMPLATE), reparsed(TEMPLATE, ast_compatible: true)
  end

  test "reparsing finds the same nodes by range and type" do
    assert_equal loaded(TEMPLATE), reparsed(TEMPLATE, ast_compatible: false)
  end

  test "reparsing finds the same nodes with prism_nodes_deep" do
    assert_equal loaded(TEMPLATE, prism_nodes_deep: true), reparsed(TEMPLATE, ast_compatible: true, prism_nodes_deep: true)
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
